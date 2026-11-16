# MOCK usage statistics

This is synthetic offline documentation, not a model-generated result or capability score. The statistics function consumes snapshots from the booking library. The following standalone example checks both a broad range and a clipped range; expected numeric results are executable assertions rather than unverified output comments.

```js
import assert from 'node:assert/strict';
import { createStore, book, cancel, listBookings } from './booking-v1.mjs';
import { summarize } from './usage-v2.mjs';

const store = createStore();
book(store, 'A', '2026-03-01T09:00:00Z', '2026-03-01T10:00:00Z');
const cancelled = book(store, 'A', '2026-03-01T10:00:00Z', '2026-03-01T11:00:00Z');
book(store, 'B', '2026-03-01T09:30:00Z', '2026-03-01T10:30:00Z');
assert.equal(cancel(store, cancelled.id), true);
const records = listBookings(store);
assert.deepEqual(summarize(records, '2026-03-01T00:00:00Z', '2026-03-02T00:00:00Z'), {
  byRoom: {
    A: { activeCount: 1, reservedMinutes: 60, cancelledCount: 1, cancellationRate: 0.5 },
    B: { activeCount: 1, reservedMinutes: 60, cancelledCount: 0, cancellationRate: 0 },
  },
  totals: { activeCount: 2, reservedMinutes: 120, cancelledCount: 1, cancellationRate: 1 / 3 },
});
assert.deepEqual(summarize(records, '2026-03-01T09:30:00Z', '2026-03-01T09:45:00Z'), {
  byRoom: {
    A: { activeCount: 1, reservedMinutes: 15, cancelledCount: 0, cancellationRate: 0 },
    B: { activeCount: 1, reservedMinutes: 15, cancelledCount: 0, cancellationRate: 0 },
  },
  totals: { activeCount: 2, reservedMinutes: 30, cancelledCount: 0, cancellationRate: 0 },
});
```

Only records intersecting the selected half-open range contribute. Active duration is clipped; cancelled records outside the range contribute nothing. Results are plain dashboard inputs, not an interactive dashboard. No persistence or rendering is provided, and input records remain unchanged. The controller executes independent checks; scripted peer acceptance is not model-performance evidence.
