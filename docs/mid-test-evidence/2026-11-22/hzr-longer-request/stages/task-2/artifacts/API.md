# REST API Reference

Base URL: `http://<host>:<port>`

All `/api/*` endpoints except `/api/health` require HTTP Basic authentication.

## Authentication

Send an `Authorization: Basic <base64(username:password)>` header. On failure the
server responds `401` with a `WWW-Authenticate: Basic` header.

## Endpoints

### `GET /api/health`
Public liveness check.
```json
{ "status": "ok", "time": "2026-11-17T10:00:00.000Z" }
```

### `GET /api/me`
Returns the authenticated user.
```json
{ "id": 2, "username": "alice", "displayName": "Alice", "role": "user" }
```

### `GET /api/rooms`
Lists active rooms.
```json
[ { "id": 1, "name": "Aurora", "capacity": 4, "location": "Level 1", "active": 1 } ]
```

### `GET /api/availability?date=YYYY-MM-DD[&roomId=N]`
Free/busy per room per slot for a day. `date` defaults to today.
```json
{
  "date": "2026-11-17",
  "rooms": [
    {
      "roomId": 1, "roomName": "Aurora", "capacity": 4, "location": "Level 1",
      "slots": [
        { "start": "09:00", "end": "09:30", "free": false, "bookingId": 7, "title": "Standup" },
        { "start": "09:30", "end": "10:00", "free": true, "bookingId": null, "title": null }
      ]
    }
  ]
}
```

### `GET /api/bookings?date=YYYY-MM-DD[&roomId=N]`
Lists bookings (active and cancelled) overlapping the day, joined with room and
user names.

### `POST /api/bookings`
Create a booking. Body:
```json
{ "roomId": 1, "title": "Sprint planning", "startTs": "2026-11-17T09:00:00", "endTs": "2026-11-17T10:00:00" }
```
- `201` — created, returns the booking row.
- `400` — validation error (missing fields, end not after start).
- `404` — room not found.
- `409` — **conflict**: the room is already booked for part of that interval.
  The response includes the conflicting booking:
  ```json
  { "error": "Booking conflicts with an existing booking for this room",
    "conflict": { "id": 7, "room_id": 1, "start_ts": "2026-11-17T09:00:00", "end_ts": "2026-11-17T09:30:00", "title": "Standup" } }
  ```

### `POST /api/bookings/:id/cancel`  (alias: `DELETE /api/bookings/:id`)
Cancels a booking and immediately frees the slot. Idempotent: cancelling an
already-cancelled booking returns it unchanged.
- `200` — returns the updated booking (`status: "cancelled"`).
- `404` — booking not found.

## Consistency guarantees

- Every write runs in a `BEGIN IMMEDIATE` transaction, so the overlap check and
  the insert/update are atomic. Two concurrent requests for the same slot cannot
  both succeed — one gets `201`, the other `409`.
- Overlap rule: two bookings conflict when they share the same room, both are
  `active`, and `existing.start_ts < new.end_ts AND existing.end_ts > new.start_ts`
  (half-open intervals, so back-to-back bookings are allowed).
- Cancellation sets `status='cancelled'`; cancelled rows are excluded from the
  conflict check and from availability, so the slot is free immediately.

## Example

```bash
curl -u alice:alice123 -X POST http://localhost:3000/api/bookings \
  -H 'Content-Type: application/json' \
  -d '{"roomId":1,"title":"Standup","startTs":"2026-11-17T09:00:00","endTs":"2026-11-17T09:30:00"}'
```
