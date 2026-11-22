'use strict';

/**
 * HTTP adapter for the manager dashboard.
 *
 * This module is deliberately separate from `src/server.js` so that the
 * existing entry point is NOT modified. Release integrates it with a single
 * line (see DASHBOARD.md):
 *
 *   const { createDashboardRouter } = require('./dashboard');
 *   app.use('/api/dashboard', basicAuth, createDashboardRouter({ db }));
 *
 * Routes (JSON unless noted):
 *   GET /api/dashboard/summary?from=YYYY-MM-DD&to=YYYY-MM-DD
 *   GET /api/dashboard/export.csv?from=YYYY-MM-DD&to=YYYY-MM-DD
 *
 * `from`/`to` are inclusive; when omitted the range defaults to the last 30
 * days ending today. All aggregation is delegated to the pure, unit-tested
 * `src/dashboard-core.js`, so the HTTP layer only reads rows and serialises.
 */

const express = require('express');
const { aggregateBookings, formatCsv, parseRange } = require('./dashboard-core');

const MS_PER_DAY = 86400000;

function createDashboardRouter(options) {
  const opts = options || {};
  const db = opts.db;
  if (!db) throw new Error('createDashboardRouter requires a { db } option');

  const router = express.Router();

  function loadSummary(query) {
    const range = parseRange(query.from, query.to);
    const rooms = db
      .prepare('SELECT id, name, capacity, location FROM rooms WHERE active = 1 ORDER BY name')
      .all();
    // Pre-filter with a half-open window; dashboard-core clips exactly.
    const toExclusive = new Date(range.toUtc + MS_PER_DAY).toISOString().slice(0, 10);
    const bookings = db
      .prepare(
        `SELECT id, room_id, user_id, title, start_ts, end_ts, status
           FROM bookings
          WHERE start_ts < ? AND end_ts > ?
          ORDER BY start_ts`
      )
      .all(`${toExclusive}T00:00:00`, `${range.from}T00:00:00`);
    return aggregateBookings(bookings, {
      range,
      rooms,
      dayStart: opts.dayStart,
      dayEnd: opts.dayEnd,
    });
  }

  router.get('/summary', (req, res) => {
    res.json(loadSummary(req.query || {}));
  });

  router.get('/export.csv', (req, res) => {
    const summary = loadSummary(req.query || {});
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set(
      'Content-Disposition',
      `attachment; filename="room-usage-${summary.range.from}_${summary.range.to}.csv"`
    );
    res.send(formatCsv(summary));
  });

  return router;
}

module.exports = { createDashboardRouter };
