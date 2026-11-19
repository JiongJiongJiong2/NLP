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
  every availability, book, and cancel decision.
- `server.mjs` — HTTP layer. Loads state from `data/store.json`, passes it into
  `solve`, and persists the returned `state` on success. It never re-implements
  booking rules.
- `public/index.html` — UI calling the JSON API.

## Input contract

```
solve(input) -> output

input = {
  action: "availability" | "book" | "cancel",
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
}

output =
  { ok: true,  action, state, data }
| { ok: false, action, state, error: { code, message } }
```

Error codes: `BAD_DATE`, `BAD_SLOT`, `UNKNOWN_ROOM`, `DOUBLE_BOOKING`,
`NOT_FOUND`, `ALREADY_CANCELLED`, `CANCELLATION_NOT_ALLOWED`, `UNKNOWN_ACTION`.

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

// 4. cancel frees the slot
r = solve({ action: "cancel", state, bookingId: "bk-1" });
// r.ok === true; r.data.booking.status === "cancelled"
```

## HTTP API

| Method | Path | Body / query |
| --- | --- | --- |
| GET | `/api/config` | — |
| GET | `/api/availability` | `?date=YYYY-MM-DD&roomId=` |
| GET | `/api/bookings` | `?date=YYYY-MM-DD` |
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
