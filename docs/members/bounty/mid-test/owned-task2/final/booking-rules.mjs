// booking-rules.mjs
// Pure, synchronous booking rules engine for the meeting room booking system.
//
// Contract: solve(input) -> JSON-serialisable object. No I/O, no clock, no
// randomness. The caller (server) owns persistence and passes the current
// state in, then stores the returned state.
//
// input = {
//   action: "availability" | "book" | "cancel" | "dashboard",
//   config?: { rooms, timezone, slotMinutes, openTime, closeTime, allowSameDayCancel },
//   state?:  { bookings: [...], seq: number },
//   now?:    "YYYY-MM-DD" (optional, used only for cancellation policy),
//   ...action params
// }
//
// output = { ok: true,  action, state, data }
//        | { ok: false, action, state, error: { code, message } }
//
// The "dashboard" action is the single source of truth for the manager
// dashboard aggregations (date-range filtering, per-room booking counts,
// total reserved time, busiest days/times, cancellation counts). The shared
// server imports this exact module and never re-implements these rules.

export const DEFAULT_CONFIG = Object.freeze({
  rooms: [
    { id: "room-a", name: "Room A" },
    { id: "room-b", name: "Room B" },
    { id: "room-c", name: "Room C" },
  ],
  timezone: "UTC",
  slotMinutes: 30,
  openTime: "08:00",
  closeTime: "18:00",
  allowSameDayCancel: true,
});

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

function toMinutes(hhmm) {
  const m = TIME_RE.exec(String(hhmm));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function toHHMM(mins) {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return String(h).padStart(2, "0") + ":" + String(m).padStart(2, "0");
}

function normalizeConfig(config) {
  const c = config && typeof config === "object" ? config : {};
  const rooms =
    Array.isArray(c.rooms) && c.rooms.length
      ? c.rooms.map((r) => ({ id: String(r.id), name: String(r.name ?? r.id) }))
      : DEFAULT_CONFIG.rooms.map((r) => ({ ...r }));
  return {
    rooms,
    timezone: typeof c.timezone === "string" && c.timezone ? c.timezone : DEFAULT_CONFIG.timezone,
    slotMinutes:
      Number.isInteger(c.slotMinutes) && c.slotMinutes > 0
        ? c.slotMinutes
        : DEFAULT_CONFIG.slotMinutes,
    openTime: TIME_RE.test(String(c.openTime)) ? String(c.openTime) : DEFAULT_CONFIG.openTime,
    closeTime: TIME_RE.test(String(c.closeTime)) ? String(c.closeTime) : DEFAULT_CONFIG.closeTime,
    allowSameDayCancel:
      typeof c.allowSameDayCancel === "boolean"
        ? c.allowSameDayCancel
        : DEFAULT_CONFIG.allowSameDayCancel,
  };
}

function normalizeState(state) {
  const s = state && typeof state === "object" ? state : {};
  const bookings = Array.isArray(s.bookings)
    ? s.bookings.map((b) => ({ ...b }))
    : [];
  const seq = Number.isInteger(s.seq) && s.seq >= 0 ? s.seq : bookings.length;
  return { bookings, seq };
}

function fail(action, state, code, message) {
  return { ok: false, action, state, error: { code, message } };
}

function activeBookings(state) {
  return state.bookings.filter((b) => b.status !== "cancelled");
}

function overlaps(a, b) {
  return (
    a.roomId === b.roomId &&
    a.date === b.date &&
    a.startMin < b.endMin &&
    b.startMin < a.endMin
  );
}

function findRoom(cfg, roomId) {
  return cfg.rooms.find((r) => r.id === roomId) || null;
}

function validateSlot(cfg, date, start, end) {
  if (!DATE_RE.test(String(date))) return "date must be YYYY-MM-DD";
  const s = toMinutes(start);
  const e = toMinutes(end);
  if (s === null) return "start must be HH:MM";
  if (e === null) return "end must be HH:MM";
  if (s >= e) return "start must be before end";
  const open = toMinutes(cfg.openTime);
  const close = toMinutes(cfg.closeTime);
  if (s < open || e > close) return `time must be within ${cfg.openTime}-${cfg.closeTime}`;
  if (s % cfg.slotMinutes !== 0 || e % cfg.slotMinutes !== 0)
    return `times must align to ${cfg.slotMinutes}-minute slots`;
  return null;
}

function availability(cfg, state, input) {
  const date = input.date;
  if (!DATE_RE.test(String(date))) return fail("availability", state, "BAD_DATE", "date must be YYYY-MM-DD");
  const roomFilter = input.roomId ? String(input.roomId) : null;
  if (roomFilter && !findRoom(cfg, roomFilter))
    return fail("availability", state, "UNKNOWN_ROOM", `unknown room: ${roomFilter}`);

  const open = toMinutes(cfg.openTime);
  const close = toMinutes(cfg.closeTime);
  const active = activeBookings(state).filter((b) => b.date === date);

  const rooms = cfg.rooms
    .filter((r) => !roomFilter || r.id === roomFilter)
    .map((room) => {
      const slots = [];
      for (let t = open; t < close; t += cfg.slotMinutes) {
        const end = t + cfg.slotMinutes;
        const hit = active.find(
          (b) => b.roomId === room.id && b.startMin < end && t < b.endMin
        );
        slots.push({
          start: toHHMM(t),
          end: toHHMM(end),
          available: !hit,
          bookingId: hit ? hit.id : null,
          title: hit ? hit.title : null,
        });
      }
      return { roomId: room.id, name: room.name, slots };
    });

  return {
    ok: true,
    action: "availability",
    state,
    data: {
      date,
      timezone: cfg.timezone,
      slotMinutes: cfg.slotMinutes,
      openTime: cfg.openTime,
      closeTime: cfg.closeTime,
      rooms,
    },
  };
}

function book(cfg, state, input) {
  const roomId = input.roomId ? String(input.roomId) : "";
  if (!findRoom(cfg, roomId)) return fail("book", state, "UNKNOWN_ROOM", `unknown room: ${roomId}`);
  const err = validateSlot(cfg, input.date, input.start, input.end);
  if (err) return fail("book", state, "BAD_SLOT", err);

  const startMin = toMinutes(input.start);
  const endMin = toMinutes(input.end);
  const candidate = { roomId, date: input.date, startMin, endMin };

  const clash = activeBookings(state).find((b) => overlaps(candidate, b));
  if (clash)
    return fail(
      "book",
      state,
      "DOUBLE_BOOKING",
      `room already booked ${clash.start}-${clash.end} (${clash.title})`
    );

  const seq = state.seq + 1;
  const booking = {
    id: "bk-" + seq,
    roomId,
    date: input.date,
    start: toHHMM(startMin),
    end: toHHMM(endMin),
    startMin,
    endMin,
    title: input.title ? String(input.title) : "Untitled meeting",
    bookedBy: input.bookedBy ? String(input.bookedBy) : "unknown",
    status: "active",
    createdAt: input.now ? String(input.now) : null,
  };
  const nextState = { bookings: [...state.bookings, booking], seq };
  return { ok: true, action: "book", state: nextState, data: { booking } };
}

function cancel(cfg, state, input) {
  const id = input.bookingId ? String(input.bookingId) : "";
  const idx = state.bookings.findIndex((b) => b.id === id);
  if (idx === -1) return fail("cancel", state, "NOT_FOUND", `no booking with id ${id}`);
  const booking = state.bookings[idx];
  if (booking.status === "cancelled")
    return fail("cancel", state, "ALREADY_CANCELLED", `booking ${id} is already cancelled`);

  if (!cfg.allowSameDayCancel && input.now && booking.date === String(input.now).slice(0, 10))
    return fail("cancel", state, "CANCELLATION_NOT_ALLOWED", "same-day cancellation is disabled");

  const updated = { ...booking, status: "cancelled", cancelledAt: input.now ? String(input.now) : null };
  const bookings = state.bookings.slice();
  bookings[idx] = updated;
  return { ok: true, action: "cancel", state: { bookings, seq: state.seq }, data: { booking: updated } };
}

// ---- dashboard aggregation (single source of truth for the manager UI) ----
function daysBetween(from, to) {
  const a = Date.parse(from + "T00:00:00Z");
  const b = Date.parse(to + "T00:00:00Z");
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / 86400000) + 1;
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function dashboard(cfg, state, input) {
  const from = input.from ? String(input.from) : null;
  const to = input.to ? String(input.to) : null;
  if (from && !DATE_RE.test(from)) return fail("dashboard", state, "BAD_DATE", "from must be YYYY-MM-DD");
  if (to && !DATE_RE.test(to)) return fail("dashboard", state, "BAD_DATE", "to must be YYYY-MM-DD");
  if (from && to && from > to) return fail("dashboard", state, "BAD_RANGE", "from must be on or before to");

  const inRange = (b) => (!from || b.date >= from) && (!to || b.date <= to);
  const scoped = state.bookings.filter(inRange);

  const roomMap = new Map();
  for (const r of cfg.rooms) {
    roomMap.set(r.id, { roomId: r.id, name: r.name, bookings: 0, cancelled: 0, reservedMinutes: 0 });
  }
  const dayMap = new Map();
  const timeMap = new Map();
  let totalBookings = 0;
  let totalCancelled = 0;
  let totalReservedMinutes = 0;

  for (const b of scoped) {
    if (!roomMap.has(b.roomId)) {
      roomMap.set(b.roomId, { roomId: b.roomId, name: b.roomId, bookings: 0, cancelled: 0, reservedMinutes: 0 });
    }
    const room = roomMap.get(b.roomId);
    const dur = Math.max(0, (Number(b.endMin) || 0) - (Number(b.startMin) || 0));
    if (b.status === "cancelled") {
      room.cancelled += 1;
      totalCancelled += 1;
      continue;
    }
    room.bookings += 1;
    room.reservedMinutes += dur;
    totalBookings += 1;
    totalReservedMinutes += dur;

    const d = dayMap.get(b.date) || { date: b.date, bookings: 0, reservedMinutes: 0 };
    d.bookings += 1;
    d.reservedMinutes += dur;
    dayMap.set(b.date, d);

    const t = timeMap.get(b.start) || { time: b.start, bookings: 0 };
    t.bookings += 1;
    timeMap.set(b.start, t);
  }

  const openMin = toMinutes(cfg.openTime);
  const closeMin = toMinutes(cfg.closeTime);
  const dayCount = from && to ? daysBetween(from, to) : null;
  const capacityMinutes = dayCount ? dayCount * (closeMin - openMin) : null;

  const rooms = [...roomMap.values()]
    .map((r) => ({
      ...r,
      reservedHours: round2(r.reservedMinutes / 60),
      utilizationPct: capacityMinutes ? round2((r.reservedMinutes / capacityMinutes) * 100) : null,
    }))
    .sort((a, b) => b.bookings - a.bookings || a.name.localeCompare(b.name));

  const busiestDays = [...dayMap.values()]
    .map((d) => ({ ...d, reservedHours: round2(d.reservedMinutes / 60) }))
    .sort((a, b) => b.bookings - a.bookings || a.date.localeCompare(b.date));

  const busiestTimes = [...timeMap.values()].sort(
    (a, b) => b.bookings - a.bookings || a.time.localeCompare(b.time)
  );

  const cancellationsByRoom = [...roomMap.values()]
    .filter((r) => r.cancelled > 0)
    .map((r) => ({ roomId: r.roomId, name: r.name, cancelled: r.cancelled }))
    .sort((a, b) => b.cancelled - a.cancelled || a.name.localeCompare(b.name));

  return {
    ok: true,
    action: "dashboard",
    state,
    data: {
      from,
      to,
      dayCount,
      totals: {
        bookings: totalBookings,
        cancelled: totalCancelled,
        reservedMinutes: totalReservedMinutes,
        reservedHours: round2(totalReservedMinutes / 60),
        rooms: cfg.rooms.length,
        utilizationPct: capacityMinutes ? round2((totalReservedMinutes / capacityMinutes) * 100) : null,
      },
      rooms,
      busiestDays,
      busiestTimes,
      cancellations: { total: totalCancelled, byRoom: cancellationsByRoom },
    },
  };
}

export function solve(input) {
  const cfg = normalizeConfig(input && input.config);
  const state = normalizeState(input && input.state);
  const action = input && input.action;
  switch (action) {
    case "availability":
      return availability(cfg, state, input);
    case "book":
      return book(cfg, state, input);
    case "cancel":
      return cancel(cfg, state, input);
    case "dashboard":
      return dashboard(cfg, state, input);
    default:
      return fail(action, state, "UNKNOWN_ACTION", `unknown action: ${action}`);
  }
}

export default solve;
