# How to use the Meeting Room Booking System

## Start it (once, on the shared machine)
1. Install Node.js 18 or newer. No other install is needed.
2. In the project folder run:
   ```
   node server.mjs
   ```
3. Open <http://localhost:3000> in a browser. Share that URL with the team.
   The data file `data/store.json` is created automatically on first use.
   (Set `PORT=8080` before the command to use a different port.)

## Check availability
- Pick a **Date** and optionally a **Room**, then click **Check availability**.
- Each room shows its 30-minute slots: green = free, red = busy (the meeting
  title is shown on busy slots).

## Book a room
- In **Book a room**, choose Room, Start, End, a Title, and your name, then
  click **Book**.
- If the slot is free you get a confirmation with a booking id. If it overlaps
  an existing booking you get a clear "already booked" message and nothing is
  saved — no more double bookings.

## Cancel a booking
- In **Bookings for selected date**, find the row and click **Cancel**.
- The slot frees up immediately and the record is marked cancelled (kept for
  audit, not deleted). Cancelling twice reports "already cancelled".

## Notes
- Times are wall-clock in a single timezone (UTC by default); slots are
  30 minutes, 08:00-18:00.
- To reset all data, stop the server and delete `data/store.json`.
- To change rooms, timezone, slot length, or hours, edit `DEFAULT_CONFIG` in
  `booking-rules.mjs` (or `CONFIG` in `server.mjs`) and restart.
