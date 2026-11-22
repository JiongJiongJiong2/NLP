'use strict';

const {
  overlaps,
  generateSlots,
  validateBookingInput,
  DEFAULT_DAY_START,
  DEFAULT_DAY_END,
  DEFAULT_SLOT_MINUTES,
} = require('./booking-core');

class ConflictError extends Error {
  constructor(conflict) {
    super('Booking conflicts with an existing booking for this room');
    this.name = 'ConflictError';
    this.statusCode = 409;
    this.conflict = conflict;
  }
}
class ValidationError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'ValidationError';
    this.statusCode = 400;
  }
}
class NotFoundError extends Error {
  constructor(msg) {
    super(msg);
    this.name = 'NotFoundError';
    this.statusCode = 404;
  }
}

/**
 * All writes run inside BEGIN IMMEDIATE transactions. SQLite takes a write
 * lock at the start of the transaction, so the overlap check and the INSERT
 * are atomic: two concurrent requests for the same slot cannot both succeed.
 */
class BookingService {
  constructor(db) {
    this.db = db;
    this.dayStart = process.env.DAY_START || DEFAULT_DAY_START;
    this.dayEnd = process.env.DAY_END || DEFAULT_DAY_END;
    this.slotMinutes = Number(process.env.SLOT_MINUTES || DEFAULT_SLOT_MINUTES);
  }

  listRooms() {
    return this.db.prepare('SELECT * FROM rooms WHERE active = 1 ORDER BY name').all();
  }

  createBooking({ roomId, userId, title, startTs, endTs }) {
    try {
      validateBookingInput({ roomId, userId, title, startTs, endTs });
    } catch (e) {
      throw new ValidationError(e.message);
    }
    const tx = this.db.transaction(() => {
      const room = this.db.prepare('SELECT * FROM rooms WHERE id = ? AND active = 1').get(roomId);
      if (!room) throw new NotFoundError('Room not found');
      const conflict = this.db
        .prepare(
          `SELECT * FROM bookings
             WHERE room_id = ? AND status = 'active' AND start_ts < ? AND end_ts > ?
             LIMIT 1`
        )
        .get(roomId, endTs, startTs);
      if (conflict) throw new ConflictError(conflict);
      const info = this.db
        .prepare(
          `INSERT INTO bookings (room_id, user_id, title, start_ts, end_ts, status)
           VALUES (?, ?, ?, ?, ?, 'active')`
        )
        .run(roomId, userId, String(title).trim(), startTs, endTs);
      return this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(info.lastInsertRowid);
    });
    return tx.immediate();
  }

  cancelBooking(id, userId) {
    const tx = this.db.transaction(() => {
      const booking = this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
      if (!booking) throw new NotFoundError('Booking not found');
      if (booking.status === 'cancelled') return booking; // idempotent
      this.db
        .prepare(
          `UPDATE bookings SET status = 'cancelled', cancelled_at = datetime('now'), cancelled_by = ?
             WHERE id = ?`
        )
        .run(userId, id);
      return this.db.prepare('SELECT * FROM bookings WHERE id = ?').get(id);
    });
    return tx.immediate();
  }

  listBookings({ date, roomId } = {}) {
    let sql = `SELECT b.*, r.name AS room_name, u.display_name AS user_name
                 FROM bookings b
                 JOIN rooms r ON r.id = b.room_id
                 JOIN users u ON u.id = b.user_id
                WHERE 1 = 1`;
    const params = [];
    if (date) {
      sql += ' AND b.start_ts < ? AND b.end_ts > ?';
      params.push(`${date}T23:59:59`, `${date}T00:00:00`);
    }
    if (roomId) {
      sql += ' AND b.room_id = ?';
      params.push(roomId);
    }
    sql += ' ORDER BY b.start_ts';
    return this.db.prepare(sql).all(...params);
  }

  availability(date, roomId) {
    const rooms = roomId
      ? this.db.prepare('SELECT * FROM rooms WHERE id = ? AND active = 1').all(roomId)
      : this.listRooms();
    const slots = generateSlots(this.dayStart, this.dayEnd, this.slotMinutes);
    const active = this.db
      .prepare(
        `SELECT * FROM bookings WHERE status = 'active' AND start_ts < ? AND end_ts > ?`
      )
      .all(`${date}T23:59:59`, `${date}T00:00:00`);
    return rooms.map((r) => ({
      roomId: r.id,
      roomName: r.name,
      capacity: r.capacity,
      location: r.location,
      slots: slots.map((s) => {
        const startTs = `${date}T${s.start}:00`;
        const endTs = `${date}T${s.end}:00`;
        const busy = active.find(
          (b) => b.room_id === r.id && overlaps(startTs, endTs, b.start_ts, b.end_ts)
        );
        return {
          start: s.start,
          end: s.end,
          free: !busy,
          bookingId: busy ? busy.id : null,
          title: busy ? busy.title : null,
        };
      }),
    }));
  }
}

module.exports = { BookingService, ConflictError, ValidationError, NotFoundError };
