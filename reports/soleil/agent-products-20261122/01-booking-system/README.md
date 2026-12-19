# Meeting Room Booking System + Manager Dashboard

**Version 1.0.0** — see `VERSION`, `RELEASE_NOTES.md` and `USER_GUIDE.md`.

A small, self-contained web app (Python + Flask + SQLite) that lets a team:

* check room availability for a date/time,
* book a meeting room (with **double-booking prevention**),
* cancel a booking (the record is **marked cancelled, not deleted**, so the room
  becomes free again and history is kept),

and gives the room manager an **interactive dashboard** that, for a chosen date
range, shows how often each room is booked, the total time reserved per room,
the busiest days and times, and how often bookings are cancelled — with charts
and short text summaries to help decide on room allocation.

> Note: the earlier "base booking system" task failed/timed out, so this single
> deliverable contains **both** the core booking functionality and the new
> dashboard. No prior code existed in the workspace.

---

## Requirements

* Python 3.9+ (tested design target; see "Verification status" below)
* Flask (see `requirements.txt`). SQLite ships with Python — no separate DB server.

## Install & run (exact steps)

```bash
# 1. (optional) create a virtual environment
python -m venv .venv
# Windows:  .venv\Scripts\activate
# macOS/Linux:
source .venv/bin/activate

# 2. install dependencies
pip install -r requirements.txt

# 3. run the app
python app.py
```

Then open **http://127.0.0.1:5000** in a browser.

* The SQLite database `bookings.db` is created automatically on first run and is
  seeded with ~30 days of demo bookings so the dashboard is meaningful immediately.
* To start from a clean database, stop the app and delete `bookings.db`, then run
  `python app.py` again.
* Optional environment variables: `HOST` (default `127.0.0.1`), `PORT` (default
  `5000`), `BOOKING_DB` (path to the SQLite file). To let other machines on your
  network reach it, run with `HOST=0.0.0.0 python app.py`.

## How to use each feature

### Book a room (home page `/`)
1. Pick a **Date**, **Start** and **End** time (24-hour, same-day bookings).
2. Choose a **Room** from the dropdown (capacity is shown).
3. Click **Check availability** to see which rooms are free for that slot.
4. Enter a **Meeting title** and **Your name**, then click **Book**.
   * If the room is already booked for an overlapping time, the booking is
     **rejected** with a "Double booking" message and the conflicting booking(s)
     are listed.

### Cancel a booking
* In the "Bookings for a day" section, choose a date and click **Show bookings**.
* Click **Cancel** next to a booking. Its status changes to `cancelled`, it stays
  in the list (greyed/red pill), and the room becomes available again for that slot.

### Add / configure rooms
* Use the "Add a room" form (name, capacity, location) to extend the room list.
* The room list is fully configurable: you can also edit the `DEFAULT_ROOMS` list
  in `app.py` before first run, or insert rows directly into the `rooms` table.

### Manager dashboard (`/dashboard`)
1. Choose a **From** and **To** date, then click **Update dashboard**.
2. Read the **Overview** cards (confirmed bookings, hours reserved, cancellations,
   number of rooms) and the **Summary** bullet points.
3. Use the bar charts to compare rooms:
   * **Bookings per room** and **Total time reserved per room** — spot heavily
     used vs underused rooms.
   * **Cancellations per room** — rooms with many cancellations may be over-booked
     or poorly matched to demand.
   * **Busiest days** and **Busiest times** — plan staffing/cleaning and consider
     reallocating rooms at peak hours.
4. All numbers are computed live from the booking records in the database for the
   selected range (nothing is hardcoded).

## API (used by the UI; also usable directly)

| Method | Path | Purpose |
|--------|------|---------|
| GET  | `/api/rooms` | list active rooms |
| POST | `/api/rooms` | add a room `{name, capacity, location}` |
| GET  | `/api/availability?date=&start=&end=` | availability for all rooms in a slot |
| GET  | `/api/bookings?date=` | list bookings (optionally for one day) |
| POST | `/api/bookings` | create booking `{room_id, title, booker, date, start, end}` |
| POST | `/api/bookings/<id>/cancel` | cancel a booking |
| GET  | `/api/dashboard?start=&end=` | dashboard metrics for a date range |

## Data model

* `rooms(id, name, capacity, location, active)`
* `bookings(id, room_id, title, booker, start_ts, end_ts, status, created_at, cancelled_at)`
  * `status` is `confirmed` or `cancelled`.
  * Times are stored as local text `YYYY-MM-DD HH:MM`.
  * Overlap rule: a new booking is rejected if an existing **confirmed** booking
    for the same room satisfies `existing.start < new.end AND existing.end > new.start`.

## Assumptions (documented, because the earlier hosting/room-count question was not answered)

1. **Self-contained app.** Delivered as a self-contained Python/Flask + SQLite web
   app that runs on a shared machine or small internal server; no external DB or
   cloud service is required.
2. **Configurable room list with default names.** The requester did not specify a
   room count or names, so five default rooms are seeded (Aurora, Borealis,
   Cascade, Dune, Everest). The list is configurable via the UI/API or by editing
   `DEFAULT_ROOMS`.
3. **Single timezone / local time.** All times are treated as the server's local
   time; there is no timezone conversion.
4. **Same-day bookings only.** A booking must start and end on the same date.
5. **No authentication.** Any user can book or cancel; suitable for a small trusted
   team. (A manager-only login was not requested.)
6. **Charts are dependency-free** (plain HTML/CSS bars) so the app works fully
   offline without a CDN.

## Limitations

* No user accounts/permissions, no email notifications, no recurring bookings.
* No edit/reschedule of an existing booking (cancel and re-book instead).
* Overlap checks are enforced in application code; for very high concurrency a DB
  constraint/transaction would be advisable.
* The dashboard filters by booking **start date** within the selected range.

## Verification status

* The code was written and statically reviewed by the developer. It has **not**
  been executed in this environment by the author (no runtime was available here),
  so it is **not** claimed as "tested" or "accepted". Independent execution and
  verification is performed in the QA step of this task.
* If you hit an issue, check that Flask is installed and that port 5000 is free.

## Files

```
app.py                  # Flask app: DB, booking logic, dashboard API, entry point
templates/index.html    # booking UI
templates/dashboard.html# manager dashboard UI
requirements.txt        # Python dependencies
README.md               # this file (full reference)
USER_GUIDE.md           # concise end-user instructions
RELEASE_NOTES.md        # version, contents, verification status, limitations
VERSION                 # version identifier (1.0.0)
QA_REPORT.md            # independent QA review (task-2-s2)
bookings.db             # created automatically on first run (not committed)
```

## Version

Current release: **1.0.0**. The version is defined in the `VERSION` file and in
`app.py` (`__version__`), and is exposed at `GET /api/version`.
