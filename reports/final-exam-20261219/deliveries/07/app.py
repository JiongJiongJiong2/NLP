#!/usr/bin/env python3
"""Workshop registration system (local CLI, Python 3 standard library only).

Two modes:
  * member    -- list sessions, register, cancel, show CONFIRMED / WAITING place
  * organizer -- view participant lists (confirmed + waiting, check-in state),
                 check confirmed participants in

All business rules live in the data layer (class WorkshopDB + SQLite triggers),
not in the menus, so they hold no matter how the database is reached.

Member identity is a plain name/ID string typed by the user (e.g. "Alice Chan").
It is matched case-sensitively after trimming surrounding spaces.

Data is stored in data/workshops.db next to this file (override with --db).
"""

import argparse
import contextlib
import os
import sqlite3
import sys
from datetime import datetime, timezone

DEFAULT_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "workshops.db")

# --- Seed data -------------------------------------------------------------
# Exactly three mock sessions. W2 is seeded already full (capacity 2, 2 confirmed),
# so a new registration there goes to the waiting list.
SEED_SESSIONS = [
    ("W1", "Mock 1: Python Basics", 3),
    ("W2", "Mock 2: Public Speaking", 2),
    ("W3", "Mock 3: Resume Writing", 4),
]
SEED_REGISTRATIONS = [
    ("W2", "Alice Chan"),
    ("W2", "Ben Wong"),
]

SCHEMA = """
CREATE TABLE IF NOT EXISTS sessions (
    id       INTEGER PRIMARY KEY,
    code     TEXT    NOT NULL UNIQUE,
    title    TEXT    NOT NULL,
    capacity INTEGER NOT NULL CHECK (capacity > 0)
);

CREATE TABLE IF NOT EXISTS registrations (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    session_id INTEGER NOT NULL REFERENCES sessions(id) ON DELETE CASCADE,
    member     TEXT    NOT NULL,
    status     TEXT    NOT NULL CHECK (status IN ('CONFIRMED', 'WAITING')),
    checked_in INTEGER NOT NULL DEFAULT 0 CHECK (checked_in IN (0, 1)),
    created_at TEXT    NOT NULL,
    UNIQUE (session_id, member)          -- rule 2: no duplicate registration
);

CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);

-- rule 3/4: capacity can never be exceeded, even by a direct SQL write.
CREATE TRIGGER IF NOT EXISTS trg_capacity_on_insert
BEFORE INSERT ON registrations
WHEN NEW.status = 'CONFIRMED'
 AND (SELECT COUNT(*) FROM registrations
      WHERE session_id = NEW.session_id AND status = 'CONFIRMED')
     >= (SELECT capacity FROM sessions WHERE id = NEW.session_id)
BEGIN
    SELECT RAISE(ABORT, 'session is full: cannot confirm another participant');
END;

CREATE TRIGGER IF NOT EXISTS trg_capacity_on_update
BEFORE UPDATE OF status ON registrations
WHEN NEW.status = 'CONFIRMED' AND OLD.status <> 'CONFIRMED'
 AND (SELECT COUNT(*) FROM registrations
      WHERE session_id = NEW.session_id AND status = 'CONFIRMED')
     >= (SELECT capacity FROM sessions WHERE id = NEW.session_id)
BEGIN
    SELECT RAISE(ABORT, 'session is full: cannot confirm another participant');
END;

-- rule 4: only confirmed participants may be checked in.
CREATE TRIGGER IF NOT EXISTS trg_checkin_confirmed_only
BEFORE UPDATE OF checked_in ON registrations
WHEN NEW.checked_in = 1 AND NEW.status <> 'CONFIRMED'
BEGIN
    SELECT RAISE(ABORT, 'only confirmed participants can be checked in');
END;
"""


# --- Errors ----------------------------------------------------------------
class WorkshopError(Exception):
    """Base class for rule violations reported to the user."""


class UnknownSession(WorkshopError):
    pass


class DuplicateRegistration(WorkshopError):
    pass


class NotRegistered(WorkshopError):
    pass


class NotConfirmed(WorkshopError):
    pass


def _now():
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


# --- Data layer ------------------------------------------------------------
class WorkshopDB:
    """SQLite-backed store. Every rule is enforced here."""

    def __init__(self, path=DEFAULT_DB):
        self.path = path
        if path != ":memory:":
            parent = os.path.dirname(os.path.abspath(path))
            if parent:
                os.makedirs(parent, exist_ok=True)
        self.conn = sqlite3.connect(path, isolation_level=None)  # explicit transactions
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.seed()

    # -- lifecycle ----------------------------------------------------------
    def close(self):
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()
        return False

    @contextlib.contextmanager
    def _tx(self):
        """Serialised write transaction: BEGIN IMMEDIATE ... COMMIT/ROLLBACK."""
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            yield
        except BaseException:
            self.conn.execute("ROLLBACK")
            raise
        else:
            self.conn.execute("COMMIT")

    # -- seeding (idempotent) ----------------------------------------------
    def seed(self):
        """Create the three mock sessions once; never duplicate or wipe data."""
        with self._tx():
            for code, title, capacity in SEED_SESSIONS:
                self.conn.execute(
                    "INSERT OR IGNORE INTO sessions (code, title, capacity) VALUES (?, ?, ?)",
                    (code, title, capacity),
                )
            done = self.conn.execute(
                "SELECT value FROM meta WHERE key = 'seed_registrations_done'"
            ).fetchone()
            if done is None:
                for code, member in SEED_REGISTRATIONS:
                    sid = self._session_id(code)
                    already = self.conn.execute(
                        "SELECT 1 FROM registrations WHERE session_id = ? AND member = ?",
                        (sid, member),
                    ).fetchone()
                    capacity = self.conn.execute(
                        "SELECT capacity FROM sessions WHERE id = ?", (sid,)
                    ).fetchone()["capacity"]
                    if already is not None or self._count(sid, "CONFIRMED") >= capacity:
                        continue
                    self.conn.execute(
                        "INSERT INTO registrations (session_id, member, status, created_at) "
                        "VALUES (?, ?, 'CONFIRMED', ?)",
                        (sid, member, _now()),
                    )
                self.conn.execute(
                    "INSERT INTO meta (key, value) VALUES ('seed_registrations_done', ?)",
                    (_now(),),
                )

    # -- lookups ------------------------------------------------------------
    def _session_id(self, code):
        row = self.conn.execute(
            "SELECT id FROM sessions WHERE code = ?", ((code or "").strip().upper(),)
        ).fetchone()
        if row is None:
            raise UnknownSession("Unknown session code: %r" % (code,))
        return row["id"]

    def _count(self, session_id, status):
        return self.conn.execute(
            "SELECT COUNT(*) AS n FROM registrations WHERE session_id = ? AND status = ?",
            (session_id, status),
        ).fetchone()["n"]

    def sessions(self):
        """All sessions with capacity / confirmed / waiting counts and status."""
        rows = self.conn.execute(
            """
            SELECT s.code, s.title, s.capacity,
                   SUM(CASE WHEN r.status = 'CONFIRMED' THEN 1 ELSE 0 END) AS confirmed,
                   SUM(CASE WHEN r.status = 'WAITING'   THEN 1 ELSE 0 END) AS waiting
            FROM sessions s
            LEFT JOIN registrations r ON r.session_id = s.id
            GROUP BY s.id
            ORDER BY s.code
            """
        ).fetchall()
        out = []
        for row in rows:
            confirmed = row["confirmed"] or 0
            waiting = row["waiting"] or 0
            out.append(
                {
                    "code": row["code"],
                    "title": row["title"],
                    "capacity": row["capacity"],
                    "confirmed": confirmed,
                    "waiting": waiting,
                    "status": "FULL" if confirmed >= row["capacity"] else "OPEN",
                }
            )
        return out

    def participants(self, code):
        """Confirmed and waiting lists for one session, in queue order."""
        sid = self._session_id(code)
        rows = self.conn.execute(
            "SELECT member, status, checked_in FROM registrations "
            "WHERE session_id = ? ORDER BY id",
            (sid,),
        ).fetchall()
        confirmed = [dict(r) for r in rows if r["status"] == "CONFIRMED"]
        waiting = [dict(r) for r in rows if r["status"] == "WAITING"]
        return confirmed, waiting

    def status_of(self, member, code):
        """Return {'status', 'position', 'checked_in'} or None if not registered.

        The member string is trimmed exactly like register()/cancel()/check_in(),
        so a name typed with surrounding spaces still matches the stored row.
        """
        member = (member or "").strip()
        sid = self._session_id(code)
        row = self.conn.execute(
            "SELECT id, status, checked_in FROM registrations "
            "WHERE session_id = ? AND member = ?",
            (sid, member),
        ).fetchone()
        if row is None:
            return None
        position = None
        if row["status"] == "WAITING":
            position = self.conn.execute(
                "SELECT COUNT(*) AS n FROM registrations "
                "WHERE session_id = ? AND status = 'WAITING' AND id <= ?",
                (sid, row["id"]),
            ).fetchone()["n"]
        return {
            "status": row["status"],
            "position": position,
            "checked_in": bool(row["checked_in"]),
        }

    # -- rule 1/2/3: register ----------------------------------------------
    def register(self, member, code):
        """Register a member. Returns 'CONFIRMED' or 'WAITING'.

        Rejects a duplicate registration for the same member+session.
        Joins the FIFO waiting list when the session is full.
        """
        member = (member or "").strip()
        if not member:
            raise WorkshopError("Member name/ID must not be empty.")
        sid = self._session_id(code)
        with self._tx():
            existing = self.conn.execute(
                "SELECT status FROM registrations WHERE session_id = ? AND member = ?",
                (sid, member),
            ).fetchone()
            if existing is not None:
                raise DuplicateRegistration(
                    "%s is already registered for %s (%s)."
                    % (member, code.strip().upper(), existing["status"])
                )
            capacity = self.conn.execute(
                "SELECT capacity FROM sessions WHERE id = ?", (sid,)
            ).fetchone()["capacity"]
            status = "CONFIRMED" if self._count(sid, "CONFIRMED") < capacity else "WAITING"
            self.conn.execute(
                "INSERT INTO registrations (session_id, member, status, created_at) "
                "VALUES (?, ?, ?, ?)",
                (sid, member, status, _now()),
            )
        return status

    # -- rule 3: cancel + automatic promotion ------------------------------
    def cancel(self, member, code):
        """Cancel a registration. Returns (old_status, promoted_member_or_None).

        If a confirmed member cancels, the earliest waiting member is promoted.
        """
        member = (member or "").strip()
        sid = self._session_id(code)
        with self._tx():
            row = self.conn.execute(
                "SELECT id, status FROM registrations WHERE session_id = ? AND member = ?",
                (sid, member),
            ).fetchone()
            if row is None:
                raise NotRegistered(
                    "%s is not registered for %s." % (member, code.strip().upper())
                )
            self.conn.execute("DELETE FROM registrations WHERE id = ?", (row["id"],))
            promoted = None
            if row["status"] == "CONFIRMED":
                nxt = self.conn.execute(
                    "SELECT id, member FROM registrations "
                    "WHERE session_id = ? AND status = 'WAITING' ORDER BY id LIMIT 1",
                    (sid,),
                ).fetchone()
                if nxt is not None:
                    self.conn.execute(
                        "UPDATE registrations SET status = 'CONFIRMED' WHERE id = ?",
                        (nxt["id"],),
                    )
                    promoted = nxt["member"]
        return row["status"], promoted

    # -- rule 4: check-in ---------------------------------------------------
    def check_in(self, member, code):
        """Check a confirmed participant in. Returns True if newly checked in."""
        member = (member or "").strip()
        sid = self._session_id(code)
        with self._tx():
            row = self.conn.execute(
                "SELECT id, status, checked_in FROM registrations "
                "WHERE session_id = ? AND member = ?",
                (sid, member),
            ).fetchone()
            if row is None:
                raise NotRegistered(
                    "%s is not registered for %s." % (member, code.strip().upper())
                )
            if row["status"] != "CONFIRMED":
                raise NotConfirmed(
                    "%s is on the waiting list for %s; only confirmed participants "
                    "can be checked in." % (member, code.strip().upper())
                )
            if row["checked_in"]:
                return False
            self.conn.execute(
                "UPDATE registrations SET checked_in = 1 WHERE id = ?", (row["id"],)
            )
        return True


# --- Presentation ----------------------------------------------------------
def print_sessions(db):
    print()
    print("%-5s %-28s %4s %10s %8s  %s" % ("CODE", "SESSION", "CAP", "CONFIRMED", "WAITING", "STATUS"))
    print("-" * 72)
    for s in db.sessions():
        print(
            "%-5s %-28s %4d %10d %8d  %s"
            % (s["code"], s["title"], s["capacity"], s["confirmed"], s["waiting"], s["status"])
        )
    print()


def print_participants(db, code):
    confirmed, waiting = db.participants(code)
    print()
    print("Session %s -- confirmed (%d):" % (code.strip().upper(), len(confirmed)))
    if not confirmed:
        print("  (none)")
    for i, p in enumerate(confirmed, 1):
        print("  %d. %-24s checked_in=%s" % (i, p["member"], "yes" if p["checked_in"] else "no"))
    print("Waiting list (%d, FIFO):" % len(waiting))
    if not waiting:
        print("  (none)")
    for i, p in enumerate(waiting, 1):
        print("  %d. %-24s checked_in=%s" % (i, p["member"], "yes" if p["checked_in"] else "no"))
    print()


def print_status(db, member, code):
    member = (member or "").strip()
    info = db.status_of(member, code)
    label = (code or "").strip().upper()
    if info is None:
        print("%s: not registered for %s." % (member, label))
    elif info["status"] == "CONFIRMED":
        print(
            "%s: CONFIRMED for %s (checked_in=%s)."
            % (member, label, "yes" if info["checked_in"] else "no")
        )
    else:
        print("%s: WAITING for %s, waiting position %d." % (member, label, info["position"]))


def print_waiting(db, member, code):
    """Report a waiting-list place.

    Defensive: if the row cannot be re-read for any reason, still print a
    sensible message instead of raising TypeError on a None lookup.
    """
    member = (member or "").strip()
    label = (code or "").strip().upper()
    info = db.status_of(member, code) or {}
    position = info.get("position")
    if position is None:
        print("Session full -- %s is on the WAITING list for %s." % (member, label))
    else:
        print(
            "Session full -- %s is on the WAITING list for %s at position %d."
            % (member, label, position)
        )


def _ask(prompt):
    return input(prompt).strip()


def member_menu(db, member):
    print("\nMember mode -- signed in as %r" % member)
    while True:
        print("  1) list sessions   2) register   3) cancel   4) my status   0) exit")
        choice = _ask("choice> ")
        try:
            if choice == "1":
                print_sessions(db)
            elif choice == "2":
                code = _ask("session code> ")
                status = db.register(member, code)
                if status == "CONFIRMED":
                    print("OK: %s is CONFIRMED for %s." % (member, code.upper()))
                else:
                    print_waiting(db, member, code)
            elif choice == "3":
                code = _ask("session code> ")
                old, promoted = db.cancel(member, code)
                print("OK: cancelled %s registration for %s." % (old, code.upper()))
                if promoted:
                    print("Waiting list: %s was promoted to CONFIRMED." % promoted)
            elif choice == "4":
                code = _ask("session code> ")
                print_status(db, member, code)
            elif choice == "0":
                return
            else:
                print("Unknown choice.")
        except WorkshopError as exc:
            print("REJECTED: %s" % exc)


def organizer_menu(db):
    print("\nOrganizer mode")
    while True:
        print("  1) list sessions   2) participant list   3) check in   0) exit")
        choice = _ask("choice> ")
        try:
            if choice == "1":
                print_sessions(db)
            elif choice == "2":
                print_participants(db, _ask("session code> "))
            elif choice == "3":
                code = _ask("session code> ")
                who = _ask("member name/ID> ")
                if db.check_in(who, code):
                    print("OK: %s checked in for %s." % (who, code.upper()))
                else:
                    print("%s was already checked in for %s." % (who, code.upper()))
            elif choice == "0":
                return
            else:
                print("Unknown choice.")
        except WorkshopError as exc:
            print("REJECTED: %s" % exc)


# --- CLI -------------------------------------------------------------------
def build_parser():
    parser = argparse.ArgumentParser(
        description="Workshop registration system (local, offline, stdlib only)."
    )
    parser.add_argument("--db", default=DEFAULT_DB, help="SQLite file (default: %(default)s)")
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("member", help="interactive member mode")
    p.add_argument("--name", help="member name/ID (prompted if omitted)")

    sub.add_parser("organizer", help="interactive organizer mode")
    sub.add_parser("list", help="print all sessions with counts")

    p = sub.add_parser("register", help="register a member for a session")
    p.add_argument("--name", required=True)
    p.add_argument("--session", required=True)

    p = sub.add_parser("cancel", help="cancel a registration")
    p.add_argument("--name", required=True)
    p.add_argument("--session", required=True)

    p = sub.add_parser("status", help="show a member's place in a session")
    p.add_argument("--name", required=True)
    p.add_argument("--session", required=True)

    p = sub.add_parser("participants", help="organizer: participant list")
    p.add_argument("--session", required=True)

    p = sub.add_parser("checkin", help="organizer: check a confirmed participant in")
    p.add_argument("--name", required=True)
    p.add_argument("--session", required=True)
    return parser


def main(argv=None):
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help()
        return 2
    # Normalise user input once, so every sub-command and every message uses the
    # same trimmed identity/session code (README: "Surrounding spaces are trimmed").
    if getattr(args, "name", None) is not None:
        args.name = args.name.strip()
    if getattr(args, "session", None) is not None:
        args.session = args.session.strip()
    db = WorkshopDB(args.db)
    try:
        if args.command == "member":
            name = args.name or _ask("Your member name/ID> ")
            if not name:
                print("A member name/ID is required.")
                return 2
            member_menu(db, name)
        elif args.command == "organizer":
            organizer_menu(db)
        elif args.command == "list":
            print_sessions(db)
        elif args.command == "register":
            status = db.register(args.name, args.session)
            if status == "CONFIRMED":
                print("OK: %s is CONFIRMED for %s." % (args.name, args.session.upper()))
            else:
                print_waiting(db, args.name, args.session)
        elif args.command == "cancel":
            old, promoted = db.cancel(args.name, args.session)
            print("OK: cancelled %s registration for %s." % (old, args.session.upper()))
            if promoted:
                print("Waiting list: %s was promoted to CONFIRMED." % promoted)
        elif args.command == "status":
            print_status(db, args.name, args.session)
        elif args.command == "participants":
            print_participants(db, args.session)
        elif args.command == "checkin":
            if db.check_in(args.name, args.session):
                print("OK: %s checked in for %s." % (args.name, args.session.upper()))
            else:
                print("%s was already checked in for %s." % (args.name, args.session.upper()))
    except WorkshopError as exc:
        print("REJECTED: %s" % exc)
        return 1
    except (EOFError, KeyboardInterrupt):
        print("\nBye.")
        return 0
    finally:
        db.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
