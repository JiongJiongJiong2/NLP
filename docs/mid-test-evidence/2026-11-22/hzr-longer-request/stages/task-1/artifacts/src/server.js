'use strict';

const path = require('path');
const express = require('express');
const { openDb, seed, verifyPassword } = require('./db');
const { BookingService } = require('./booking-service');

const PORT = Number(process.env.PORT || 3000);
const db = openDb();
seed(db);
const service = new BookingService(db);

const app = express();
app.use(express.json());

// ---- Basic authentication (default; see ASSUMPTIONS.md) ----
function basicAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const [scheme, encoded] = header.split(' ');
  if (scheme !== 'Basic' || !encoded) {
    res.set('WWW-Authenticate', 'Basic realm="Meeting Room Booking"');
    return res.status(401).json({ error: 'Authentication required' });
  }
  const [username, password] = Buffer.from(encoded, 'base64').toString('utf8').split(':');
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  if (!user || !verifyPassword(password || '', user.password_hash)) {
    res.set('WWW-Authenticate', 'Basic realm="Meeting Room Booking"');
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  req.user = { id: user.id, username: user.username, displayName: user.display_name, role: user.role };
  next();
}

app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

app.use('/api', basicAuth);

app.get('/api/me', (req, res) => res.json(req.user));
app.get('/api/rooms', (req, res) => res.json(service.listRooms()));

app.get('/api/availability', (req, res) => {
  const date = req.query.date || new Date().toISOString().slice(0, 10);
  const roomId = req.query.roomId ? Number(req.query.roomId) : undefined;
  res.json({ date, rooms: service.availability(date, roomId) });
});

app.get('/api/bookings', (req, res) => {
  res.json(
    service.listBookings({
      date: req.query.date,
      roomId: req.query.roomId ? Number(req.query.roomId) : undefined,
    })
  );
});

app.post('/api/bookings', (req, res, next) => {
  try {
    const booking = service.createBooking({ ...req.body, userId: req.user.id });
    res.status(201).json(booking);
  } catch (e) {
    next(e);
  }
});

app.post('/api/bookings/:id/cancel', (req, res, next) => {
  try {
    res.json(service.cancelBooking(Number(req.params.id), req.user.id));
  } catch (e) {
    next(e);
  }
});

app.delete('/api/bookings/:id', (req, res, next) => {
  try {
    res.json(service.cancelBooking(Number(req.params.id), req.user.id));
  } catch (e) {
    next(e);
  }
});

app.use(express.static(path.join(__dirname, '..', 'public')));

// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.statusCode || 500;
  res.status(status).json({ error: err.message, conflict: err.conflict || undefined });
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`Meeting room booking system listening on http://localhost:${PORT}`);
  });
}

module.exports = app;
