'use strict';

/**
 * Pure, dependency-free booking domain logic.
 * Shared by the HTTP service and the unit tests so the conflict rules are
 * defined in exactly one place.
 */

const DEFAULT_DAY_START = '09:00';
const DEFAULT_DAY_END = '18:00';
const DEFAULT_SLOT_MINUTES = 30;

function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm));
  if (!m) throw new Error(`Invalid time: ${hhmm}`);
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) throw new Error(`Invalid time: ${hhmm}`);
  return h * 60 + min;
}

function fromMinutes(total) {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/** Half-open interval overlap: [aStart, aEnd) intersects [bStart, bEnd). */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && aEnd > bStart;
}

function generateSlots(dayStart = DEFAULT_DAY_START, dayEnd = DEFAULT_DAY_END, step = DEFAULT_SLOT_MINUTES) {
  const start = toMinutes(dayStart);
  const end = toMinutes(dayEnd);
  if (end <= start) throw new Error('dayEnd must be after dayStart');
  if (step <= 0) throw new Error('step must be positive');
  const slots = [];
  for (let t = start; t + step <= end; t += step) {
    slots.push({ start: fromMinutes(t), end: fromMinutes(t + step) });
  }
  return slots;
}

/** Returns the first active booking that overlaps the requested interval, or null. */
function findConflict(bookings, roomId, startTs, endTs, ignoreId) {
  return (
    bookings.find(
      (b) =>
        b.roomId === roomId &&
        b.status === 'active' &&
        b.id !== ignoreId &&
        overlaps(startTs, endTs, b.startTs, b.endTs)
    ) || null
  );
}

function validateBookingInput({ roomId, userId, title, startTs, endTs }) {
  if (!roomId) throw new Error('roomId is required');
  if (!userId) throw new Error('userId is required');
  if (!title || !String(title).trim()) throw new Error('title is required');
  if (!startTs || !endTs) throw new Error('startTs and endTs are required');
  if (!(endTs > startTs)) throw new Error('endTs must be after startTs');
}

module.exports = {
  DEFAULT_DAY_START,
  DEFAULT_DAY_END,
  DEFAULT_SLOT_MINUTES,
  toMinutes,
  fromMinutes,
  overlaps,
  generateSlots,
  findConflict,
  validateBookingInput,
};
