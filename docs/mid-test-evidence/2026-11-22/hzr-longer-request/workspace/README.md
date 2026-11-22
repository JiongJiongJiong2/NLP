# Meeting Room Booking System

A small web application that replaces the shared spreadsheet for meeting room
bookings. It lets a team:

1. **Check availability** — see free/busy for every room and time slot on a chosen day.
2. **Book a room** — create a booking; the server rejects any request that would
   double-book a room (HTTP 409).
3. **Cancel a booking** — cancellation immediately frees the slot and updates records.

It uses a relational database (SQLite) with transactions so that concurrent
requests cannot create overlapping bookings, and it exposes a REST API plus a
simple browser frontend.

> **Important:** the requester did not confirm the room list, slot granularity,
> authentication method, or deployment environment before this build. The system
> therefore ships with documented defaults. See [`ASSUMPTIONS.md`](ASSUMPTIONS.md).

## Quick start

```bash
npm install
npm start
# open http://localhost:3000
```

The browser will prompt for HTTP Basic credentials. Default accounts:

| Username | Password   | Role  |
|----------|------------|-------|
| admin    | admin123   | admin |
| alice    | alice123   | user  |
| bob      | bob123     | user  |

The database file is created automatically at `data/booking.db` and seeded with
5 rooms (Aurora, Borealis, Cascade, Delta, Everest) and the users above.

## How to use it

1. Open the app and sign in with your credentials.
2. Pick a **date** at the top. The grid shows one row per room and one column per
   30-minute slot. Green = free, red = busy.
3. Click any green cell — the room, start and end times are filled into the
   **Book a room** form. Type a title and click **Book**.
4. If the slot is taken, you get a clear "already booked" message and no booking
   is created.
5. To cancel, find the booking under **Bookings for selected date** and click
   **Cancel**. The grid refreshes and the slot turns green again.

## Configuration

Environment variables (all optional):

| Variable       | Default            | Meaning                          |
|----------------|--------------------|----------------------------------|
| `PORT`         | `3000`             | HTTP port                        |
| `DB_PATH`      | `data/booking.db`  | SQLite database file             |
| `DAY_START`    | `09:00`            | First bookable time              |
| `DAY_END`      | `18:00`            | Last bookable time               |
| `SLOT_MINUTES` | `30`               | Slot granularity                 |

## Tests

```bash
npm test
```

Runs unit tests for the conflict/overlap rules, slot generation, and validation.

## Migrating the spreadsheet

Export your spreadsheet to CSV with a header row
`room,title,start,end,user` (start/end as `2026-11-17T09:00:00`) and run:

```bash
npm run import-csv -- bookings.csv
```

Rows that would double-book an already-imported booking are skipped and
reported, so the migration is safe.

## Project layout

```
schema.sql               Database schema
src/booking-core.js      Pure conflict/overlap/slot logic (unit-tested)
src/booking-service.js   Transactional booking operations
src/db.js                DB connection, schema load, seed data
src/server.js            Express REST API + static frontend
public/                  Frontend (index.html, app.js)
scripts/import-csv.js    Spreadsheet migration helper
test/booking.test.js     Unit tests
API.md                   REST API reference
ASSUMPTIONS.md           Documented defaults awaiting requester confirmation
```

## Production notes

- SQLite is fine for a small team. For higher concurrency, the same schema and
  overlap query work on PostgreSQL; swap the driver and use `SELECT ... FOR UPDATE`
  or a serializable transaction.
- Replace Basic auth with the organisation's SSO before production (see
  `ASSUMPTIONS.md`).
