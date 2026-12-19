# QA Report — Meeting Room Booking System + Manager Dashboard (task-2-s2)

**Reviewer:** qa (independent; did not author the code)
**Artifacts reviewed:** `app.py`, `templates/index.html`, `templates/dashboard.html`, `requirements.txt`, `README.md`
**Date of review:** 2026-11-21
**Verdict:** ⚠️ **Conditionally acceptable — NOT independently executed.** Static/code-level review only. Several concrete defects found (1 medium correctness/UX, 1 medium concurrency, plus low-severity items). No blocking defect was found in the core overlap/cancellation/dashboard *logic by inspection*, but the app has **not been run**, so acceptance is not granted.

---

## 0. Method and evidence limitations (read this first)

**What I could NOT do (important):**
- This environment exposes **no shell / process-execution tool** (only file, board, memory, web and `artifact_check` tools). I therefore **could not start the Flask server, could not create/query the SQLite DB, and could not exercise any HTTP endpoint or the browser UI.**
- I did **not** run `python app.py`, `pip install`, `curl`, or a browser. Any statement below about runtime behaviour is a **hand-trace / static inference**, not an observed result.

**What I DID do (executed):**
- `artifact_check` on `templates/index.html` → 1 inline script, **0 syntax errors** (browser behaviour NOT tested).
- `artifact_check` on `templates/dashboard.html` → 1 inline script, **0 syntax errors** (browser behaviour NOT tested).
- Full manual read and line-by-line logic trace of `app.py` and both templates.

**What remains INSPECTED-ONLY (not executed):** all Python logic, all SQL, all HTTP status codes, all chart rendering, all seed data.

> To actually accept this system, someone with a Python runtime must run the commands in §7 and confirm the results. Until then this is a code review, not a test pass.

---

## 1. Findings summary

| ID | Severity | Area | Title |
|----|----------|------|-------|
| D1 | **Medium** | Date/timezone | Frontend default dates use **UTC** (`toISOString`) while the server uses **local** time → default date can be off by one day |
| D2 | **Medium** | Concurrency | Overlap check is app-level only; **no DB constraint/transaction** → two simultaneous requests can both pass and create a double booking |
| D3 | Low | Security | Stored **XSS**: booking title/booker and room name are injected into `innerHTML` unescaped |
| D4 | Low | UX | "Busiest times" chart renders as a **blank card** (no bars, no "no data" message) when the range has no bookings |
| D5 | Low | Semantics | "Bookings per room" counts **confirmed only**; cancelled bookings are excluded from the booking count (definitional choice — confirm with manager) |
| D6 | Low | Data quality | Seed data can set `cancelled_at` **earlier than** `created_at` (cosmetic inconsistency) |
| D7 | Low | Display | Per-room rounded hours may not sum to the rounded total hours (rounding drift) |
| D8 | Info | Ops | `init_db()` runs at import time; multi-worker start-up can race on seeding |
| D9 | Info | Scope | No validation against past-date bookings or max duration; no auth (documented) |

No **High/Critical** defect was found by inspection in the core booking, cancellation, or dashboard-metric logic.

---

## 2. Detailed findings with reproduction steps

### D1 — Default dates are computed in UTC, server uses local time (Medium)
**Where:** `templates/index.html` (`const today = new Date().toISOString().slice(0,10);`) and `templates/dashboard.html` (`const iso = (d) => d.toISOString().slice(0,10);`). Server default in `app.py` uses `dt.date.today()` (local).
**Why it's wrong:** `toISOString()` always returns the **UTC** date. The server's `date.today()` is **local**. The two disagree whenever local time and UTC fall on different calendar days.
**Reproduction (by inspection):**
1. Set the machine/browser timezone to UTC+8 (e.g., Hong Kong).
2. Open the app at 07:00 local on 2026-11-21 (UTC is still 2026-11-20 23:00).
3. The booking form's Date field and the dashboard's "To" field default to **2026-11-20 (yesterday)**, not today.
4. Consequence: the dashboard's default 30-day window silently **excludes today's bookings**; a user booking "today" may book the wrong day.
**Symmetric case:** a user west of UTC (e.g., US) in the evening sees a default date of **tomorrow**.
**Note:** This is exactly the "timezone/date-boundary handling" edge case in the task. The app stores naive local timestamps and does no TZ conversion (documented assumption), but the *frontend default* is inconsistent with the *backend default*, which is a genuine defect.

### D2 — Double-booking prevention is not atomic (Medium)
**Where:** `api_create_booking` → `find_conflicts(...)` then `INSERT`, with no transaction/lock and no DB-level uniqueness or exclusion constraint.
**Why it matters:** The overlap rule itself is correct (see §3.1), but the check-then-insert is a classic TOCTOU race. Two requests for the same room/slot arriving close together can both read "no conflict" and both insert, producing a double booking — the exact problem the requester complained about.
**Reproduction (by inspection / to be confirmed at runtime):**
1. Start the app.
2. Fire two `POST /api/bookings` requests for the same `room_id`, `date`, `start`, `end` near-simultaneously (e.g., two browser tabs, or `curl` in parallel).
3. Expected (correct): one 201, one 409. Risk: both 201.
**Mitigating context:** README documents this limitation and the team is small, so real-world risk is low — but it is a real gap for a "prevent double bookings" requirement.

### D3 — Stored XSS via unescaped innerHTML (Low)
**Where:** `templates/index.html` builds table rows with `${b.title}`, `${b.booker}`, `${r.room}`, `${r.location}`; `templates/dashboard.html` injects room names. No HTML escaping.
**Reproduction (by inspection):**
1. Book a room with title `<img src=x onerror=alert(1)>`.
2. Open "Bookings for a day" for that date → the payload executes.
**Impact:** Low for a trusted small team with no auth, but it is a real defect and easy to trigger.

### D4 — Empty "Busiest times" chart shows a blank card (Low)
**Where:** `dashboard.html` → `bars($("chartTimes"), d.busiest_times.filter(t => t.bookings > 0), ...)`. When the range has no bookings the filtered array is empty, so `container.innerHTML = ""` and the card shows nothing (no bars, no message).
**Reproduction (by inspection):** open the dashboard with a date range containing no bookings → "Busiest times" card is empty while other cards show zeroed bars. Minor readability/UX issue.

### D5 — "Bookings per room" excludes cancelled bookings (Low, needs confirmation)
**Where:** `compute_dashboard` increments `pr["bookings"]` only in the `status == 'confirmed'` branch.
**Assessment:** This is consistent with the requirement ("cancelled … counted in cancellations") and with the overview card labelled "Confirmed bookings". However, the requirement phrase "how often each room is booked" is ambiguous — a manager might expect the booking count to include cancelled bookings. **Recommend confirming the intended definition with the requester** rather than assuming.

### D6 — Seed `cancelled_at` can precede `created_at` (Low, cosmetic)
**Where:** `seed_demo_data` sets `cancelled_at = start - random(1..48)h` and `created_at = start - random(1..7)d`; the two are independent, so a cancellation can appear to happen before the booking was created. Cosmetic only; does not affect metrics.

### D7 — Rounding drift between per-room and total hours (Low, cosmetic)
`reserved_hours` is rounded per room and for the total independently, so the sum of the per-room values can differ from the total by ±0.01–0.02 h. Cosmetic.

### D8 — `init_db()` at import time (Info)
`with app.app_context(): init_db()` executes on import. Under a multi-worker WSGI server, workers can race on the `COUNT(*)==0` seed check. Fine for the documented single-process dev run.

### D9 — Missing validations (Info)
No check that a booking is in the future, no maximum duration, no auth/permissions (all documented in README). Not required by the request, but worth stating.

---

## 3. Requirement-by-requirement verification (by inspection)

### 3.1 Double-booking prevention — logic CORRECT by inspection
- `find_conflicts` uses `b.start_ts < :new_end AND b.end_ts > :new_start` for the same room and `status='confirmed'`. This is the standard half-open-interval overlap test.
- Timestamps are fixed-width `YYYY-MM-DD HH:MM`, so SQLite's lexicographic string comparison equals chronological comparison. ✔
- Worked trace: existing 10:00–11:00; new 10:30–11:30 → `10:00 < 11:30` ✔ and `11:00 > 10:30` ✔ → conflict → 409. New 11:00–12:00 → `11:00 > 11:00` is false → no conflict → allowed (adjacent bookings correctly permitted). ✔
- Cancelled bookings are excluded from the check, so a cancelled slot is re-bookable. ✔
- **Caveat:** not atomic (D2).

### 3.2 Cancellation frees the room and is reflected in records — CORRECT by inspection
- `api_cancel_booking` sets `status='cancelled'` and `cancelled_at`, keeps the row (no delete). ✔
- Because `find_conflicts` only matches `status='confirmed'`, the room becomes available again. ✔
- Re-cancelling returns 409 ("already cancelled"). ✔
- The day list shows cancelled rows with a red pill and no Cancel button. ✔

### 3.3 Dashboard metrics — CORRECT by inspection for the stated rules
- Filter: `date(b.start_ts) BETWEEN start AND end` (SQLite `date()` parses `YYYY-MM-DD HH:MM`). ✔
- Per room: `bookings` and `reserved_minutes` incremented only for confirmed; `cancellations` only for cancelled. ✔ → **cancelled excluded from reserved time, counted in cancellations** (exactly as required).
- Busiest days = weekday of `start_ts` over confirmed bookings; busiest times = start hour over confirmed bookings. ✔
- Totals: `confirmed_bookings`, `cancelled_bookings`, `reserved_minutes/hours`. ✔
- Summaries: most/least used room, unused rooms, busiest day/time, cancellation rate. ✔
- **Edge cases:**
  - *Empty range:* `total_confirmed==0 and total_cancelled==0` → "No bookings were recorded…" summary; charts render zero-width bars (no crash). ✔ (but see D4 for the blank times chart).
  - *Single day (start==end):* works; `e < s` is rejected with 400. ✔
  - *Cancelled-only range:* `used` is empty → no most/least summary; unused-rooms + cancellation summary still produced; no crash. ✔
  - *Timezone/date boundary:* **defect D1** (frontend UTC default). Also note the documented limitation that a booking is attributed entirely to its start date — acceptable because bookings are same-day only.
  - *Deactivated room with records:* handled by the `pr is None` branch. ✔

### 3.4 Charts/summaries render and are readable — INSPECTED ONLY
- Dependency-free CSS bars; `bars()` guards against divide-by-zero with `Math.max(1, ...)`. ✔ by inspection.
- Both templates pass JS syntax check (0 errors). Browser rendering was **not** tested.
- Minor readability issue D4 (blank times chart when empty).

---

## 4. Executed vs inspected (explicit)

| Item | Status |
|------|--------|
| `artifact_check` index.html (JS syntax) | **Executed** — 0 errors |
| `artifact_check` dashboard.html (JS syntax) | **Executed** — 0 errors |
| Read all source files | **Executed** |
| Start Flask server / create DB | **NOT executed** (no runtime tool) |
| HTTP endpoints (book/cancel/availability/dashboard) | **NOT executed** — inspected only |
| Browser UI / chart rendering | **NOT executed** — inspected only |
| Seed data correctness | **NOT executed** — inspected only |

---

## 5. Recommended next steps (do NOT treat as fixes — for the dev/release owner)

1. **Run the app** and execute the test matrix in §6; capture actual HTTP status codes and dashboard JSON.
2. Fix D1 (use local date, e.g., build the date from local components, not `toISOString`).
3. Consider D2 (wrap check+insert in a transaction, or add a DB-level guard) if concurrency matters.
4. Escape user-supplied strings before `innerHTML` (D3).
5. Add a "no data" message for empty charts (D4).
6. Confirm the intended definition of "bookings per room" with the requester (D5).

---

## 6. Test matrix to run at runtime (not yet executed)

| # | Scenario | Expected |
|---|----------|----------|
| T1 | Book 10:00–11:00 room A, then 10:30–11:30 room A | 2nd → 409, conflict listed |
| T2 | Book 10:00–11:00 room A, then 11:00–12:00 room A | 2nd → 201 (adjacent allowed) |
| T3 | Book room A, cancel it, re-book same slot | re-book → 201 |
| T4 | Cancel an already-cancelled booking | 409 |
| T5 | Dashboard over a range with 0 bookings | totals 0; "No bookings…" summary; no crash |
| T6 | Dashboard single day | matches that day's records |
| T7 | Range with confirmed + cancelled | reserved time excludes cancelled; cancellations counted |
| T8 | `start > end` | 400 error shown |
| T9 | Default dates at UTC+8 morning | should equal local today (currently fails → D1) |
| T10 | Two parallel identical bookings | one 201, one 409 (currently at risk → D2) |

---

## 7. Exact commands for a runtime-capable reviewer

```bash
pip install -r requirements.txt
python app.py            # then open http://127.0.0.1:5000 and /dashboard
# API smoke tests:
curl "http://127.0.0.1:5000/api/rooms"
curl "http://127.0.0.1:5000/api/dashboard?start=2026-10-23&end=2026-11-21"
```

---

## 8. Acceptance statement

- **Independent execution: NOT performed** (no runtime available to this reviewer).
- **Static/code review: performed.** Core overlap, cancellation, and dashboard-metric logic are **correct by inspection** and satisfy the stated rules, including the cancelled-excluded-from-reserved-time rule.
- **Acceptance: NOT granted.** Release should be gated on (a) an actual run of the §6 matrix, and (b) a decision on D1/D2/D5.
