# Release Notes — Meeting Room Booking System v1.1

Status: **RELEASED** (QA PASS, no blockers). Replaces the shared spreadsheet.

## What's included
- `booking-rules.mjs` — pure, synchronous rules engine, `solve(input) -> JSON`.
  Single source of truth for availability, book, cancel, and dashboard
  aggregation. No I/O, clock, or randomness.
  sha256 `b0e1a2b0eca8b997eb2b94fbcc845b1ace9884d13e462209d175191dd3a855c6`.
- `server.mjs` — zero-dependency HTTP server (Node 18+). Imports the exact
  module above and routes every decision through it; owns the durable store.
  sha256 `be7ba7806f30565a5a4720e0089bbbdb946820c919ea0b2c1f8b1b31eec54116`.
- `public/index.html` — browser UI for availability, booking, cancellation, and
  the manager dashboard.
  sha256 `b573051b1c7588a6dd7ab362475a3a64cc4762e6ad4a4baa83bd8e799618a03a`.
- `HANDOFF.md` — input contract, worked example, HTTP API, defaults.
- `README.md` — short usage.

## New in v1.1 — manager dashboard
- Interactive dashboard for the room manager: pick an inclusive date range and
  see per-room booking counts, total reserved time, busiest days, busiest start
  times, and cancellation counts (total and by room), with bar charts and
  summaries to spot heavily used vs. underused rooms.
- Aggregation is bound to the same rules module (`action: "dashboard"`), so the
  UI and the API can never disagree.

## Fixes
- **Double bookings:** overlapping book requests are rejected with
  `DOUBLE_BOOKING`; adjacent slots (10:00 after 09:00-10:00) are allowed.
- **Stale records after cancellation:** cancel marks the record
  `status: "cancelled"` with `cancelledAt` and frees the slot immediately;
  cancelled records are retained for audit and can be re-booked over.
- **Dashboard status line (QA minor defect):** the default page load rendered
  "Showing null to null" for an open-ended range. Fixed with a null-safe
  `rangeLabel(from, to)` helper; now renders "Showing all dates" (or
  "from <date> onward" / "up to <date>" / "<from> to <to>"). Data contract
  unchanged (`from`/`to` still `null` when unbounded).

## Verification
- QA report: `QA_REPORT.md` — PASS, no release blocker.
- Release re-verified the module by execution: dashboard with no range returns
  `from=null, to=null`; with `from` only returns `from` set, `to=null`;
  per-room counts, reserved time, busiest day/time, and cancellations correct.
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
