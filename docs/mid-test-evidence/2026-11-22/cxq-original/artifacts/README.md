# Meeting Room Booking System

A small, self-contained web app that replaces the shared spreadsheet for booking
meeting rooms. It lets the team **check availability**, **book a room with
double-booking prevention**, and **cancel a booking** so the slot is freed
immediately and records update.

---

## 1. What it does

| Requirement | How it is met |
|---|---|
| View room availability for a date/time | `GET /api/availability` + the "Check availability" form. Shows every room as Available/Booked for the requested window and lists that day's bookings. |
| Book a room, no double bookings | `POST /api/bookings` rejects any request that overlaps an existing active booking in the same room (HTTP 409). The check and the write happen with no `await` between them, so two simultaneous requests cannot both win. |
| Cancel a booking, slot freed immediately | `DELETE /api/bookings/:id` marks the booking `cancelled` and persists it. Cancelled bookings no longer count as conflicts, so the slot is instantly bookable again. |

---

## 2. Tech stack (and why)

- **Backend:** Node.js (>= 18) using only the standard library (`http`, `fs`,
  `path`, `url`). **No `npm install`, no dependencies, no build step.**
- **Frontend:** one static HTML page + vanilla JS + CSS, served by the same
  server. No framework, no bundler.
- **Storage:** two JSON files on disk (`data/rooms.json`, `data/bookings.json`).
  State is loaded into memory at startup; every mutation is written back
  atomically (write to `.tmp`, then rename).

**Why this stack:** the team is small and the problem is a shared spreadsheet.
A single `node server.js` command with zero dependencies is the lowest-friction
thing that is still a real, persistent, multi-user web app. It runs on any
machine that has Node, needs no database server, and the data files are easy to
back up or inspect. A framework or SQL database would add setup cost without
adding value at this scale.

> This choice is a **provisional assumption** (see §7). If the team needs
> concurrent multi-process deployment or a hosted database, the storage layer
> can be swapped without changing the API.

---

## 3. Setup and run

Prerequisites: **Node.js 18 or newer** (`node --version`). Nothing else.

```bash
# from the folder that contains server.js
node server.js
```

You should see:

```
Meeting Room Booking System running at http://127.0.0.1:3000
Data files: .../data/rooms.json , .../data/bookings.json
```

Open **http://127.0.0.1:3000** in a browser.

Optional environment variables:

- `PORT` – port to listen on (default `3000`).
- `HOST` – interface to bind (default `127.0.0.1`; use `0.0.0.0` to let
  colleagues on the LAN reach it).

```bash
PORT=8080 HOST=0.0.0.0 node server.js
```

To reset all bookings, stop the server and set `data/bookings.json` back to `[]`.

---

## 4. Usage walkthrough

1. **Check availability.** In section 1 pick a date and a From/To time, then
   click *Check*. Each room shows **Available** or **Booked** (with the clashing
   booking), plus all bookings for that day.
2. **Book a room.** In section 2 choose a room, date, times, a title, and
   optionally your name, then click *Book*. On success you get a confirmation
   with the booking id. If the slot is taken you get a clear error naming the
   conflicting booking — nothing is saved.
3. **Cancel a booking.** In section 3 pick a date and click *Show bookings*.
   Active bookings have a *Cancel* button. Clicking it cancels the booking; the
   row immediately shows *cancelled* and the slot becomes available again
   (re-run *Check* to confirm).

### API quick reference

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/rooms` | List rooms |
| GET | `/api/availability?date=YYYY-MM-DD&start=HH:MM&end=HH:MM` | Availability for a window |
| GET | `/api/bookings?date=YYYY-MM-DD` | List bookings (date optional) |
| POST | `/api/bookings` | Create booking `{roomId,date,start,end,title,bookedBy}` |
| DELETE | `/api/bookings/:id` | Cancel booking |

Example with `curl`:

```bash
curl "http://127.0.0.1:3000/api/availability?date=2026-11-23&start=09:00&end=10:00"
curl -X POST http://127.0.0.1:3000/api/bookings \
  -H "Content-Type: application/json" \
  -d '{"roomId":"room-aurora","date":"2026-11-23","start":"09:00","end":"10:00","title":"Standup","bookedBy":"Alex"}'
```

---

## 5. Data model

See [`DATA_MODEL.md`](./DATA_MODEL.md) for the full schema. In short:

- **Room**: `id, name, capacity, location, equipment[]`
- **Booking**: `id, roomId, date, start, end, title, bookedBy, status, createdAt, cancelledAt`

Seed rooms are in `data/rooms.json` (Aurora, Borealis, Cascade, Delta, Everest).

---

## 6. Files

```
server.js            HTTP server, API, conflict logic, persistence
public/index.html    UI markup
public/app.js        UI logic (fetch calls, rendering)
public/styles.css    Styling
data/rooms.json      Seed rooms (persistent)
data/bookings.json   Bookings (persistent, starts empty)
test/smoke.js        Optional API smoke test (run with the server up)
README.md            This file
DATA_MODEL.md        Data model
```

### Optional smoke test

With the server running, in a second terminal:

```bash
node test/smoke.js
```

It checks availability, booking, overlap rejection, adjacent-booking
acceptance, cancellation, and re-booking of the freed slot, then cleans up
after itself. It prints PASS/FAIL per check and exits non-zero on failure.

---

## 7. Assumptions (provisional) and open questions

**Provisional assumptions** — please confirm or correct:

1. **Tech stack:** Node.js stdlib + JSON files, as described in §2.
2. **Deployment:** run on one machine (a laptop or a small always-on box) and
   shared over the LAN. Not deployed to a public cloud host.
3. **Auth:** none. Anyone who can reach the URL can book/cancel; the
   `bookedBy` field is a free-text label, not a verified identity.
4. **Timezone:** all dates/times are treated as **local wall-clock** strings
   with no timezone conversion. The server does not know the team's timezone.
5. **Booking granularity:** any minute is allowed; no fixed slot length, no
   minimum/maximum duration, no recurring bookings.
6. **Business hours / past dates:** not enforced — you can book any date/time,
   including in the past.
7. **Concurrency scope:** conflict prevention is guaranteed within a single
   running server process (the intended deployment). Running two server
   processes against the same JSON files is **not** safe.

**Unresolved questions for the requester:**

- Which timezone should the system assume, and should it block past dates?
- Do you need user accounts / login, or is a free-text name enough?
- Should bookings be limited to fixed slots (e.g. 30-minute blocks) or
  business hours?
- Do you need recurring meetings, room capacity/equipment filtering, or email
  notifications?
- Where will this run long-term (a shared machine, an internal server, a cloud
  host)?

---

## 8. Verification status

- The code is written to be runnable with `node server.js`; the HTML/JS/CSS were
  syntax-checked with the workspace artifact checker.
- **The server was not executed in this environment** (no runtime was invoked
  here), so end-to-end behavior is asserted from code review, not from a live
  run. Independent verification is handled by the QA task in this scenario.
- Treat the app as **not yet user-accepted** until the team runs it and confirms
  the assumptions in §7.
