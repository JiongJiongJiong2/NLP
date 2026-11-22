# QA Report — Manager Dashboard (task-2-s2)

Reviewer: qa (independent). Date: 2026-11-22.
Artifacts reviewed: `release/index.html` (41,132 bytes, v1.2), `release/README.md`,
`release/RELEASE_NOTES.md`; cross-checked against prior `QA_REPORT.md` (task-1-s2).
Verdict: **Acceptable for a single-browser demo, with caveats.** The dashboard
metrics are, by code trace, computed correctly and the date filter is applied
consistently. No blocking defect found in the new dashboard logic. Two
data-integrity gaps around the cancellation log (M1, M2) and several low-severity
issues should be fixed or disclosed before this is presented as a reliable
management report. **No live browser run was possible**, so all behavior below is
code-trace inference, not execution.

## 1. What I actually executed vs. only inspected

**Executed (tool-confirmed):**
- `artifact_check` on `release/index.html` → `inlineScriptsChecked: 1`,
  `syntaxErrors: []`, `browserBehaviorTested: false`. This is a **static syntax
  parse only**; it does not execute the app or prove UI behavior.
- `workspace_read` of `release/index.html`, `release/README.md`,
  `release/RELEASE_NOTES.md`, root `QA_REPORT.md`, root `README.md` (full reads).
- `board_read` of the task board and prior task-2-s1 handoff.

**NOT executed (inspection only):**
- **No live browser run and no JS execution.** This environment has no GUI
  browser and no code-execution tool, so I could not click through the dashboard,
  could not render the SVG charts, and could not run the inline JS. Every
  "works"/"correct" statement below is a **manual code-trace inference**.
  `browserBehaviorTested=false` confirms the author also did not run it.
- No automated test suite exists in the artifact.

**Residual uncertainty:** Because nothing was executed, chart rendering, DOM
wiring, and click behavior are unverified. A human must open
`release/index.html` in a browser to confirm the dashboard end-to-end.

## 2. Requirement-by-requirement verification (code trace)

### (a) Date-range filtering applied consistently to every metric — PASS (by trace)
`renderDashboard()` reads `dash-start`/`dash-end`, then
`bs = bookings.filter(b => inRange(b.date, start, end))` and
`cs = cancellations.filter(c => inRange(c.date, start, end))`. **Every** metric
is derived from `bs`/`cs` only: per-room counts and minutes (`counts`, `mins`),
day-of-week (`dowCounts`), start-hour (`hourCounts`), cancellations (`cancels`),
and the KPIs (`bs.length`, `cs.length`, summed `mins`). `inRange` is an inclusive
ISO-string comparison (`dateStr < start` / `dateStr > end`), which is correct for
`YYYY-MM-DD`. Empty range = all data, as documented. No metric reads the raw
`bookings`/`cancellations` arrays directly. **Consistent.**

### (b) Per-room counts and total reserved durations — PASS (by trace), with minor caveats
- Counts: `counts[b.room]++` per booking in range. Correct.
- Duration math: `mins[b.room] += (toMin(b.end) - toMin(b.start))`; `toMin`
  parses `HH:MM` to minutes. For valid records (end > start, 30-min boundaries,
  within 08:00–20:00) this is exact. Correct.
- Boundary/overlap: overlaps are prevented at booking time and on import, so no
  double counting of the same room/time. Back-to-back bookings are distinct and
  correctly summed. Correct.
- Caveat (L3): `isValidRecord()` (used by `load()`) checks only field *types*,
  not `end > start`. A hand-edited/corrupt localStorage record with `end <= start`
  would contribute a **negative** duration to the total. Not reachable through
  the UI, but the dashboard trusts stored data.
- Caveat (L4): a booking whose `room` is not in `ROOMS` is counted in the
  "Active bookings" KPI but omitted from the per-room table and from the
  "Total reserved time" KPI (which sums only known rooms). Minor inconsistency.

### (c) Busiest day-of-week and busiest time-of-day — PASS (by trace)
- Day-of-week: `dowIndex(dateStr) = new Date(dateStr + "T00:00:00").getDay()`
  (local time) → correct weekday; `dowCounts` tallied over `bs`; `peakOf`
  returns the max label. Correct.
- Time-of-day: `hourCounts[parseInt(b.start.slice(0,2))]++`; bars built for
  hours 8..19 (`OPEN_MIN/60` to `CLOSE_MIN/60`), matching the documented
  08:00–19:00. Correct.
- Interpretation note (I1): each booking is counted **once, by its start hour**,
  so a 09:00–11:00 meeting counts only under 09:00. This is a defensible choice
  and is disclosed in the UI hint and README, but it is not "time occupied per
  hour". Ties are broken by first index (Sun before Mon) — cosmetic.

### (d) Cancellation frequency uses the new log; limitation disclosed — PASS (by trace), with gaps
- `logCancellation(b)` appends `{id, room, date, start, end, title, booker,
  cancelledAt}` to `mrb.cancellations.v1` and is called from `onCancelClick()`
  after the booking is removed. Correct wiring.
- Rate = `cs.length / (bs.length + cs.length)` (cancellations ÷ bookings that
  existed in range). Mathematically bounded 0–100% and matches the README.
- Disclosure: the in-app banner (`#dash-cancel-note`) and README both state that
  pre-v1.2 cancellations are unrecoverable and not counted, and that "Delete all"
  is not logged. **Disclosure requirement met.**
- Gap (M1): the cancellation log is **not included in Export/Import JSON**
  (`onExport` serialises `bookings` only; `onImportFile` replaces `bookings`
  only). Cancellation history is therefore not backed up or portable, and after
  an import the numerator (`cs`) and denominator (`bs`) can come from
  inconsistent datasets, silently skewing the rate.
- Gap (M2): "Delete all bookings" clears `bookings` but **not** the cancellation
  log, so a full reset leaves stale cancellations in the dashboard. Not disclosed.
- Note (I2): cancellations are filtered by the cancelled booking's **date**, not
  `cancelledAt`; a booking cancelled today for a future date counts in the future
  date's range. Disclosed in RELEASE_NOTES as a provisional assumption.

### (e) Charts render from real data and handle edge cases — PASS (by trace)
`barChartSVG()` is fed only the computed arrays. Edge cases traced:
- Empty range: all values 0 → `niceMax = 1`, zero-height bars, axis still drawn;
  hints read "No bookings in range."; summary shows the "no usage summary"
  message. No divide-by-zero (`n = items.length || 1`). OK.
- Single day: one non-zero day-of-week bar; other bars zero. OK.
- No cancellations: cancel chart all-zero; hint shows "0 cancellation(s) logged
  in range." OK.
- All rooms equal: `buildSummary` detects `maxC === minC` and prints the
  "all rooms have the same number of bookings" hint. OK (see L5 for a cosmetic
  wrinkle).
- Caveat (L6): an inverted range (start > end) silently yields an empty result
  with no warning; the hint still prints "Range: start → end — 0 …". Minor UX.

### (f) No regression to availability/book/cancel/double-booking — PASS (by trace)
The v1.1 flows are present and unchanged in structure: `renderAvailability`,
`validateBooking` (overlap rule `aS < bE && bS < aE`), `onBookSubmit`,
`onCancelClick` (with save-failure rollback), import validation, sample, clear.
The dashboard is additive: `renderDashboard()` is called from `init`,
`switchTab`, and after book/cancel/import/sample/clear/storage events. Those
calls re-read storage via `load()`/`loadCancellations()` and do not mutate
booking state, so they cannot corrupt the existing flows. **No regression found
by trace.** (Cannot be confirmed without execution.)

## 3. Findings ranked by severity

### MEDIUM
- **M1 — Cancellation log excluded from Export/Import JSON.** Cancellation
  history is not backed up or portable; importing bookings can leave the
  dashboard's cancellation rate computed from mismatched data. Fix: include the
  cancellation log in export/import (or a combined backup), or clearly disclose
  that cancellations are not exported.
- **M2 — "Delete all bookings" does not clear the cancellation log.** After a
  full reset the dashboard still shows old cancellations, which can mislead a
  manager. Fix: offer to clear the log too, or disclose the behaviour.

### LOW
- **L3 — `isValidRecord()` does not enforce `end > start`.** A corrupt stored
  record can add a negative duration to "Total reserved time". Fix: validate
  durations on load or clamp negatives to 0.
- **L4 — Unknown-room bookings counted in the KPI but not in the per-room table
  or total time.** Minor inconsistency; only reachable via hand-edited storage.
- **L5 — "All rooms equal" still lists every room as both most- and least-used**
  before the clarifying hint. Cosmetic; consider suppressing the two callouts
  when `maxC === minC`.
- **L6 — Inverted date range (start > end) gives a silent empty result** with no
  validation message. Add a warning.
- **L7 — Ties in "busiest day/hour" are broken by first index** (Sun before Mon,
  08:00 before later hours) with no "tie" indication. Cosmetic.

### INFO / interpretation (not defects)
- **I1 — "Busiest time" counts each booking once by start hour**, not by time
  occupied. Disclosed; confirm this matches the manager's intent.
- **I2 — Cancellations filtered by booking date, not cancellation date.**
  Disclosed as a provisional assumption.
- **I3 — "Most/least used room" is based on booking count, not reserved time.**
  The time chart is separate; confirm the intended ranking basis.

## 4. Edge-case matrix (traced, not executed)

| Case | Expected | Trace result |
|---|---|---|
| Empty range (no bookings/cancellations) | No crash, clear empty state | PASS (zero bars, empty messages) |
| Single day in range | Only that day's data | PASS |
| No cancellations | 0 count, no rate error | PASS |
| All rooms equal | "all equal" message | PASS (cosmetic L5) |
| Back-to-back bookings | Both counted, durations summed | PASS |
| Overlapping records (via import) | Prevented on import | PASS (import validates) |
| Inverted range (start > end) | Warn user | FAIL (silent empty, L6) |
| Corrupt record end <= start | Non-negative duration | FAIL (negative, L3) |
| Cancellation then export/import | History preserved | FAIL (not exported, M1) |

## 5. Recommendation

- **Accept the dashboard for a single-browser demo**, with the caveats above.
  The core metric logic (filtering, counts, durations, day/hour peaks,
  cancellation rate) is correct by code trace, and the pre-v1.2 cancellation
  limitation is properly disclosed.
- **Before relying on it as a management report**, fix M1 and M2 (cancellation
  log backup/portability and reset behaviour) and add the L6 range warning.
- **Mandatory before sign-off:** a human must open `release/index.html` in a real
  browser and exercise the dashboard (apply ranges, empty range, single day, no
  cancellations, all-equal) plus the three legacy flows. I could not execute
  anything, so UI/chart rendering remains unverified.
- Existing files were preserved; this report is additive.

## 6. Residual uncertainty

- All behavioral results are **code-trace inferences**; no execution occurred
  (no browser, no JS runner available to me). `artifact_check` proves syntax
  only.
- Whether the manager wants "busiest time" by start hour vs. occupied time (I1),
  and "most used room" by count vs. time (I3), is **unconfirmed** — the
  requester offered to answer questions but none were asked. Treat as
  provisional.
- The pre-existing H2 scope gap (per-browser storage, not a shared team system)
  from `QA_REPORT.md` still applies and is unchanged by this dashboard.
