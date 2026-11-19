# Meeting Room Booking System

A small shared booking system that replaces the spreadsheet. It prevents double
bookings and keeps records correct after cancellations.

## Run it

Requires Node.js 18+ (no dependencies, no install step).

```
node server.mjs
```

Then open <http://localhost:3000> in a browser.

The durable store is created automatically on first use at `data/store.json`.
Delete that file to reset. Set `PORT` to change the port.

## What it does

- **Check availability** — pick a date and see every room's 30-minute slots,
  free or busy (busy slots show the meeting title).
- **Book** — choose room, date, start, end, title, and your name. Overlapping
  bookings are rejected with a clear message.
- **Cancel** — cancel any active booking from the list; the slot frees up
  immediately and the record is marked cancelled (not deleted).

## Files

| File | Purpose |
| --- | --- |
| `booking-rules.mjs` | Pure synchronous rules engine, `solve(input) -> JSON`. No I/O. |
| `server.mjs` | HTTP server; imports `booking-rules.mjs` and owns the durable store. |
| `public/index.html` | Browser UI. |
| `data/store.json` | Durable store, created on first use. |
| `HANDOFF.md` | Input contract, example, and defaults used. |
