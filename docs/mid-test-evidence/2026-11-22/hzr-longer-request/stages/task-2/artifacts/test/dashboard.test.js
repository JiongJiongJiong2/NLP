'use strict';

/**
 * Unit tests for the dashboard aggregation logic. Run with:
 *   node test/dashboard.test.js
 *
 * These lock down the documented definitions: inclusive range, default last
 * 30 days, boundary clipping, active-only reserved time, cancellation counts,
 * and the busiest/underused rankings.
 */

const assert = require('assert');
const {
  parseRange,
  aggregateBookings,
  formatCsv,
} = require('../src/dashboard-core');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok  - ${name}`);
  } catch (e) {
    console.error(`FAIL  - ${name}\n        ${e.message}`);
    process.exitCode = 1;
  }
}

const ROOMS = [
  { id: 1, name: 'Aurora', capacity: 4, location: 'Level 1' },
  { id: 2, name: 'Borealis', capacity: 6, location: 'Level 1' },
];

console.log('dashboard-core tests');

test('parseRange defaults to the last 30 days ending today (inclusive)', () => {
  const r = parseRange(undefined, undefined, '2026-11-30');
  assert.strictEqual(r.from, '2026-11-01');
  assert.strictEqual(r.to, '2026-11-30');
  assert.strictEqual(r.days, 30);
  assert.strictEqual(r.inclusive, true);
});

test('parseRange swaps reversed inputs', () => {
  const r = parseRange('2026-11-20', '2026-11-10', '2026-11-30');
  assert.strictEqual(r.from, '2026-11-10');
  assert.strictEqual(r.to, '2026-11-20');
  assert.strictEqual(r.days, 11);
});

test('aggregateBookings counts active vs cancelled and reserved time', () => {
  const bookings = [
    { room_id: 1, status: 'active', start_ts: '2026-11-10T09:00:00', end_ts: '2026-11-10T10:00:00' },
    { room_id: 1, status: 'active', start_ts: '2026-11-10T11:00:00', end_ts: '2026-11-10T11:30:00' },
    { room_id: 2, status: 'cancelled', start_ts: '2026-11-11T14:00:00', end_ts: '2026-11-11T15:00:00' },
  ];
  const s = aggregateBookings(bookings, { from: '2026-11-01', to: '2026-11-30', rooms: ROOMS });
  assert.strictEqual(s.totals.bookings, 3);
  assert.strictEqual(s.totals.active, 2);
  assert.strictEqual(s.totals.cancelled, 1);
  assert.strictEqual(s.totals.reservedMinutes, 90);
  assert.strictEqual(s.totals.cancelledMinutes, 60);
  assert.strictEqual(s.totals.cancelledRate, 33.3);
  const aurora = s.rooms.find((r) => r.roomId === 1);
  assert.strictEqual(aurora.reservedMinutes, 90);
  assert.strictEqual(aurora.cancelled, 0);
  const borealis = s.rooms.find((r) => r.roomId === 2);
  assert.strictEqual(borealis.reservedMinutes, 0);
  assert.strictEqual(borealis.cancelledRate, 100);
});

test('aggregateBookings clips a booking that straddles the range start', () => {
  const bookings = [
    { room_id: 1, status: 'active', start_ts: '2026-11-09T23:00:00', end_ts: '2026-11-10T01:00:00' },
  ];
  const s = aggregateBookings(bookings, { from: '2026-11-10', to: '2026-11-10', rooms: ROOMS });
  assert.strictEqual(s.totals.reservedMinutes, 60);
  assert.strictEqual(s.range.days, 1);
});

test('aggregateBookings ignores bookings entirely outside the range', () => {
  const bookings = [
    { room_id: 1, status: 'active', start_ts: '2026-10-01T09:00:00', end_ts: '2026-10-01T10:00:00' },
  ];
  const s = aggregateBookings(bookings, { from: '2026-11-01', to: '2026-11-30', rooms: ROOMS });
  assert.strictEqual(s.totals.bookings, 0);
});

test('busiest days/times and underused rooms are ranked correctly', () => {
  const bookings = [
    { room_id: 1, status: 'active', start_ts: '2026-11-10T09:00:00', end_ts: '2026-11-10T10:00:00' },
    { room_id: 1, status: 'active', start_ts: '2026-11-10T09:30:00', end_ts: '2026-11-10T10:30:00' },
    { room_id: 2, status: 'active', start_ts: '2026-11-11T14:00:00', end_ts: '2026-11-11T15:00:00' },
  ];
  const s = aggregateBookings(bookings, { from: '2026-11-01', to: '2026-11-30', rooms: ROOMS });
  assert.strictEqual(s.busiestDays[0].date, '2026-11-10');
  assert.strictEqual(s.busiestDays[0].bookings, 2);
  assert.strictEqual(s.busiestTimes[0].hour, 9);
  assert.strictEqual(s.underusedRooms[0].roomId, 2);
  assert.strictEqual(s.heavilyUsedRooms[0].roomId, 1);
});

test('formatCsv emits a header and one row per room', () => {
  const s = aggregateBookings(
    [{ room_id: 1, status: 'active', start_ts: '2026-11-10T09:00:00', end_ts: '2026-11-10T10:00:00' }],
    { from: '2026-11-10', to: '2026-11-10', rooms: ROOMS }
  );
  const csv = formatCsv(s);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 3); // header + 2 rooms
  assert.ok(lines[0].startsWith('room,capacity,location,bookings'));
  assert.ok(lines[1].startsWith('Aurora,4,Level 1,1'));
});

console.log(`\n${passed} dashboard-core test(s) passed.`);
