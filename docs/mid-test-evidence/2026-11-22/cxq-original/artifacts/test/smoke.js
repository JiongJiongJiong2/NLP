#!/usr/bin/env node
/**
 * Smoke test for the booking API. Requires the server to be running.
 *
 *   node server.js            # in one terminal
 *   node test/smoke.js        # in another
 *
 * Exits non-zero if any check fails. Uses only the Node standard library.
 */
'use strict';

const BASE = process.env.BASE_URL || 'http://127.0.0.1:3000';

let failures = 0;
function check(name, cond, detail) {
  const ok = !!cond;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`);
}

async function req(method, path, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* ignore */ }
  return { status: res.status, json };
}

(async () => {
  const date = '2030-01-15'; // far-future date to avoid clashing with real data

  const rooms = await req('GET', '/api/rooms');
  check('GET /api/rooms returns rooms', rooms.status === 200 && rooms.json.rooms.length >= 1);

  const roomId = rooms.json.rooms[0].id;

  // 1. availability before booking
  let av = await req('GET', `/api/availability?date=${date}&start=09:00&end=10:00`);
  const before = av.json.rooms.find((r) => r.room.id === roomId);
  check('room is available before booking', before && before.available === true);

  // 2. book
  const created = await req('POST', '/api/bookings', {
    roomId, date, start: '09:00', end: '10:00', title: 'Smoke test', bookedBy: 'tester'
  });
  check('booking created (201)', created.status === 201 && created.json.booking.id, JSON.stringify(created.json));
  const id = created.json.booking && created.json.booking.id;

  // 3. double booking rejected
  const dup = await req('POST', '/api/bookings', {
    roomId, date, start: '09:30', end: '10:30', title: 'Overlap', bookedBy: 'tester'
  });
  check('overlapping booking rejected (409)', dup.status === 409, JSON.stringify(dup.json));

  // 4. adjacent booking allowed (half-open intervals)
  const adj = await req('POST', '/api/bookings', {
    roomId, date, start: '10:00', end: '11:00', title: 'Adjacent', bookedBy: 'tester'
  });
  check('adjacent booking allowed (201)', adj.status === 201, JSON.stringify(adj.json));
  const adjId = adj.json.booking && adj.json.booking.id;

  // 5. availability now shows booked
  av = await req('GET', `/api/availability?date=${date}&start=09:00&end=10:00`);
  const after = av.json.rooms.find((r) => r.room.id === roomId);
  check('room is booked after booking', after && after.available === false);

  // 6. cancel frees the slot
  const del = await req('DELETE', '/api/bookings/' + id);
  check('cancel returns 200', del.status === 200 && del.json.booking.status === 'cancelled');

  av = await req('GET', `/api/availability?date=${date}&start=09:00&end=10:00`);
  const freed = av.json.rooms.find((r) => r.room.id === roomId);
  check('slot is free after cancel', freed && freed.available === true);

  // 7. re-booking the freed slot works
  const rebook = await req('POST', '/api/bookings', {
    roomId, date, start: '09:00', end: '10:00', title: 'Rebook', bookedBy: 'tester'
  });
  check('freed slot can be rebooked (201)', rebook.status === 201, JSON.stringify(rebook.json));

  // cleanup
  if (rebook.json.booking) await req('DELETE', '/api/bookings/' + rebook.json.booking.id);
  if (adjId) await req('DELETE', '/api/bookings/' + adjId);

  console.log(failures === 0 ? '\nAll checks passed.' : `\n${failures} check(s) failed.`);
  process.exit(failures === 0 ? 0 : 1);
})().catch((err) => {
  console.error('Smoke test error:', err.message);
  process.exit(2);
});
