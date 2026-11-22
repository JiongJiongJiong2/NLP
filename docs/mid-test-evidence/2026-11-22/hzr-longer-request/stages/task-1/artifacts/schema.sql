-- Meeting room booking system schema (SQLite / portable SQL)
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS rooms (
  id        INTEGER PRIMARY KEY AUTOINCREMENT,
  name      TEXT    NOT NULL UNIQUE,
  capacity  INTEGER NOT NULL DEFAULT 0,
  location  TEXT,
  active    INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT    NOT NULL UNIQUE,
  password_hash TEXT    NOT NULL,
  display_name  TEXT,
  role          TEXT    NOT NULL DEFAULT 'user'
);

CREATE TABLE IF NOT EXISTS bookings (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  room_id      INTEGER NOT NULL REFERENCES rooms(id),
  user_id      INTEGER NOT NULL REFERENCES users(id),
  title        TEXT    NOT NULL,
  start_ts     TEXT    NOT NULL,               -- ISO-8601 local, e.g. 2026-11-17T09:00:00
  end_ts       TEXT    NOT NULL,
  status       TEXT    NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  created_at   TEXT    NOT NULL DEFAULT (datetime('now')),
  cancelled_at TEXT,
  cancelled_by INTEGER REFERENCES users(id),
  CHECK (end_ts > start_ts)
);

-- Supports the overlap query: room_id = ? AND status='active' AND start_ts < ? AND end_ts > ?
CREATE INDEX IF NOT EXISTS idx_bookings_room_time ON bookings(room_id, start_ts, end_ts);
CREATE INDEX IF NOT EXISTS idx_bookings_status    ON bookings(status);
