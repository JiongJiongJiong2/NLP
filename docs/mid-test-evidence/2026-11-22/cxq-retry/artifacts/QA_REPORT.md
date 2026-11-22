# QA Report — Meeting Room Booking System (task-1-s2)

Reviewer: qa (independent). Date: 2026-11-22.
Artifacts reviewed: `index.html` (23,623 bytes), `README.md`.
Verdict: **Conditionally acceptable for a single-user, single-browser demo. Not acceptable as a team-shared replacement for the spreadsheet without a shared backend.** No blocking defect in the core overlap logic, but there are real data-integrity and scope gaps (see H1, H2, M1).

## 1. What I actually executed vs. only inspected

**Executed (tool-confirmed):**
- `artifact_check` on `index.html` → `inlineScriptsChecked: 1`, `syntaxErrors: []`, `browserBehaviorTested: false`. This is a **static syntax parse only**; it does not execute the app or prove UI behavior.
- `workspace_read` of `index.html` and `README.md` (full source read).
- `board_read` / `read_shared` of task-1-s1 and task-1-plan.

**NOT executed (inspection only):**
- No live browser run. This environment has no GUI/browser and no code-execution tool, so I could **not** click through availability/booking/cancel, and could **not** run the inline JS. All behavioral claims below are from **manual code tracing**, not execution. `browserBehaviorTested=false` confirms the author also did not run it.
- No automated test suite exists in the artifact.

**Residual uncertainty:** Because nothing was executed, every "works" statement is a code-reading inference. A human must open `index.html` in a browser to confirm the three flows end-to-end.

## 2. Core requirements — code-trace assessment

| Requirement | Assessment | Evidence (code) |
|---|---|---|
| Availability display | Likely works | `renderAvailability()` builds room×30-min grid 08:00–20:00; `findBooking()` marks a slot busy if any booking overlaps it. |
| Successful booking | Likely works | `onBookSubmit()` validates, pushes record, `save()`, re-renders. |
| Cancellation updates records | Likely works | `onCancelClick()` splices record, `save()`, re-renders grid+list; freed slot shows free. |
| Double-booking prevention | Logic correct | `overlaps(aS,aE,bS,bE)= aS<bE && bS<aE`; `validateBooking()` rejects on clash. Back-to-back allowed; exact same time rejected. |

The overlap formula is the standard half-open-interval test and is correct. Validation order (room → date format → NaN → end>start → within hours → 30-min boundary → clash) is sound.

## 3. Findings

### HIGH

**H1 — Multi-tab / concurrent use causes silent data loss (last-write-wins clobber).**
`bookings` is held in memory and written wholesale to localStorage on every change. There is **no `window.addEventListener('storage', …)`** to reload other tabs, and no locking.
Repro:
1. Open `index.html` in two browser tabs (same browser).
2. Tab A: book Aurora 2026-11-22 09:00–10:00 → success.
3. Tab B (not refreshed): book Aurora 2026-11-22 11:00–12:00 → success.
4. Refresh either tab / open Bookings: only the **11:00–12:00** booking exists; the 09:00 booking is gone.
Cause: Tab B's stale in-memory array overwrites Tab A's write. Same-slot case: both tabs report "Booked" but only one record survives. This directly contradicts the user's stated pain ("records that are not updated"). Severity High for any multi-tab/multi-user expectation.

**H2 — Not a shared system: does not replace the team spreadsheet.**
Storage is per-browser `localStorage` (`mrb.bookings.v1`). Two teammates on different computers cannot see each other's bookings. The original request is explicitly about a **team** that "manages meeting rooms using a shared spreadsheet." The delivered app is single-user-per-browser; the only sharing path is manual Export/Import JSON. This is disclosed in the README, but it is a **scope gap vs. the original request**, not a minor limitation. Severity High (gap). Mitigation: a small shared backend (Node/Flask + SQLite) or a shared file/DB; the environment reportedly had no server, so this needs requester agreement.

### MEDIUM

**M1 — Import bypasses all validation, allowing double bookings and malformed records.**
`onImportFile()` only runs `isValidRecord()` (type checks on id/room/date/start/end) and then assigns `bookings = clean`. It does **not** check overlap, `start<end`, working hours, or 30-min boundaries.
Repro:
1. Bookings tab → Import JSON with a file containing two records for the same room/date with overlapping times (e.g. 09:00–10:00 and 09:30–10:30).
2. Both are accepted; the grid shows the slot busy but the system now holds a double booking — the exact failure the app claims to prevent.
Also: a record with `end < start` or `"9:00"`/garbage times is accepted; `toMin()` yields NaN and `overlaps()` returns false, so such a record is invisible in the grid but present in the list.

**M2 — No authentication/ownership; anyone can cancel anyone's booking.**
`onCancelClick()` cancels by id with only a `confirm()` prompt. Disclosed in README, but for a shared team tool this is a real risk (accidental/malicious cancellation). Severity Medium.

### LOW

**L1 — Past dates are bookable.** `validateBooking()` checks date *format* only (`/^\d{4}-\d{2}-\d{2}$/`), not that the date is today or later. Repro: set Date to 2020-01-01 and book → accepted. (The `type="date"` input also has no `min`.)

**L2 — Date regex accepts impossible dates.** `2026-13-45` passes the regex (only reachable via import, since the date picker constrains input). Low.

**L3 — First run auto-seeds fake sample bookings.** `init()` calls `onLoadSample()` when storage is empty, creating "Standup / Design review / All-hands" for today. A new user may mistake these for real bookings. Low/Medium usability.

**L4 — Availability busy cells are not keyboard-accessible and hover-only.** Free slots are `<td>` with a click handler (not `<button>`), and the booker/title is only in a `title` tooltip — unavailable on touch devices. Low (accessibility/usability).

**L5 — Only the first overlapping booking is shown per busy cell.** `findBooking()` returns the first match; if overlapping records exist (e.g. via import), the grid hides the others. Low.

**L6 — `save()` failure on cancel is not surfaced.** In `onCancelClick()` the return value of `save()` is ignored; if localStorage write fails, the record is removed from memory but the message still says "The slot is free again." Low.

## 4. Edge cases tested by trace (not execution)

- Same room/time exact duplicate → rejected (overlap true). PASS (by trace).
- Back-to-back (10:00–11:00 then 11:00–12:00) → allowed. PASS (by trace).
- Boundary 08:00–20:00 full day → allowed; 19:30–20:00 → allowed. PASS (by trace).
- End ≤ start → rejected with message. PASS (by trace).
- Non-30-min times → blocked by UI selects; only reachable via import (see M1).
- Concurrent bookings → FAIL (H1).
- Invalid input (empty title/booker) → rejected. PASS (by trace).

## 5. Gaps vs. original request

1. **Shared/team use (H2)** — the central requirement ("shared spreadsheet", team) is not met; per-browser storage only.
2. **Concurrency safety (H1)** — records can be lost, echoing the user's "records not updated" complaint.
3. **Import integrity (M1)** — can reintroduce double bookings.
4. No auth/ownership (M2), no recurring meetings, no timezone handling (disclosed).

## 6. Recommendation

- Do **not** present this as a finished team replacement. Present it as a working single-user prototype with a clear "not shared across computers" warning, or add a shared backend before delivery.
- Minimum fixes before team use: (a) add a `storage` event listener + re-read before write, or move to a backend with atomic overlap check; (b) validate overlaps on import; (c) add `min` on date inputs / reject past dates.
- A human must run the three flows in a real browser to confirm the UI (I could not).

## 7. Residual uncertainty

- All behavioral results are code-trace inferences; **no execution** occurred (no browser, no JS runner available to me).
- Whether the requester accepts a per-browser prototype (vs. a shared backend) is **unconfirmed** — the requester offered to answer questions but none were asked. Treat H2 as an open scope question.
