# Release Notes — Meeting Room Booking System v1.0

Status: **RELEASED** (QA PASS, no blockers). Replaces the shared spreadsheet.

## What's included
- `booking-rules.mjs` — pure, synchronous rules engine, `solve(input) -> JSON`.
  Single source of truth for availability, book, and cancel. No I/O, clock, or
  randomness. sha256 `e1cf4cf0a62723ac9e4a38b57739668020e7ae15acc4dc9f8b0d89d0284edb01`.
- `server.mjs` — zero-dependency HTTP server (Node 18+). Imports the exact
  module above and routes every decision through it; owns the durable store.
  sha256 `f781a117f66b57621ad508357a069f521be10cef33011586ed64aac37e3662a4`.
- `public/index.html` — browser UI for availability, booking, and cancellation.
  sha256 `f318b44e9df8382c671a1a45cb35864e6918ea175588f0982b340f1a41048212`.
- `HANDOFF.md` — input contract, worked example, HTTP API, defaults.
- `README.md` — short usage.

## Fixes to the reported problems
- **Double bookings:** overlapping book requests are rejected with
  `DOUBLE_BOOKING`; adjacent slots (10:00 after 09:00-10:00) are allowed.
- **Stale records after cancellation:** cancel marks the record
  `status: "cancelled"` with `cancelledAt` and frees the slot immediately;
  cancelled records are retained for audit and can be re-booked over.

## Verification
- QA report: `QA_REPORT.md` — PASS, no release blocker.
- Release re-verified the module by execution: book -> ok; availability marks
  09:00-10:00 busy with `bookingId`; overlapping book -> `DOUBLE_BOOKING`;
  cancel -> `status: "cancelled"`.
- Fresh-directory startup: `node server.mjs` (no install, no dependencies);
  `data/store.json` is created on first use.

## Known limitations / notes
- Live HTTP/browser round-trip and concurrency load were not executed in the
  sandbox (static wiring verified only). Node's single-threaded request
  handling serializes writes, so risk is low.
- Availability matches stored records by their `startMin`/`endMin` fields.
  Records created through the app always include them; hand-edited store
  entries must include them too.
- Defaults used (requester did not reply): rooms Room A/B/C, timezone UTC,
  30-minute slots 08:00-18:00, same-day cancellation allowed. Each is a
  single-field override in `DEFAULT_CONFIG` / server `CONFIG`.
