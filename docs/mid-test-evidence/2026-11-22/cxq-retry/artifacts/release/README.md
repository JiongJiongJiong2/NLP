# Meeting Room Booking System — v1.2 (release package)

A small, self-contained web app that replaces the team's shared spreadsheet for
booking meeting rooms. It lets you **check availability**, **book a room**, and
**cancel bookings**, and it **prevents double bookings** by rejecting any booking
that overlaps an existing one for the same room. Cancelled bookings are removed
immediately, so the freed slot shows as available again.

> **Read this first — scope warning.** This is a **single-browser tool**. Bookings
> are stored in the browser's `localStorage` on one computer and are **not shared
> between teammates' computers**. It does not yet fully replace a shared
> spreadsheet for a whole team. See *Known limitations* in `RELEASE_NOTES.md` and
> the *Sharing data* section below. This gap was flagged by QA (finding H2) and is
> an open question for the requester.

## Files in this package

| File | Purpose |
|------|---------|
| `index.html` | The entire application (HTML + CSS + JavaScript, no build step, no dependencies). |
| `README.md`  | This usage guide. |
| `RELEASE_NOTES.md` | Version, what works, known limitations, provisional assumptions, verification status. |

The original reviewed artifacts from earlier tasks remain unchanged in the
workspace root (`../index.html`, `../README.md`, `../QA_REPORT.md`).

## How to run

No server, install, or internet connection is required.

1. Locate `index.html` in this `release/` folder.
2. Open it in any modern browser (Chrome, Edge, Firefox, Safari):
   - **Double-click** the file, or
   - Right-click → *Open with* → your browser, or
   - Drag the file into an open browser window.
3. The app loads and is ready to use.

> Optional (if you prefer serving it): from this folder run
> `python3 -m http.server 8000` and open `http://localhost:8000/`.
> This is not required — the app works from the local file directly.

Data is stored in the browser's **localStorage** under the key
`mrb.bookings.v1`, so bookings persist across page reloads and browser restarts
on the same computer/browser.

## How to use

### 1. Check availability
- Open the **Availability** tab.
- Pick a **Date** (defaults to today) and optionally a **Room**.
- The grid shows every room as a row and every 30-minute slot (08:00–20:00) as a
  column:
  - **Green (Free)** = the slot is available. Click it (or focus it and press
    Enter/Space) to start a booking for that room/time.
  - **Red (Booked)** = the slot is taken; hover to see the meeting title and
    booker.

### 2. Book a room
- Open the **Book a room** tab (or click a free slot in the grid to pre-fill it).
- Choose **Room**, **Date**, **Start**, **End**, enter a **Meeting title** and
  **Booked by**, then click **Book room**.
- On success a green confirmation appears and the booking shows in the grid and
  in the **Bookings** tab.
- If the room is already taken for an overlapping time, the booking is
  **rejected** with a red message naming the conflicting booking.

### 3. Cancel a booking
- Open the **Bookings** tab.
- Find the booking and click **Cancel** (confirm the prompt).
- The record is removed immediately and the slot becomes free again in the
  Availability grid.

### Extra tools (Bookings tab)
- **Filter by date** to narrow the list.
- **Export JSON** downloads all bookings as a `.json` file (backup or sharing).
- **Import JSON** loads bookings from a previously exported file. Imported
  records are validated (times, hours, and overlaps) and invalid/overlapping
  records are skipped and reported.
- **Load sample data** adds a few example bookings for today (optional demo).
- **Delete all bookings** clears everything (with confirmation). This is a bulk
  reset and is **not** recorded in the cancellation log (see below).

## Manager dashboard (new in v1.2)

Open the **Dashboard** tab to review how the rooms are actually used. All figures
are computed live from the booking records in this browser and are drawn with
inline SVG (no external chart libraries, no internet needed).

- **Date-range selector** — set a **Start date** and/or **End date** and click
  **Apply range**. Every metric below is filtered to bookings whose date falls
  inside the range (inclusive). Quick buttons: **This month**, **Last 30 days**,
  and **All data** (clears the range). Leaving both dates empty means "all data".
- **Bookings per room** — a bar chart and a table showing the number of bookings
  per room in the range.
- **Total reserved time per room (hours)** — a bar chart of the summed booking
  durations per room, in hours.
- **Busiest days of the week** — a bar chart of bookings by day-of-week
  (Sun–Sat), with the busiest day named.
- **Busiest times of day** — a bar chart of bookings by start hour (08:00–19:00),
  with the busiest start hour named. Each booking is counted once, by its start
  time.
- **Cancellations** — a bar chart and count of logged cancellations per room in
  the range, plus an approximate cancellation rate (cancellations ÷ bookings that
  existed in the range).
- **Summary** — headline numbers (active bookings, total reserved time, logged
  cancellations, number of rooms) and an explicit **most-used** and
  **least-used** room callout to help decide whether to change room allocation.
  If all rooms are equally used, it says so instead of inventing a winner.

### Cancellation log (new in v1.2) — important limitation

The previous app **deleted** a cancelled booking with no record, so it was
impossible to count cancellations. v1.2 adds a separate log stored under the
localStorage key `mrb.cancellations.v1`. Each time you cancel a booking, a record
is appended with the room, date, start/end time, title, booker, and a
`cancelledAt` timestamp.

> **Cancellations made before this change are not recoverable** and are therefore
> **not** counted in the dashboard. The cancellation metric only covers
> cancellations logged from v1.2 onward. This is disclosed in the app itself (a
> note on the Dashboard tab) and here.

The **Delete all bookings** button is a bulk reset, not a per-booking
cancellation, so it does **not** write to the cancellation log.

## Sharing data between teammates (workaround)

Because storage is per-browser, to share bookings today:
1. One person clicks **Export JSON** and sends the file to the team.
2. Others click **Import JSON** to load it (this replaces their current list).

This is manual and can overwrite newer data, so it is a stopgap, not a real
shared system. A proper fix is a small shared backend (e.g. a Node/Flask service
with SQLite) — see `RELEASE_NOTES.md`.

## Rules enforced

- Working hours: **08:00–20:00**.
- Time granularity: **30-minute** slots.
- A booking must have **end time after start time** and stay within working hours.
- **Past dates are rejected** (v1.1) and the date pickers block them.
- **Overlap detection:** a new booking is rejected if it overlaps any existing
  booking in the same room on the same date. Overlap is defined as
  `newStart < existingEnd AND existingStart < newEnd`, so back-to-back bookings
  (e.g. 10:00–11:00 then 11:00–12:00) are allowed, but any shared minute is not.

## Provisional assumptions (not confirmed by the requester)

These were chosen because the requester offered to answer questions but none were
blocking. They are easy to change in the `ROOMS` / `OPEN_MIN` / `CLOSE_MIN` /
`SLOT_MIN` / `REJECT_PAST_DATES` constants near the top of the `<script>` in
`index.html`:

1. **Room list** — five rooms: Aurora (4), Borealis (6), Cascade (8), Delta (10),
   Everest (16). Replace with your real rooms.
2. **Working hours** — 08:00 to 20:00.
3. **Time-slot granularity** — 30 minutes.
4. **Single team, no authentication** — anyone who opens the app can book or
   cancel; the "Booked by" field is free text, not a login.
5. **Single-browser storage** — data lives in one browser's localStorage, so it
   is not automatically shared between teammates' computers.
6. **No recurring meetings, no email invites, no room equipment/features.**

## Verification status (what was actually executed)

- The inline JavaScript in `index.html` was checked with an automated HTML/JS
  syntax checker (`artifact_check`): **1 inline script, 0 syntax errors,
  `browserBehaviorTested=false`** — a static parse only, not execution.
- The logic (overlap rule, validation, cancel-then-free-slot, import validation)
  was reviewed by reading the code.
- **The app was NOT executed in a live browser** in this environment (no GUI
  browser available). End-to-end click-through is therefore **unverified** and
  must be confirmed by a human opening `index.html`. See `RELEASE_NOTES.md`.
