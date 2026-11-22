# Manager Dashboard

An interactive usage dashboard for the person who manages the meeting rooms.
For a selected date range it shows how often each room is booked, the total
time reserved, the busiest days and times, and how often bookings are
cancelled, with charts and summaries that make heavily used and underused
rooms obvious.

> **Status note:** Task 1 was **not formally submitted** (its QA run timed out).
> The existing `public/app.js`, `public/index.html` and `src/server.js` are
> treated as pre-existing artifacts, not as a successful Task 1 submission.
> This dashboard is delivered as **separate modules/artifacts** and does **not**
> modify any of those three files. Entry-file integration is left to release.

## Artifacts

| File | Purpose |
|------|---------|
| `src/dashboard-core.js` | Pure, dependency-free aggregation logic (no I/O). Unit-tested. |
| `src/dashboard.js` | Express router factory exposing the read-only JSON/CSV endpoints. |
| `public/dashboard.html` | Standalone dashboard page (charts + tables). |
| `public/dashboard.js` | Frontend that calls the dashboard endpoints and renders the charts. |
| `test/dashboard.test.js` | Unit tests for the aggregation logic. |
| `scripts/seed-demo-bookings.js` | Optional demo-data generator so the dashboard can be exercised before real records exist. |

## Definitions (agreed assumptions)

- **Date range is inclusive** of both endpoints. Default range = **last 30 days**
  ending today (`today - 29 days .. today`). Reversed inputs are swapped.
- A booking belongs to the range when its `[start_ts, end_ts)` interval
  **overlaps** the range. Overlap is **clipped** to the range before durations
  are summed, so a booking straddling a boundary is not over-counted.
- **Reserved time** counts **active** bookings only. Cancelled bookings free the
  slot, so they contribute to cancellation frequency but not to reserved time.
- A booking is attributed to the **day and hour of its start timestamp**.
- **Utilisation %** = reserved minutes / (bookable minutes per day × days in
  range), where bookable minutes per day = `DAY_END - DAY_START` (default
  09:00–18:00, i.e. 540 min). This is the basis for the heavy/moderate/underused
  classification (≥60% heavy, ≥25% moderate, else underused).

## Endpoints

Both endpoints require the same HTTP Basic authentication as the rest of
`/api/*` and are read-only.

### `GET /api/dashboard/summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

Returns the full aggregation object:

```json
{
  "range": { "from": "2026-10-19", "to": "2026-11-17", "days": 30, "inclusive": true },
  "totals": { "bookings": 42, "active": 37, "cancelled": 5, "cancelledRate": 11.9,
              "reservedMinutes": 3120, "reservedHours": 52, "cancelledMinutes": 300,
              "avgDurationMinutes": 84.3, "rooms": 5, "availableMinutesPerRoom": 16200 },
  "rooms": [ { "roomId": 1, "roomName": "Aurora", "capacity": 4, "location": "Level 1",
               "bookings": 12, "active": 11, "cancelled": 1, "reservedMinutes": 900,
               "reservedHours": 15, "utilizationPct": 5.6, "sharePct": 28.8,
               "cancelledRate": 8.3, "avgDurationMinutes": 81.8 } ],
  "byDate": [ { "date": "2026-10-19", "weekday": 1, "bookings": 2, "reservedMinutes": 120 } ],
  "byWeekday": [ { "weekday": 1, "label": "Monday", "bookings": 9, "reservedMinutes": 600 } ],
  "byHour": [ { "hour": 9, "label": "09:00", "bookings": 7, "reservedMinutes": 420 } ],
  "busiestDays": [ ... up to 5 ... ],
  "busiestTimes": [ ... up to 5 ... ],
  "busiestWeekdays": [ ... up to 3 ... ],
  "heavilyUsedRooms": [ ... rooms sorted by reserved time desc ... ],
  "underusedRooms": [ ... rooms sorted by reserved time asc ... ]
}
```

### `GET /api/dashboard/export.csv?from=YYYY-MM-DD&to=YYYY-MM-DD`

Returns the per-room summary as CSV (`text/csv`, attachment) for spreadsheets.

## Integration (release only)

`src/server.js` is intentionally untouched. Release adds one line after the
existing `basicAuth` middleware is registered:

```js
const { createDashboardRouter } = require('./dashboard');
app.use('/api/dashboard', createDashboardRouter({ db }));
```

The dashboard page is served by the existing `express.static('public')` mount at
`/dashboard.html`; no change to `public/index.html` is required. Optionally add a
link to it from the booking page.

## Running the tests

```bash
node test/dashboard.test.js
```

## Demo data (optional)

If the database has no bookings yet, generate representative records:

```bash
node scripts/seed-demo-bookings.js
```

This uses the existing `BookingService`, so it never creates a double booking.
