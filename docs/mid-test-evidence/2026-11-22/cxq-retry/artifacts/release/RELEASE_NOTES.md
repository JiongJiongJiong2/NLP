# Release Notes — Meeting Room Booking System

- **Version:** 1.2 (release package)
- **v1.2 change:** added a manager Dashboard tab (date-range filter, per-room
  booking counts and total reserved hours, busiest day-of-week and start-hour
  charts, cancellation frequency) and a new cancellation log
  (`mrb.cancellations.v1`). Cancellations made before v1.2 are **not
  recoverable** and are not counted. All v1.1 booking/cancel/availability flows
  are unchanged. See the "Manager dashboard" section in `README.md`.
- **v1.2 verification:** `artifact_check` on `release/index.html` → 1 inline
  script, 0 syntax errors, `browserBehaviorTested=false` (static parse only; no
  live browser run). Dashboard logic was reviewed by reading the code only.
- **v1.2 post-review fix (release, task-2):** applied QA finding L6 — the
  dashboard now shows an explicit warning when the start date is after the end
  date (previously a silent empty result). Re-checked with `artifact_check`
  (1 inline script, 0 syntax errors, `browserBehaviorTested=false`). QA findings
  M1 (cancellation log not in Export/Import) and M2 ("Delete all" leaves the log
  intact) remain open and are disclosed in `QA_REPORT_DASHBOARD.md`.
- **v1.2 provisional assumptions:** cancellation rate is approximated as
  cancellations ÷ (active + cancelled bookings) in range; "busiest time" counts
  each booking once by its start hour; cancellations are filtered by the
  cancelled booking's date; the bulk "Delete all" is not logged as a
  cancellation. All unconfirmed.

- **Version (previous):** 1.1 (release package)
- **Date:** 2026-11-22
- **Artifact:** `release/index.html` (single self-contained file, no dependencies)
- **Docs:** `release/README.md` (usage), this file (release notes)
- **Supersedes:** the reviewed v1.0 artifact at workspace root `index.html`
  (kept unchanged for traceability). v1.1 is a copy of v1.0 with the feasible
  QA fixes applied; the original files were not modified.

## What works (by code inspection; see verification status)

1. **Check availability** — a room × 30-minute grid (08:00–20:00) for a chosen
   date, with free/booked cells and a room filter.
2. **Book a room** — validated form (room, date, start, end, title, booker) with
   confirmation; free slots are clickable and keyboard-operable.
3. **Cancel a booking** — Bookings list with a Cancel button (confirm prompt);
   the record is removed and the slot immediately shows free again.
4. **Double-booking prevention** — overlap rule `newStart < existingEnd &&
   existingStart < newEnd` rejects overlapping bookings for the same room/date;
   back-to-back bookings are allowed.
5. **Persistence** — bookings saved in browser `localStorage` (`mrb.bookings.v1`).
6. **Export / Import JSON**, **Load sample data**, **Delete all**.

## Changes in v1.1 (fixes for QA findings, task-1-s2)

| QA finding | Severity | Status in v1.1 |
|---|---|---|
| H1 — multi-tab use silently loses data (last-write-wins) | High | **Mitigated.** Added a `storage` event listener to re-sync other tabs, and the app now re-reads storage before every book/cancel so a stale tab cannot clobber newer data. (Still not a true multi-user lock; see limitations.) |
| H2 — per-browser storage, not shared across computers | High (scope gap) | **Not fixed (needs a backend).** Disclosed prominently in the app banner and README; raised with the requester via `ask_human`. |
| M1 — Import bypasses validation, can reintroduce double bookings | Medium | **Fixed.** Import now validates each record (date, times, hours, 30-min boundary, end>start) and rejects overlaps within the imported set; skipped records are reported. |
| M2 — no auth/ownership; anyone can cancel anyone's booking | Medium | **Not fixed (needs a backend/login).** Disclosed. |
| L1 — past dates bookable | Low | **Fixed.** Past dates are rejected and the date pickers set `min` to today. |
| L2 — date regex accepts impossible dates | Low | **Partially fixed.** Import now also checks the date format; the picker constrains manual entry. |
| L3 — first run auto-seeds fake sample bookings | Low | **Fixed.** The app now starts empty; sample data is opt-in via the button. |
| L4 — busy cells hover-only / not keyboard-accessible | Low | **Improved.** Free slots are focusable (`tabindex`, `role=button`, `aria-label`) and respond to Enter/Space. Busy-cell details are still tooltip-only. |
| L5 — only first overlapping booking shown per cell | Low | **Not fixed.** Cosmetic; only reachable if overlapping records exist. |
| L6 — cancel ignores `save()` failure | Low | **Fixed.** Cancel now checks the save result and rolls back with an error message if the write fails. |

## Known limitations (disclosed, not hidden)

- **Not a shared team database (H2).** `localStorage` is per-browser. Two people
  on different computers will not see each other's bookings unless they
  export/import. This is the main gap versus the original request ("shared
  spreadsheet", team). A true shared version needs a backend (e.g. a small
  Node/Flask service with SQLite and an atomic overlap check) — not included
  because no server was available in this environment.
- **No authentication or permissions (M2).** No owner/admin roles; anyone can
  cancel any booking.
- **Concurrency is only partially handled (H1).** The storage listener and
  re-read-before-write reduce clobbering, but two people booking the exact same
  slot at the exact same instant in the same browser could still race. A backend
  with an atomic check is the real fix.
- **No timezone handling** — dates/times are plain local strings.
- **No recurring meetings, email invites, or room equipment/features.**
- **Busy-cell details are tooltip-only** (not shown on touch devices).
- **No automated test suite.**

## Provisional assumptions (unconfirmed)

Room list (Aurora/Borealis/Cascade/Delta/Everest), working hours 08:00–20:00,
30-minute slots, single team, no auth, per-browser storage, past dates rejected.
All are configurable via constants at the top of the script in `index.html`.
The requester offered to answer questions but none were blocking, so these were
proceeded with and are labeled provisional.

## Verification status — executed vs. inspected

- **Executed (tool-confirmed):** `artifact_check` on `release/index.html` →
  1 inline script, 0 syntax errors, `browserBehaviorTested=false` (static parse
  only). Full source read of the v1.0 artifact and QA report.
- **Inspected only (not executed):** all behavioral claims above are from code
  tracing. **No live browser run and no automated tests were performed** in this
  environment (no GUI/browser or JS runner available).
- **Not done:** end-to-end click-through, real multi-tab test, real import test.
  A human must open `release/index.html` in a browser to confirm the three flows.

## Open question for the requester

Is a single-browser tool acceptable for now, or is a shared backend required so
the whole team sees the same bookings? (Recorded via `ask_human`; unanswered as
of this release.)
