# QA Report — Meeting Room Booking System (task-1-5)

Verdict: PASS. No release blocker found.

## Scope & method
Exercised the actual production module `booking-rules.mjs` (sha256
e1cf4cf0a62723ac9e4a38b57739668020e7ae15acc4dc9f8b0d89d0284edb01) via
run_artifact_js with independent cases BEFORE reading implementation detail,
then inspected server/UI wiring with targeted excerpts.

## Evidence

### 1. Module contract (pure / synchronous)
- `booking-rules.mjs` has no `import` statements, no `Date`, no `random`
  (find_in_artifact: "import" -> 0 matches, "Date" -> 0 matches, "random" ->
  only the doc comment). Exports `solve` and `DEFAULT_CONFIG`; `solve` returns
  a plain object synchronously. PASS.

### 2. Double-booking prevention (state passed explicitly)
- Adjacent 10:00-11:00 after 09:00-10:00 -> ok:true (correct, no overlap).
- Partial overlap 09:30-10:30 -> ok:false DOUBLE_BOOKING.
- Exact overlap 09:00-10:00 -> ok:false DOUBLE_BOOKING.
- Same time, different room (room-b) -> ok:true.
- Same time, different date -> ok:true.
- Booking over a cancelled record -> ok:true (slot freed). PASS.

### 3. Availability accuracy
- availability for 2026-11-20 room-a with active 09:00-10:00 marks 09:00-09:30
  and 09:30-10:00 available:false with bookingId bk-1; all other 30-min slots
  available:true. PASS.

### 4. Cancellation updates
- cancel bk-1 -> ok:true, record status:"cancelled", cancelledAt set.
- cancel again -> ok:false ALREADY_CANCELLED.
- cancel unknown id -> ok:false NOT_FOUND. PASS.

### 5. Validation
- UNKNOWN_ROOM, BAD_SLOT (bad time / out of hours), UNKNOWN_ACTION all
  returned as structured errors. PASS.

### 6. Server wiring
- `server.mjs` (sha256 f781a117f66b...) imports the exact module:
  `import { solve, DEFAULT_CONFIG } from "./booking-rules.mjs";` and routes
  every decision through `run()` -> `solve({config, state, now, ...input})`.
- Durable store: `saveState` does `fs.mkdirSync(DATA_DIR,{recursive:true})` +
  `fs.writeFileSync(STORE_FILE, ...)`; `loadState()` on boot. Store created on
  first use. PASS.

### 7. Browser UI
- `public/index.html` (sha256 f318b44e9df8...) calls /api/config,
  /api/availability, /api/bookings, /api/book, /api/cancel. Availability,
  book, and cancel flows present. PASS.

## Reproduction
1. `node server.mjs` (Node 18+, zero deps) -> open http://localhost:3000.
2. Book room-a 2026-11-20 09:00-10:00; book 09:30-10:30 -> DOUBLE_BOOKING.
3. Check availability -> 09:00-10:00 busy.
4. Cancel the booking -> status cancelled; availability frees the slot.

## Outstanding checks
- Live HTTP round-trip and browser rendering were not executed in this
  sandbox (no network/process); verified by static wiring inspection only.
- Concurrency under simultaneous requests not load-tested (Node single-thread
  serializes; low risk).
