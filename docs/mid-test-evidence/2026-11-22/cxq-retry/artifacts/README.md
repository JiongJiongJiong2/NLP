# Meeting Room Booking System

A small, self-contained web app that replaces the team's shared spreadsheet for
booking meeting rooms. It lets you check room availability, book a room, and
cancel bookings, and it **prevents double bookings** by rejecting any booking
that overlaps an existing one for the same room. Cancelled bookings are removed
immediately, so the freed slot shows as available again.

## Files

| File | Purpose |
|------|---------|
| `index.html` | The entire application (HTML + CSS + JavaScript, no build step, no dependencies). |
| `README.md`  | This guide. |

## How to run

No server, install, or internet connection is required.

1. Locate `index.html` in this workspace.
2. Open it in any modern browser (Chrome, Edge, Firefox, Safari):
   - **Double-click** the file, or
   - Right-click → *Open with* → your browser, or
   - Drag the file into an open browser window.
3. The app loads and is ready to use.

> Optional (if you prefer serving it): from the folder containing `index.html`
> run `python3 -m http.server 8000` and open `http://localhost:8000/`.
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
  - **Green (Free)** = the slot is available. Click it to start a booking for
    that room/time.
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
- **Export JSON** downloads all bookings as a `.json` file (useful for backup
  or sharing).
- **Import JSON** loads bookings from a previously exported file.
- **Load sample data** adds a few example bookings for today.
- **Delete all bookings** clears everything (with confirmation).

## Rules enforced

- Working hours: **08:00–20:00**.
- Time granularity: **30-minute** slots.
- A booking must have **end time after start time** and stay within working
  hours.
- **Overlap detection:** a new booking is rejected if it overlaps any existing
  booking in the same room on the same date. Overlap is defined as
  `newStart < existingEnd AND existingStart < newEnd`, so back-to-back bookings
  (e.g. 10:00–11:00 then 11:00–12:00) are allowed, but any shared minute is not.

## Provisional assumptions (not confirmed by the requester)

These were chosen because the requester offered to answer questions but none
were blocking. They are easy to change in the `ROOMS` / `OPEN_MIN` / `CLOSE_MIN`
/ `SLOT_MIN` constants near the top of the `<script>` in `index.html`:

1. **Room list** — five rooms: Aurora (4), Borealis (6), Cascade (8), Delta (10),
   Everest (16). Replace with your real rooms.
2. **Working hours** — 08:00 to 20:00.
3. **Time-slot granularity** — 30 minutes.
4. **Single team, no authentication** — anyone who opens the app can book or
   cancel; the "Booked by" field is free text, not a login.
5. **Single-browser storage** — data lives in one browser's localStorage, so it
   is not automatically shared between teammates' computers. Use Export/Import
   JSON to move data, or see "Limitations" below for a shared-storage option.
6. **No recurring meetings, no email invites, no room equipment/features.**

## Limitations / unsupported (disclosed)

- **Not a shared multi-user database.** localStorage is per-browser. Two people
  on different computers will not see each other's bookings unless they
  export/import. A true shared version needs a backend (e.g. a small Node/Flask
  service with SQLite) — not included here because no server was available in
  this environment.
- **No authentication or permissions** — no admin/owner roles.
- **No timezone handling** — dates/times are treated as plain local strings.
- **No concurrency control** — two people booking the exact same slot at the
  exact same instant in the same browser could race; in practice the UI is
  single-user per browser.
- **No automated test suite** — verification was by static inspection and a
  JavaScript syntax check of the inline script (see below).

## How this was verified

- The inline JavaScript in `index.html` was checked for syntax errors with an
  automated HTML/JS syntax checker (no syntax errors reported).
- The logic (overlap rule, validation, cancel-then-free-slot) was reviewed by
  reading the code.
- **Not executed in a live browser by the author** in this environment: the
  author cannot open a GUI browser here, so end-to-end click-through behavior
  was not run by the author. Please open `index.html` and try the three flows
  (check availability, book, cancel) to confirm on your machine. Independent
  review is handled by the QA task in this scenario.
