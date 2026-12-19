# Release Notes — Meeting Room Booking System + Manager Dashboard

**Version:** 1.0.0
**Release date:** 2026-11-21
**Release type:** First packaged release (release candidate)
**Status:** ⚠️ **Conditionally acceptable — NOT independently executed. Acceptance NOT granted.**

---

## 1. What this release is

A single, self-contained web app (Python + Flask + SQLite) that gives a small
team a shared way to manage meeting rooms, replacing the shared spreadsheet:

* check room availability for a date/time,
* book a room with **double-booking prevention**,
* cancel a booking (the record is kept and marked `cancelled`, so the room is
  freed and history is preserved — fixing the "records not updated after
  cancellation" problem),
* a **manager dashboard** that, for a selected date range, shows how often each
  room is booked, total time reserved per room, the busiest days and times, and
  how often bookings are cancelled — with charts and text summaries to help
  decide on room allocation.

> Note: the earlier base-system task (task-1) failed/timed out, so no prior
> artifact existed. This release therefore contains **both** the core booking
> functionality and the new dashboard as one integrated app.

---

## 2. Contents of this release

| File | Purpose |
|------|---------|
| `app.py` | Flask + SQLite app: DB schema, booking logic, dashboard API, entry point, version constant |
| `templates/index.html` | Booking UI (availability check, book, cancel, add room) |
| `templates/dashboard.html` | Manager dashboard (date range, cards, summaries, bar charts) |
| `requirements.txt` | Python dependency: `Flask>=3.0,<4.0` |
| `README.md` | Full run instructions, feature usage, API table, data model, assumptions, limitations |
| `USER_GUIDE.md` | Concise end-user instructions (start, book/cancel, dashboard) |
| `VERSION` | Version identifier (`1.0.0`) |
| `RELEASE_NOTES.md` | This file |
| `QA_REPORT.md` | Independent QA review (task-2-s2) with findings and test matrix |
| `bookings.db` | Created automatically on first run (not shipped; seeded with demo data) |

**Version identifier:** `1.0.0`, defined in the `VERSION` file, in
`app.py` (`__version__ = "1.0.0"`), and exposed at `GET /api/version`.

---

## 3. Verification status (read this before relying on the app)

This release is honest about what was and was not done. **The app has not been
run end-to-end by anyone in this workspace.**

| Activity | Who | Status |
|----------|-----|--------|
| Code written | dev (s1) | Done |
| Static review of all source files | qa (s2) | **Executed** (read-only) |
| JS syntax check of both templates (`artifact_check`) | qa (s2) | **Executed** — 0 syntax errors (browser behaviour NOT tested) |
| Start Flask server / create SQLite DB | — | **NOT executed** (no runtime tool available) |
| Call any HTTP endpoint (book/cancel/availability/dashboard) | — | **NOT executed** — inspected only |
| Render UI / charts in a browser | — | **NOT executed** — inspected only |
| Independent acceptance | qa (s2) | **NOT granted** |

**Conclusion:** the core overlap, cancellation, and dashboard-metric logic is
**correct by inspection**, but the app is **not claimed to be tested, run, or
accepted**. A runtime-capable reviewer should run the QA test matrix
(`QA_REPORT.md` §6, T1–T10) before this is treated as production-ready.

---

## 4. Known limitations

* No user accounts/permissions or authentication — any user can book or cancel
  (suitable for a small trusted team; a manager-only login was not requested).
* No email notifications and no recurring bookings.
* No edit/reschedule of an existing booking — cancel and re-book instead.
* Overlap checks are enforced in application code only (check-then-insert, no
  DB constraint/transaction), so two near-simultaneous identical requests could
  in theory both succeed (QA finding **D2**, Medium). Low risk for a small team.
* Dashboard filters by booking **start date** within the selected range.
* ~~Frontend default dates are computed in UTC while the server uses local time,
  so the default date can be off by one day for non-UTC users (QA finding
  **D1**, Medium).~~ **Fixed in this release:** both templates now build the
  default date from local date parts (`getFullYear/getMonth/getDate`) instead of
  `toISOString()`, so the default matches the server's local date. Fix is
  syntax-checked only (not run in a browser).
* "Bookings per room" counts **confirmed** bookings only; cancelled bookings are
  reported separately under cancellations (QA finding **D5** — confirm the
  intended definition with the manager).
* Minor cosmetic issues: empty "Busiest times" chart shows a blank card (D4);
  seed data can show `cancelled_at` before `created_at` (D6); per-room rounded
  hours may not sum exactly to the rounded total (D7).
* No validation against past-date bookings or a maximum duration (D9).

See `QA_REPORT.md` for full details and reproduction steps.

---

## 5. Documented assumptions

These were recorded because the earlier hosting/room-count question went
unanswered (no user reply was invented):

1. **Self-contained app** — Python/Flask + SQLite, runnable on a shared machine
   or small internal server; no external DB or cloud service required.
2. **Configurable room list with default names** — five default rooms are seeded
   (Aurora, Borealis, Cascade, Dune, Everest); the list is configurable via the
   UI/API or by editing `DEFAULT_ROOMS` in `app.py`.
3. **Single timezone / local time** — all times are the server's local time; no
   timezone conversion.
4. **Same-day bookings only** — a booking must start and end on the same date.
5. **No authentication** — suitable for a small trusted team.
6. **Charts are dependency-free** (plain HTML/CSS bars) so the app works fully
   offline without a CDN.

---

## 6. How to get started

See `USER_GUIDE.md` for concise end-user instructions, or `README.md` for the
full reference. Quick start:

```bash
pip install -r requirements.txt
python app.py
# open http://127.0.0.1:5000  (dashboard at /dashboard)
```
