'use strict';

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'booking.db');

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(candidate, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function openDb(dbPath = DB_PATH) {
  if (dbPath !== ':memory:') fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8'));
  return db;
}

// ---- Defaults (see ASSUMPTIONS.md: used because the requester did not confirm) ----
const DEFAULT_ROOMS = [
  { name: 'Aurora', capacity: 4, location: 'Level 1' },
  { name: 'Borealis', capacity: 6, location: 'Level 1' },
  { name: 'Cascade', capacity: 8, location: 'Level 2' },
  { name: 'Delta', capacity: 10, location: 'Level 2' },
  { name: 'Everest', capacity: 16, location: 'Level 3' },
];

const DEFAULT_USERS = [
  { username: 'admin', password: 'admin123', displayName: 'Administrator', role: 'admin' },
  { username: 'alice', password: 'alice123', displayName: 'Alice', role: 'user' },
  { username: 'bob', password: 'bob123', displayName: 'Bob', role: 'user' },
];

function seed(db) {
  if (db.prepare('SELECT COUNT(*) AS c FROM rooms').get().c === 0) {
    const ins = db.prepare('INSERT INTO rooms (name, capacity, location) VALUES (?, ?, ?)');
    for (const r of DEFAULT_ROOMS) ins.run(r.name, r.capacity, r.location);
  }
  if (db.prepare('SELECT COUNT(*) AS c FROM users').get().c === 0) {
    const ins = db.prepare(
      'INSERT INTO users (username, password_hash, display_name, role) VALUES (?, ?, ?, ?)'
    );
    for (const u of DEFAULT_USERS) ins.run(u.username, hashPassword(u.password), u.displayName, u.role);
  }
}

module.exports = { openDb, seed, hashPassword, verifyPassword, DB_PATH, DEFAULT_ROOMS, DEFAULT_USERS };
