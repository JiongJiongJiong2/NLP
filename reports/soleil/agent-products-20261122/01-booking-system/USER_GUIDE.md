# User Guide — Meeting Room Booking System + Manager Dashboard (v1.0.0)

This guide is for everyone who uses the app: team members who book rooms, and
the manager who reviews usage on the dashboard.

> ⚠️ **Status note:** the app has been statically reviewed but **not run** in
> this workspace. If something does not work as described, see
> `RELEASE_NOTES.md` §3 and `QA_REPORT.md`.

---

## 1. Starting the app

You need Python 3.9+ installed. From the folder containing `app.py`:

```bash
# 1. (optional but recommended) create and activate a virtual environment
python -m venv .venv
# Windows:        .venv\Scripts\activate
# macOS / Linux:  source .venv/bin/activate

# 2. install the one dependency
pip install -r requirements.txt

# 3. start the app
python app.py
```

Then open a browser at:

* **http://127.0.0.1:5000** — booking page
* **http://127.0.0.1:5000/dashboard** — manager dashboard

Notes:

* On first run the app creates `bookings.db` and fills it with ~30 days of demo
  bookings so the dashboard is meaningful immediately. To start clean, stop the
  app, delete `bookings.db`, and run `python app.py` again.
* To let other people on your network use it, start with
  `HOST=0.0.0.0 python app.py` and share your machine's address.
* Optional settings: `HOST` (default `127.0.0.1`), `PORT` (default `5000`),
  `BOOKING_DB` (path to the database file).

---

## 2. Booking a room (any team member)

1. On the home page, choose a **Date**, **Start** and **End** time
   (24-hour clock; bookings must start and end on the same day).
2. Pick a **Room** from the dropdown (its capacity is shown).
3. Click **Check availability** to see which rooms are free for that slot. Each
   room is shown as *Available* or *Booked*.
4. Enter a **Meeting title** and **Your name**, then click **Book**.
   * If the room is already taken for an overlapping time, the booking is
     **rejected** with a "Double booking" message and the conflicting
     booking(s) are listed. Choose another room or time.

## 3. Cancelling a booking

1. In the **"Bookings for a day"** section, choose the date and click
   **Show bookings**.
2. Find your booking and click **Cancel**.
3. The booking's status changes to `cancelled`, it stays in the list (shown with
   a red pill), and the room becomes **available again** for that time slot.
   The record is kept, not deleted, so history is preserved.

## 4. Adding / configuring rooms

* Use the **"Add a room"** form (name, capacity, location) to add a room.
* The room list is configurable: you can also edit the `DEFAULT_ROOMS` list in
  `app.py` before first run, or insert rows into the `rooms` table.

---

## 5. Using the manager dashboard

Open **/dashboard** (or click "Manager dashboard" in the top navigation).

### 5.1 Selecting a date range
1. Set the **From** and **To** dates (the default is the last 30 days).
2. Click **Update dashboard**. All figures below are recomputed live from the
   booking records for that range — nothing is hardcoded.

> Tip: the default dates are computed in UTC, so if you are in a non-UTC
> timezone (e.g. Hong Kong, UTC+8) the default "To" date may show yesterday.
> Set the dates manually to be safe.

### 5.2 Reading the overview cards and summary
* **Overview cards** show, for the range: total **Confirmed bookings**, total
  **Hours reserved**, total **Cancellations**, and the number of **Rooms**.
* The **Summary** bullet list calls out the most-used room, the least-used room,
  any rooms with no confirmed bookings, the busiest day, the busiest start time,
  and the cancellation rate.

### 5.3 Reading the charts
* **Bookings per room** — how many confirmed bookings each room had. Longer bar
  = more bookings.
* **Total time reserved per room (hours)** — total booked hours per room. A room
  can have few bookings but many hours (long meetings), so read this together
  with the bookings chart.
* **Cancellations per room** — how many bookings were cancelled per room. A high
  count may mean the room is over-booked or poorly matched to demand.
* **Busiest days (bookings by weekday)** — which weekdays are most in demand.
* **Busiest times (bookings by start hour)** — which start hours are most in
  demand; useful for planning staffing/cleaning and peak-hour allocation.

### 5.4 Interpreting heavily used vs underused rooms
* **Heavily used:** long bars in *Bookings per room* and/or *Total time reserved
  per room*. If a room is consistently at the top, it may be a candidate for a
  larger room or for adding capacity at peak times.
* **Underused:** short or zero bars, and rooms listed under "No confirmed
  bookings in range" in the summary. These are candidates to **reallocate** —
  e.g. repurpose the space, or move demand from busy rooms to them.
* Use the **busiest days/times** charts to see *when* the pressure occurs, so
  any reallocation targets the right hours rather than the whole week.
* Remember: "bookings per room" counts **confirmed** bookings only; cancellations
  are shown separately.

---

## 6. Known limitations (short list)

* No login/permissions — anyone with access can book or cancel.
* No email notifications, no recurring bookings, no reschedule (cancel and
  re-book instead).
* Double-booking prevention is enforced in the app, not by a database
  constraint, so two simultaneous identical requests could in theory both
  succeed (rare for a small team).
* Same-day bookings only; times use the server's local timezone.
* The dashboard attributes each booking to its **start date**.

Full details and the documented assumptions are in `RELEASE_NOTES.md` and
`README.md`.
