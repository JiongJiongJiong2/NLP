# MOCK booking usage

This is synthetic offline documentation, not a model-generated result or capability score. The module is a dependency-free ECMAScript library. Save the following standalone example beside the booking module and run it with Node.js ESM. The assertions express the example's expected behavior; the controller executes them independently.

```js
import assert from 'node:assert/strict';
import { createStore, book, availability, cancel, listBookings } from './booking-v1.mjs';

const store = createStore();
const first = book(store, 'A', '2026-03-01T09:00:00Z', '2026-03-01T10:00:00Z');
assert.equal(first.id, 'booking-1');
assert.equal(availability(store, 'A', '2026-03-01T09:30:00Z', '2026-03-01T09:45:00Z'), false);
assert.equal(availability(store, 'A', '2026-03-01T10:00:00Z', '2026-03-01T11:00:00Z'), true);
assert.equal(availability(store, 'B', '2026-03-01T09:30:00Z', '2026-03-01T09:45:00Z'), true);
assert.throws(() => book(store, 'A', '2026-03-01T09:30:00Z', '2026-03-01T09:45:00Z'));
assert.equal(cancel(store, first.id), true);
assert.equal(cancel(store, first.id), false);
assert.equal(availability(store, 'A', '2026-03-01T09:00:00Z', '2026-03-01T10:00:00Z'), true);
assert.deepEqual(listBookings(store).map(record => record.status), ['cancelled']);
const replacement = book(store, 'A', '2026-03-01T09:00:00.000Z', '2026-03-01T10:00:00.000Z');
assert.equal(replacement.id, 'booking-2');
```

State is opaque and in memory only. There is no persistence, server, UI or interactive dashboard. The script demonstrates import, creation, availability, cancellation and retained-record access. The module preserves supplied timestamps and uses half-open intervals. Model/fixture roles have file tools only; controller verification is separate from scripted peer review.
