# Data Model

Storage is two JSON files under `data/`. The server loads them into memory at
startup and rewrites them atomically on every change.

## Room

File: `data/rooms.json` — an array of room objects.

| Field | Type | Notes |
|---|---|---|
| `id` | string | Stable unique identifier, e.g. `room-aurora`. Used by bookings. |
| `name` | string | Display name, e.g. `Aurora`. |
| `capacity` | number | Maximum number of people. |
| `location` | string | Free-text location, e.g. `Level 3 - East wing`. |
| `equipment` | string[] | List of equipment tags, e.g. `["TV","Whiteboard"]`. |

Seed rooms (5): Aurora (4), Borealis (8), Cascade (12), Delta (2), Everest (20).

## Booking

File: `data/bookings.json` — an array of booking objects.

| Field | Type | Notes |
|---|---|---|
| `id` | string | Unique id, e.g. `bk-<base36 time>-<random>`. |
| `roomId` | string | References `Room.id`. |
| `date` | string | `YYYY-MM-DD`, local wall-clock. |
| `start` | string | `HH:MM` 24-hour, local wall-clock. |
| `end` | string | `HH:MM` 24-hour, must be after `start`. |
| `title` | string | Purpose of the meeting (required). |
| `bookedBy` | string | Free-text name of the requester (defaults to `unknown`). |
| `status` | string | `active` or `cancelled`. |
| `createdAt` | string | ISO-8601 timestamp of creation. |
| `cancelledAt` | string \| null | ISO-8601 timestamp when cancelled, else `null`. |

### Conflict rule

A new booking conflicts with an existing booking when **all** hold:

- same `roomId`,
- same `date`,
- the existing booking's `status` is `active`,
- the time intervals overlap.

Intervals are half-open `[start, end)`, so a booking ending at 10:00 does **not**
conflict with one starting at 10:00. Overlap test:

```
overlap = (newStart < existingEnd) AND (existingStart < newEnd)
```

Cancelled bookings are ignored by the conflict check, which is why cancelling
frees the slot immediately.

### Invariants

1. No two `active` bookings for the same room/date may overlap.
2. `start < end` for every booking.
3. `roomId` must reference an existing room.
4. Cancelling sets `status = "cancelled"` and `cancelledAt`; it never deletes
   the record, so history is preserved.

### Example record

```json
{
  "id": "bk-m3x1a2-7f9k2q",
  "roomId": "room-aurora",
  "date": "2026-11-23",
  "start": "09:00",
  "end": "10:00",
  "title": "Sprint planning",
  "bookedBy": "Alex",
  "status": "active",
  "createdAt": "2026-11-22T08:15:00.000Z",
  "cancelledAt": null
}
```
