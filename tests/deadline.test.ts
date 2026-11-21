import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ExecutionDeadline } from '../src/runtime/deadline.js';

test('idle detection yields to the task deadline at and beyond the boundary', () => {
  let now = 100;
  const deadline = new ExecutionDeadline(300, () => now);
  assert.equal(deadline.remainingMs(), 300);
  assert.equal(deadline.idleDelayMs(50), 50);
  now = 350;
  assert.equal(deadline.remainingMs(), 50);
  assert.equal(deadline.idleDelayMs(49), 49);
  assert.equal(deadline.idleDelayMs(50), undefined);
  assert.equal(deadline.idleDelayMs(51), undefined);
  now = 400;
  assert.equal(deadline.expired(), true);
  assert.equal(deadline.idleDelayMs(1), undefined);
  now = 450; // A late idle callback still observes the already-expired deadline.
  assert.equal(deadline.expired(), true);
  assert.equal(deadline.remainingMs(), 0);
});

test('constructing or using a retry cannot move the existing task deadline', () => {
  let now = 0;
  const deadline = new ExecutionDeadline(300, () => now);
  now = 150;
  assert.equal(deadline.idleDelayMs(150), undefined);
  for (const time of [160, 180, 220, 250, 290]) {
    now = time;
    assert.equal(deadline.remainingMs(), 300 - time);
  }
  now = 300;
  assert.equal(deadline.expired(), true);
});
