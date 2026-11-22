'use strict';

/**
 * Pure, dependency-free aggregation logic for the manager dashboard.
 *
 * This module is intentionally free of I/O so it can be unit-tested with plain
 * booking rows and reused by the HTTP router in `src/dashboard.js`.
 *
 * Definitions used by the dashboard (documented in DASHBOARD.md):
 *  - Date range is INCLUSIVE of both endpoints. Default range = last 30 days
 *    ending today (today - 29 days .. today).
 *  - A booking belongs to the range when its [start_ts, end_ts) interval
 *    overlaps the range. Overlap is clipped to the range before durations are
 *    summed, so a booking that straddles a boundary is not over-counted.
 *  - "Reserved time" counts ACTIVE bookings only; cancelled bookings free the
 *    slot, so they contribute to cancellation frequency but not to reserved
 *    time or utilisation.
 *  - A booking is attributed to the day and hour of its start timestamp.
 *  - Utilisation = reserved minutes / (bookable minutes per day * days in
 *    range), where bookable minutes per day = DAY_END - DAY_START.
 */

const DEFAULT_RANGE_DAYS = 30;
const DEFAULT_DAY_START = '09:00';
const DEFAULT_DAY_END = '18:00';
const WEEKDAY_LABELS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MS_PER_DAY = 86400000;

function pad2(n) {
  return String(n).padStart(2, '0');
}

function toDateStr(date) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function parseDateStr(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value == null ? '' : value).trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utc = Date.UTC(y, mo - 1, d);
  const dt = new Date(utc);
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return { date: `${m[1]}-${m[2]}-${m[3]}`, utc };
}

function parseTs(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(
    String(value == null ? '' : value).trim()
  );
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const h = Number(m[4]);
  const mi = Number(m[5]);
  const s = Number(m[6] || 0);
  const utc = Date.UTC(y, mo - 1, d, h, mi, s);
  const dow = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return { date: `${m[1]}-${m[2]}-${m[3]}`, minutes: h * 60 + mi, utc, dow };
}

function toMinutes(hhmm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm == null ? '' : hhmm));
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 23 || mi > 59) return null;
  return h * 60 + mi;
}

/**
 * Resolve an inclusive date range. Missing `to` defaults to `today`; missing
 * `from` defaults to `to - (DEFAULT_RANGE_DAYS - 1)`. Reversed inputs are
 * swapped so the range is always ascending.
 */
function parseRange(from, to, today) {
  const todayStr = today || toDateStr(new Date());
  const toD = parseDateStr(to) || parseDateStr(todayStr);
  let fromD = parseDateStr(from);
  if (!fromD) {
    const utc = toD.utc - (DEFAULT_RANGE_DAYS - 1) * MS_PER_DAY;
    fromD = { date: toDateStr(new Date(utc)), utc };
  }
  let a = fromD;
  let b = toD;
  if (a.utc > b.utc) {
    const t = a;
    a = b;
    b = t;
  }
  const days = Math.round((b.utc - a.utc) / MS_PER_DAY) + 1;
  return { from: a.date, to: b.date, fromUtc: a.utc, toUtc: b.utc, days, inclusive: true };
}

function round(n, dp) {
  const f = Math.pow(10, dp || 0);
  return Math.round(n * f) / f;
}

/**
 * Aggregate booking rows into the dashboard summary.
 *
 * @param {Array<object>} bookings rows with start_ts/end_ts/status/room_id
 *   (camelCase startTs/endTs/roomId also accepted).
 * @param {object} [options]
 * @param {string} [options.from] inclusive ISO date (YYYY-MM-DD)
 * @param {string} [options.to] inclusive ISO date (YYYY-MM-DD)
 * @param {string} [options.today] override for "today" (testability)
 * @param {Array<object>} [options.rooms] room rows {id,name,capacity,location}
 * @param {string} [options.dayStart] bookable day start, default 09:00
 * @param {string} [options.dayEnd] bookable day end, default 18:00
 * @returns {object} summary consumed by the dashboard UI
 */
function aggregateBookings(bookings, options) {
  options = options || {};
  const range = options.range || parseRange(options.from, options.to, options.today);
  const dayStart = toMinutes(options.dayStart || DEFAULT_DAY_START);
  const dayEnd = toMinutes(options.dayEnd || DEFAULT_DAY_END);
  const rooms = options.rooms || [];
  const rangeStartUtc = range.fromUtc;
  const rangeEndUtc = range.toUtc + MS_PER_DAY;

  const roomStats = new Map();
  for (const r of rooms) {
    roomStats.set(r.id, {
      roomId: r.id,
      roomName: r.name,
      capacity: r.capacity,
      location: r.location || null,
      bookings: 0,
      active: 0,
      cancelled: 0,
      reservedMinutes: 0,
      cancelledMinutes: 0,
    });
  }

  const byDate = new Map();
  for (let i = 0; i < range.days; i++) {
    const utc = rangeStartUtc + i * MS_PER_DAY;
    const date = toDateStr(new Date(utc));
    byDate.set(date, { date, weekday: new Date(utc).getUTCDay(), bookings: 0, reservedMinutes: 0 });
  }
  const byWeekday = WEEKDAY_LABELS.map((label, weekday) => ({ weekday, label, bookings: 0, reservedMinutes: 0 }));
  const byHour = [];
  for (let h = 0; h < 24; h++) byHour.push({ hour: h, label: `${pad2(h)}:00`, bookings: 0, reservedMinutes: 0 });

  let totalBookings = 0;
  let totalActive = 0;
  let totalCancelled = 0;
  let totalReserved = 0;
  let totalCancelledMinutes = 0;

  for (const b of bookings) {
    const s = parseTs(b.start_ts != null ? b.start_ts : b.startTs);
    const e = parseTs(b.end_ts != null ? b.end_ts : b.endTs);
    if (!s || !e) continue;
    if (s.utc >= rangeEndUtc || e.utc <= rangeStartUtc) continue;

    const status = b.status || 'active';
    const roomId = b.room_id != null ? b.room_id : b.roomId;
    const clippedStart = Math.max(s.utc, rangeStartUtc);
    const clippedEnd = Math.min(e.utc, rangeEndUtc);
    const minutes = Math.max(0, Math.round((clippedEnd - clippedStart) / 60000));
    const isActive = status === 'active';

    totalBookings += 1;
    if (isActive) {
      totalActive += 1;
      totalReserved += minutes;
    } else {
      totalCancelled += 1;
      totalCancelledMinutes += minutes;
    }

    const rs = roomStats.get(roomId);
    if (rs) {
      rs.bookings += 1;
      if (isActive) {
        rs.active += 1;
        rs.reservedMinutes += minutes;
      } else {
        rs.cancelled += 1;
        rs.cancelledMinutes += minutes;
      }
    }

    let dateKey = s.date;
    if (dateKey < range.from) dateKey = range.from;
    if (dateKey > range.to) dateKey = range.to;
    const day = byDate.get(dateKey);
    if (day) {
      day.bookings += 1;
      if (isActive) day.reservedMinutes += minutes;
    }
    byWeekday[s.dow].bookings += 1;
    if (isActive) byWeekday[s.dow].reservedMinutes += minutes;

    const hour = Math.floor(s.minutes / 60);
    if (hour >= 0 && hour < 24) {
      byHour[hour].bookings += 1;
      if (isActive) byHour[hour].reservedMinutes += minutes;
    }
  }

  const availableMinutesPerRoom = Math.max(0, dayEnd - dayStart) * range.days;
  const roomList = Array.from(roomStats.values()).map((r) => {
    const utilizationPct =
      availableMinutesPerRoom > 0 ? round((r.reservedMinutes / availableMinutesPerRoom) * 100, 1) : 0;
    const sharePct = totalReserved > 0 ? round((r.reservedMinutes / totalReserved) * 100, 1) : 0;
    const cancelledRate = r.bookings > 0 ? round((r.cancelled / r.bookings) * 100, 1) : 0;
    const avgDurationMinutes = r.active > 0 ? round(r.reservedMinutes / r.active, 1) : 0;
    return Object.assign({}, r, {
      reservedHours: round(r.reservedMinutes / 60, 2),
      utilizationPct,
      sharePct,
      cancelledRate,
      avgDurationMinutes,
    });
  });

  const byDateList = Array.from(byDate.values());
  const busiestDays = byDateList
    .slice()
    .sort((a, b) => b.bookings - a.bookings || b.reservedMinutes - a.reservedMinutes)
    .slice(0, 5);
  const busiestTimes = byHour
    .slice()
    .sort((a, b) => b.bookings - a.bookings || b.reservedMinutes - a.reservedMinutes)
    .slice(0, 5);
  const busiestWeekdays = byWeekday
    .slice()
    .sort((a, b) => b.bookings - a.bookings || b.reservedMinutes - a.reservedMinutes)
    .slice(0, 3);
  const heavilyUsedRooms = roomList.slice().sort((a, b) => b.reservedMinutes - a.reservedMinutes);
  const underusedRooms = roomList.slice().sort((a, b) => a.reservedMinutes - b.reservedMinutes);

  return {
    range: { from: range.from, to: range.to, days: range.days, inclusive: true },
    totals: {
      bookings: totalBookings,
      active: totalActive,
      cancelled: totalCancelled,
      cancelledRate: totalBookings > 0 ? round((totalCancelled / totalBookings) * 100, 1) : 0,
      reservedMinutes: totalReserved,
      reservedHours: round(totalReserved / 60, 2),
      cancelledMinutes: totalCancelledMinutes,
      avgDurationMinutes: totalActive > 0 ? round(totalReserved / totalActive, 1) : 0,
      rooms: roomList.length,
      availableMinutesPerRoom,
    },
    rooms: roomList,
    byDate: byDateList,
    byWeekday,
    byHour,
    busiestDays,
    busiestTimes,
    busiestWeekdays,
    heavilyUsedRooms,
    underusedRooms,
  };
}

/** Render the per-room summary as CSV for spreadsheet export. */
function formatCsv(summary) {
  const header = [
    'room',
    'capacity',
    'location',
    'bookings',
    'active',
    'cancelled',
    'cancelled_rate_pct',
    'reserved_minutes',
    'reserved_hours',
    'avg_duration_minutes',
    'utilization_pct',
    'share_pct',
  ];
  const rows = summary.rooms.map((r) =>
    [
      r.roomName,
      r.capacity,
      r.location || '',
      r.bookings,
      r.active,
      r.cancelled,
      r.cancelledRate,
      r.reservedMinutes,
      r.reservedHours,
      r.avgDurationMinutes,
      r.utilizationPct,
      r.sharePct,
    ]
      .map((v) => {
        const s = String(v == null ? '' : v);
        return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      })
      .join(',')
  );
  return [header.join(','), ...rows].join('\n');
}

module.exports = {
  DEFAULT_RANGE_DAYS,
  DEFAULT_DAY_START,
  DEFAULT_DAY_END,
  WEEKDAY_LABELS,
  parseDateStr,
  parseTs,
  toMinutes,
  parseRange,
  aggregateBookings,
  formatCsv,
};
