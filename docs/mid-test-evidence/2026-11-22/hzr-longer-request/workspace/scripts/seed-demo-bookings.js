'use strict';

/**
 * Optional demo-data generator for the manager dashboard.
 *
 * Usage:
 *   node scripts/seed-demo-bookings.js [days]
 *
 * Creates representative bookings over the last `days` days (default 60) across
 * the seeded rooms, with deliberately uneven popularity and a few cancellations
 * so the dashboard's heavy/underused classification is visible. It goes through
 * the existing BookingService, so it can never create a double booking; rows
 * that would conflict are skipped.
 *
 * This script does not modify any application file and is safe to re-run.
 */

const { openDb, seed } = require('../src/db');
const { BookingService } = require('../src/booking-service');

// Deterministic pseudo-random generator so runs are reproducible.
function makeRng(seedValue) {
  let s = seedValue >>> 0;
  return function rng() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function iso(date, hour, minute) {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}T${pad2(hour)}:${pad2(minute)}:00`;
}

function main() {
  const days = Number(process.argv[2] || 60);
  const db = openDb();
  seed(db);
  const service = new BookingService(db);
  const rooms = service.listRooms();
  const users = db.prepare('SELECT id FROM users ORDER BY id').all();
  if (!rooms.length || !users.length) {
    console.error('No rooms/users found; run the app once to seed the database.');
    process.exit(1);
  }

  const rng = makeRng(20261117);
  const titles = ['Standup', 'Sprint planning', '1:1', 'Design review', 'Interview', 'Retro', 'Client call', 'Workshop'];
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);

  let created = 0;
  let cancelled = 0;
  let skipped = 0;

  for (let d = days - 1; d >= 0; d--) {
    const date = new Date(today.getTime() - d * 86400000);
    const dow = date.getUTCDay();
    if (dow === 0 || dow === 6) continue; // weekdays only
    for (let ri = 0; ri < rooms.length; ri++) {
      const room = rooms[ri];
      // Earlier rooms are more popular; later rooms are underused.
      const popularity = 0.85 - ri * 0.15;
      const count = rng() < popularity ? 1 + Math.floor(rng() * 3) : 0;
      for (let k = 0; k < count; k++) {
        const hour = 9 + Math.floor(rng() * 8); // 09:00–16:00 start
        const minute = rng() < 0.5 ? 0 : 30;
        const duration = [30, 60, 60, 90][Math.floor(rng() * 4)];
        const start = new Date(date.getTime() + (hour * 60 + minute) * 60000);
        const end = new Date(start.getTime() + duration * 60000);
        if (end.getUTCHours() > 18 || (end.getUTCHours() === 18 && end.getUTCMinutes() > 0)) continue;
        const user = users[Math.floor(rng() * users.length)];
        try {
          const booking = service.createBooking({
            roomId: room.id,
            userId: user.id,
            title: titles[Math.floor(rng() * titles.length)],
            startTs: iso(start, start.getUTCHours(), start.getUTCMinutes()),
            endTs: iso(end, end.getUTCHours(), end.getUTCMinutes()),
          });
          created += 1;
          if (rng() < 0.12) {
            service.cancelBooking(booking.id, user.id);
            cancelled += 1;
          }
        } catch (e) {
          skipped += 1;
        }
      }
    }
  }

  console.log(`Created ${created} booking(s) over the last ${days} days (${cancelled} cancelled, ${skipped} skipped as conflicts).`);
}

main();
