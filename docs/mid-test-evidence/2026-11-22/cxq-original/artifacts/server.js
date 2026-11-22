#!/usr/bin/env node
/**
 * Meeting Room Booking System - zero-dependency Node.js server.
 *
 * Stack: Node.js (>=18) standard library only. No npm install required.
 * Storage: JSON files under ./data (rooms.json, bookings.json).
 * Concurrency: all state is held in memory and every mutation is persisted
 * synchronously, so the single-threaded event loop cannot interleave two
 * conflicting writes. This is what prevents double bookings.
 *
 * Run:  node server.js   (then open http://localhost:3000)
 */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT ? Number(process.env.PORT) : 3000;
const HOST = process.env.HOST || '127.0.0.1';
const DATA_DIR = path.join(__dirname, 'data');
const ROOMS_FILE = path.join(DATA_DIR, 'rooms.json');
const BOOKINGS_FILE = path.join(DATA_DIR, 'bookings.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// ---------------------------------------------------------------------------
// Persistence helpers
// ---------------------------------------------------------------------------

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') return fallback;
    throw err;
  }
}

function writeJsonAtomic(file, value) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

// ---------------------------------------------------------------------------
// In-memory state (source of truth while the process runs)
// ---------------------------------------------------------------------------

let rooms = [];
let bookings = [];

function loadState() {
  ensureDataDir();
  rooms = readJson(ROOMS_FILE, null);
  if (!Array.isArray(rooms)) {
    rooms = defaultRooms();
    writeJsonAtomic(ROOMS_FILE, rooms);
  }
  bookings = readJson(BOOKINGS_FILE, []);
  if (!Array.isArray(bookings)) bookings = [];
}

function defaultRooms() {
  return [
    { id: 'room-aurora', name: 'Aurora', capacity: 4, location: 'Level 3 - East wing', equipment: ['TV', 'Whiteboard'] },
    { id: 'room-borealis', name: 'Borealis', capacity: 8, location: 'Level 3 - East wing', equipment: ['Projector', 'Whiteboard', 'Video call'] },
    { id: 'room-cascade', name: 'Cascade', capacity: 12, location: 'Level 5 - North wing', equipment: ['Projector', 'Video call', 'Conference phone'] },
    { id: 'room-delta', name: 'Delta', capacity: 2, location: 'Level 2 - Focus pod', equipment: ['Monitor'] },
    { id: 'room-everest', name: 'Everest', capacity: 20, location: 'Level 1 - Auditorium side', equipment: ['Projector', 'PA system', 'Video call'] }
  ];
}

function persistBookings() {
  writeJsonAtomic(BOOKINGS_FILE, bookings);
}

// ---------------------------------------------------------------------------
// Validation + domain logic
// ---------------------------------------------------------------------------

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

function isValidDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function isValidTime(s) {
  return typeof s === 'string' && TIME_RE.test(s);
}

function toMinutes(t) {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

/** Half-open interval overlap: [aS,aE) vs [bS,bE). */
function overlaps(aStart, aEnd, bStart, bEnd) {
  return toMinutes(aStart) < toMinutes(bEnd) && toMinutes(bStart) < toMinutes(aEnd);
}

function findRoom(roomId) {
  return rooms.find((r) => r.id === roomId);
}

/** Active (non-cancelled) bookings for a room on a date. */
function activeBookingsFor(roomId, date) {
  return bookings.filter(
    (b) => b.roomId === roomId && b.date === date && b.status === 'active'
  );
}

function findConflict(roomId, date, start, end, ignoreId) {
  return activeBookingsFor(roomId, date).find(
    (b) => b.id !== ignoreId && overlaps(start, end, b.start, b.end)
  );
}

// ---------------------------------------------------------------------------
// HTTP helpers
// ---------------------------------------------------------------------------

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 1e6) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (!data) return resolve({});
      try {
        resolve(JSON.parse(data));
      } catch (e) {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

function serveStatic(res, urlPath) {
  const rel = urlPath === '/' ? '/index.html' : urlPath;
  const safe = path.normalize(rel).replace(/^(\.\.[/\\])+/, '');
  const filePath = path.join(PUBLIC_DIR, safe);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  fs.readFile(filePath, (err, buf) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] || 'application/octet-stream' });
    res.end(buf);
  });
}

// ---------------------------------------------------------------------------
// API routes
// ---------------------------------------------------------------------------

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method;

  // GET /api/rooms
  if (method === 'GET' && pathname === '/api/rooms') {
    return sendJson(res, 200, { rooms });
  }

  // GET /api/availability?date=YYYY-MM-DD&start=HH:MM&end=HH:MM
  if (method === 'GET' && pathname === '/api/availability') {
    const date = url.searchParams.get('date');
    const start = url.searchParams.get('start');
    const end = url.searchParams.get('end');
    if (!isValidDate(date)) return sendJson(res, 400, { error: 'date must be YYYY-MM-DD' });
    if (!isValidTime(start) || !isValidTime(end)) {
      return sendJson(res, 400, { error: 'start and end must be HH:MM (24h)' });
    }
    if (toMinutes(start) >= toMinutes(end)) {
      return sendJson(res, 400, { error: 'start must be before end' });
    }
    const result = rooms.map((room) => {
      const conflict = findConflict(room.id, date, start, end);
      const dayBookings = activeBookingsFor(room.id, date)
        .sort((a, b) => toMinutes(a.start) - toMinutes(b.start));
      return {
        room,
        available: !conflict,
        conflict: conflict || null,
        bookings: dayBookings
      };
    });
    return sendJson(res, 200, { date, start, end, rooms: result });
  }

  // GET /api/bookings?date=YYYY-MM-DD  (optional date filter)
  if (method === 'GET' && pathname === '/api/bookings') {
    const date = url.searchParams.get('date');
    let list = bookings.slice();
    if (date) {
      if (!isValidDate(date)) return sendJson(res, 400, { error: 'date must be YYYY-MM-DD' });
      list = list.filter((b) => b.date === date);
    }
    list.sort((a, b) =>
      a.date === b.date
        ? toMinutes(a.start) - toMinutes(b.start)
        : a.date.localeCompare(b.date)
    );
    return sendJson(res, 200, { bookings: list });
  }

  // POST /api/bookings
  if (method === 'POST' && pathname === '/api/bookings') {
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
    const { roomId, date, start, end, title, bookedBy } = body || {};
    if (!findRoom(roomId)) return sendJson(res, 400, { error: 'Unknown roomId' });
    if (!isValidDate(date)) return sendJson(res, 400, { error: 'date must be YYYY-MM-DD' });
    if (!isValidTime(start) || !isValidTime(end)) {
      return sendJson(res, 400, { error: 'start and end must be HH:MM (24h)' });
    }
    if (toMinutes(start) >= toMinutes(end)) {
      return sendJson(res, 400, { error: 'start must be before end' });
    }
    if (!title || typeof title !== 'string' || !title.trim()) {
      return sendJson(res, 400, { error: 'title is required' });
    }
    // Conflict check + write happen with no await in between => atomic.
    const conflict = findConflict(roomId, date, start, end);
    if (conflict) {
      return sendJson(res, 409, {
        error: 'Room already booked for an overlapping time',
        conflict
      });
    }
    const booking = {
      id: 'bk-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8),
      roomId,
      date,
      start,
      end,
      title: title.trim(),
      bookedBy: (bookedBy && String(bookedBy).trim()) || 'unknown',
      status: 'active',
      createdAt: new Date().toISOString(),
      cancelledAt: null
    };
    bookings.push(booking);
    persistBookings();
    return sendJson(res, 201, { booking });
  }

  // DELETE /api/bookings/:id  (cancel)
  const cancelMatch = pathname.match(/^\/api\/bookings\/([^/]+)$/);
  if (method === 'DELETE' && cancelMatch) {
    const id = decodeURIComponent(cancelMatch[1]);
    const booking = bookings.find((b) => b.id === id);
    if (!booking) return sendJson(res, 404, { error: 'Booking not found' });
    if (booking.status === 'cancelled') {
      return sendJson(res, 200, { booking, note: 'Already cancelled' });
    }
    booking.status = 'cancelled';
    booking.cancelledAt = new Date().toISOString();
    persistBookings();
    return sendJson(res, 200, { booking });
  }

  return sendJson(res, 404, { error: 'Unknown API route' });
}

// ---------------------------------------------------------------------------
// Server
// ---------------------------------------------------------------------------

const server = http.createServer((req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((err) => {
      sendJson(res, 500, { error: 'Internal error', detail: String(err && err.message) });
    });
    return;
  }
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }
  serveStatic(res, url.pathname);
});

loadState();
server.listen(PORT, HOST, () => {
  console.log(`Meeting Room Booking System running at http://${HOST}:${PORT}`);
  console.log(`Data files: ${ROOMS_FILE} , ${BOOKINGS_FILE}`);
});

module.exports = { server, overlaps, toMinutes, isValidDate, isValidTime };
