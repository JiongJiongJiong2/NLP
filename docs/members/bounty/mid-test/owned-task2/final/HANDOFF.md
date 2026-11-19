# Developer Handoff

## Run command

```
node server.mjs
```

Open <http://localhost:3000>. Works in a fresh directory: no install, no
dependencies, and `data/store.json` is created on first use.

## Architecture

- `booking-rules.mjs` — the single source of booking truth. Exports
  `solve(input) -> JSON` (pure, synchronous, no I/O, no clock, no randomness)
  and `DEFAULT_CONFIG`. The server imports this exact module and calls it for
  every availability, book, cancel, and dashboard decision.
- `server.mjs` — HTTP layer. Loads state from `data/store.json`, passes it into
  `solve`, and persists the returned `state` on success. It never re-implements
  booking rules or dashboard aggregation.
- `public/index.html` — UI calling the JSON API, including the manager
  dashboard.

## Input contract

```
solve(input) -> output

input = {
  action: "availability" | "book" | "cancel" | "dashboard",
  config?: {                       // optional; defaults applied per field
    rooms: [{ id, name }],
    timezone: string,              // e.g. "UTC"
    slotMinutes: number,           // e.g. 30
    openTime: "HH:MM",             // e.g. "08:00"
    closeTime: "HH:MM",            // e.g. "18:00"
    allowSameDayCancel: boolean
  },
  state?: { bookings: [...], seq: number },   // caller-owned persistence
  now?: "YYYY-MM-DD" | ISO string,            // used only for cancel policy
  // availability: date, roomId?
  // book:         roomId, date, start, end, title?, bookedBy?
  // cancel:       bookingId
  // dashboard:    from?, to?   (inclusive YYYY-MM-DD range; both optional)
}

output =
  { ok: true,  action, state, data }
| { ok: false, action, state, error: { code, message } }
```

Error codes: `BAD_DATE`, `BAD_RANGE`, `BAD_SLOT`, `UNKNOWN_ROOM`,
`DOUBLE_BOOKING`, `NOT_FOUND`, `ALREADY_CANCELLED`,
`CANCELLATION_NOT_ALLOWED`, `UNKNOWN_ACTION`.

### Dashboard output (action: "dashboard")

`data` is the aggregation the manager UI renders:

```
data = {
  from, to, dayCount,
  totals: { bookings, cancelled, reservedMinutes, reservedHours,
            rooms, utilizationPct },
  rooms: [ { roomId, name, bookings, cancelled, reservedMinutes,
             reservedHours, utilizationPct } ],   // sorted by bookings desc
  busiestDays:  [ { date, bookings, reservedMinutes, reservedHours } ],
  busiestTimes: [ { time, bookings } ],           // by start time
  cancellations: { total, byRoom: [ { roomId, name, cancelled } ] }
}
```

Cancelled bookings are counted in `cancelled`/`cancellations` and excluded
from `bookings` and reserved time. `utilizationPct` is reserved minutes over
open-hours capacity for the range (null when the range is open-ended).

### Example

```js
import { solve } from "./booking-rules.mjs";

let state = { bookings: [], seq: 0 };

// 1. book
let r = solve({
  action: "book",
  state,
  config: { rooms: [{ id: "room-a", name: "Room A" }], slotMinutes: 30 },
  roomId: "room-a", date: "2026-11-18",
  start: "09:00", end: "10:00",
  title: "Team sync", bookedBy: "alice",
});
// r.ok === true; r.data.booking.id === "bk-1"
state = r.state;

// 2. overlapping book is rejected
r = solve({ action: "book", state, roomId: "room-a", date: "2026-11-18",
            start: "09:30", end: "10:30" });
// r.ok === false; r.error.code === "DOUBLE_BOOKING"

// 3. availability shows the busy slot
r = solve({ action: "availability", state, date: "2026-11-18" });
// r.data.rooms[0].slots[2] -> { start: "09:00", end: "09:30", available: false, ... }

// 4. dashboard aggregates the range
r = solve({ action: "dashboard", state, from: "2026-11-01", to: "2026-11-30" });
// r.data.totals.bookings === 1
// r.data.rooms[0] -> { roomId: "room-a", bookings: 1, reservedHours: 1, ... }
// r.data.busiestDays[0].date === "2026-11-18"
// r.data.busiestTimes[0].time === "09:00"

// 5. cancel frees the slot and is counted as a cancellation
r = solve({ action: "cancel", state, bookingId: "bk-1" });
// r.ok === true; r.data.booking.status === "cancelled"
r = solve({ action: "dashboard", state });
// r.data.totals.cancelled === 1; r.data.totals.bookings === 0
```

## HTTP API

| Method | Path | Body / query |
| --- | --- | --- |
| GET | `/api/config` | — |
| GET | `/api/availability` | `?date=YYYY-MM-DD&roomId=` |
| GET | `/api/bookings` | `?date=YYYY-MM-DD` |
| GET | `/api/dashboard` | `?from=YYYY-MM-DD&to=YYYY-MM-DD` |
| POST | `/api/book` | `{ roomId, date, start, end, title, bookedBy }` |
| POST | `/api/cancel` | `{ bookingId }` |

## Defaults used (requester did not reply in this run)

The requester was asked in-group for room list, timezone, booking granularity,
and cancellation policy. No reply was available in this unattended run, so the
reversible defaults below were used. They are all single-field overrides in
`DEFAULT_CONFIG` / the server's `CONFIG` and can be changed without touching
logic:

- **Rooms:** Room A, Room B, Room C (`room-a`/`room-b`/`room-c`).
- **Timezone:** single timezone, `UTC` (times are wall-clock strings; no
  conversion is applied).
- **Granularity:** 30-minute slots, open 08:00–18:00.
- **Cancellation policy:** same-day cancellation allowed; cancelled bookings
  are retained with `status: "cancelled"` so records stay auditable.

To change any of these, edit `DEFAULT_CONFIG` in `booking-rules.mjs` (or the
`CONFIG` object in `server.mjs`).

## Release verification (v1.1)

- Module re-executed by release: dashboard with no range -> `from=null,
  to=null`; with `from` only -> `from` set, `to=null`; per-room counts,
  reserved time, busiest day/time, and cancellations correct.
- `server.mjs` imports the exact standalone module `./booking-rules.mjs`
  (sha256 `b0e1a2b0eca8b997eb2b94fbcc845b1ace9884d13e462209d175191dd3a855c6`).
- Fresh-directory startup: `node server.mjs` creates `data/store.json` on
  first use; no install or dependencies.
