'use strict';

/**
 * One-off migration helper: import existing spreadsheet bookings from CSV.
 *
 * Usage:
 *   node scripts/import-csv.js path/to/bookings.csv
 *
 * Expected header (case-insensitive, order-independent):
 *   room,title,start,end,user
 * where start/end are ISO-8601 local timestamps, e.g. 2026-11-17T09:00:00.
 *
 * Rows that conflict with an already-imported booking are skipped and
 * reported, so the migration never creates a double booking.
 */

const fs = require('fs');
const { openDb, seed } = require('../src/db');
const { BookingService } = require('../src/booking-service');

function parseCsv(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const header = lines.shift().split(',').map((h) => h.trim().toLowerCase());
  return lines.map((line) => {
    const cells = line.split(',');
    const row = {};
    header.forEach((h, i) => (row[h] = (cells[i] || '').trim()));
    return row;
  });
}

function main() {
  const file = process.argv[2];
  if (!file) {
    console.error('Usage: node scripts/import-csv.js <bookings.csv>');
    process.exit(1);
  }
  const db = openDb();
  seed(db);
  const service = new BookingService(db);
  const rooms = service.listRooms();
  const roomByName = new Map(rooms.map((r) => [r.name.toLowerCase(), r.id]));
  const admin = db.prepare("SELECT id FROM users WHERE username = 'admin'").get();

  const rows = parseCsv(fs.readFileSync(file, 'utf8'));
  let imported = 0;
  const skipped = [];
  for (const row of rows) {
    const roomId = roomByName.get((row.room || '').toLowerCase());
    if (!roomId) {
      skipped.push({ row, reason: `unknown room "${row.room}"` });
      continue;
    }
    try {
      service.createBooking({
        roomId,
        userId: admin.id,
        title: row.title || 'Imported booking',
        startTs: row.start,
        endTs: row.end,
      });
      imported += 1;
    } catch (e) {
      skipped.push({ row, reason: e.message });
    }
  }
  console.log(`Imported ${imported} booking(s).`);
  if (skipped.length) {
    console.log(`Skipped ${skipped.length} row(s):`);
    for (const s of skipped) console.log(`  - ${JSON.stringify(s.row)} -> ${s.reason}`);
  }
}

main();
