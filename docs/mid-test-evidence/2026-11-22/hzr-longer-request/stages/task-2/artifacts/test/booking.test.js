'use strict';

/**
 * Unit tests for the booking domain logic. Run with: npm test
 * These cover the three user goals: availability, conflict-free booking,
 * and cancellation that frees the slot.
 */

const assert = require('assert');
const {
  overlaps,
  generateSlots,
  findConflict,
  validateBookingInput,
} = require('../src/booking-core');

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

console.log('booking-core tests');

test('overlaps detects partial overlap', () => {
  assert.strictEqual(overlaps('2026-11-17T09:00:00', '2026-11-17T09:30:00', '2026-11-17T09:15:00', '2026-11-17T09:45:00'), true);
});

test('overlaps allows adjacent (touching) intervals', () => {
  assert.strictEqual(overlaps('2026-11-17T09:00:00', '2026-11-17T09:30:00', '2026-11-17T09:30:00', '2026-11-17T10:00:00'), false);
});

test('overlaps detects full containment', () => {
  assert.strictEqual(overlaps('2026-11-17T09:00:00', '2026-11-17T10:00:00', '2026-11-17T09:15:00', '2026-11-17T09:45:00'), true);
});

test('generateSlots produces 30-min slots from 09:00 to 18:00', () => {
  const slots = generateSlots();
  assert.strictEqual(slots.length, 18);
  assert.deepStrictEqual(slots[0], { start: '09:00', end: '09:30' });
  assert.deepStrictEqual(slots[17], { start: '17:30', end: '18:00' });
});

test('findConflict returns the overlapping active booking', () => {
  const bookings = [{ id: 1, roomId: 1, status: 'active', startTs: '2026-11-17T09:00:00', endTs: '2026-11-17T09:30:00' }];
  const c = findConflict(bookings, 1, '2026-11-17T09:15:00', '2026-11-17T09:45:00');
  assert.ok(c && c.id === 1);
});

test('findConflict ignores cancelled bookings (cancellation frees the slot)', () => {
  const bookings = [{ id: 1, roomId: 1, status: 'cancelled', startTs: '2026-11-17T09:00:00', endTs: '2026-11-17T09:30:00' }];
  assert.strictEqual(findConflict(bookings, 1, '2026-11-17T09:00:00', '2026-11-17T09:30:00'), null);
});

test('findConflict ignores other rooms', () => {
  const bookings = [{ id: 1, roomId: 2, status: 'active', startTs: '2026-11-17T09:00:00', endTs: '2026-11-17T09:30:00' }];
  assert.strictEqual(findConflict(bookings, 1, '2026-11-17T09:00:00', '2026-11-17T09:30:00'), null);
});

test('validateBookingInput rejects end before start', () => {
  assert.throws(() => validateBookingInput({ roomId: 1, userId: 1, title: 'x', startTs: '2026-11-17T10:00:00', endTs: '2026-11-17T09:00:00' }));
});

test('validateBookingInput rejects empty title', () => {
  assert.throws(() => validateBookingInput({ roomId: 1, userId: 1, title: '  ', startTs: '2026-11-17T09:00:00', endTs: '2026-11-17T09:30:00' }));
});

console.log(`\n${passed} test(s) passed.`);
