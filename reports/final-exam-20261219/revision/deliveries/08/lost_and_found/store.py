"""SQLite persistence layer for the lost-and-found log.

Only the Python standard library is used (``sqlite3``, ``pathlib``, ...).
The database is a single file on disk, so all records survive restarts.

This module knows about tables and rows; the business rules live in
``lost_and_found.service``.
"""

from __future__ import annotations

import contextlib
import datetime
import os
import sqlite3
from pathlib import Path

from .seed_data import ITEM_STATUSES, CLAIM_STATUSES, seed_items

#: Default database location: lost_and_found/data/lost_and_found.db
DEFAULT_DB_PATH = Path(__file__).resolve().parent / "data" / "lost_and_found.db"

#: Environment variable that overrides the database path (handy for tests).
DB_PATH_ENV = "LOST_AND_FOUND_DB"

SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id          TEXT PRIMARY KEY,
    category    TEXT NOT NULL,
    date_found  TEXT NOT NULL,
    description TEXT NOT NULL,
    status      TEXT NOT NULL
                CHECK (status IN ('stored', 'claim_pending', 'returned', 'disposed')),
    updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS claims (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id    TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    member     TEXT NOT NULL,
    status     TEXT NOT NULL
               CHECK (status IN ('pending', 'accepted', 'rejected')),
    note       TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    decided_at TEXT
);

CREATE TABLE IF NOT EXISTS conflicts (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    item_id        TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    claim_id       INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    other_claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
    created_at     TEXT NOT NULL,
    resolved_at    TEXT
);

-- Hard guarantee: at most one accepted claim per item, enforced by the database.
CREATE UNIQUE INDEX IF NOT EXISTS idx_one_accepted_claim_per_item
    ON claims(item_id) WHERE status = 'accepted';

CREATE INDEX IF NOT EXISTS idx_claims_item   ON claims(item_id);
CREATE INDEX IF NOT EXISTS idx_claims_member ON claims(member);
CREATE INDEX IF NOT EXISTS idx_conflicts_item ON conflicts(item_id);
"""

TABLES = ("conflicts", "claims", "items")


def utc_now() -> str:
    """Current UTC time as an ISO-8601 string (second precision)."""
    return datetime.datetime.now(datetime.timezone.utc).replace(
        microsecond=0
    ).isoformat()


def default_db_path() -> Path:
    """Database path, honouring the LOST_AND_FOUND_DB environment variable."""
    override = os.environ.get(DB_PATH_ENV)
    if override:
        return Path(override).expanduser()
    return DEFAULT_DB_PATH


class Store:
    """A thin wrapper around a SQLite database file."""

    def __init__(self, path=None):
        self.path = Path(path) if path is not None else default_db_path()
        if str(self.path) != ":memory:":
            self.path.parent.mkdir(parents=True, exist_ok=True)
        # isolation_level=None -> autocommit; transactions are explicit.
        self.conn = sqlite3.connect(str(self.path), isolation_level=None)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self._create_schema()

    # ------------------------------------------------------------------ setup
    def _create_schema(self) -> None:
        self.conn.executescript(SCHEMA)

    def close(self) -> None:
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        self.close()
        return False

    @contextlib.contextmanager
    def transaction(self):
        """Run a block atomically: commit on success, roll back on error."""
        self.conn.execute("BEGIN IMMEDIATE")
        try:
            yield self.conn
        except BaseException:
            self.conn.rollback()
            raise
        else:
            self.conn.commit()

    # ------------------------------------------------------------------- seed
    def reset(self, items=None) -> int:
        """Drop all data and reload the deterministic mock items.

        Returns the number of items inserted.
        """
        items = seed_items() if items is None else items
        # DDL runs outside the explicit transaction: executescript() would
        # otherwise commit the open transaction implicitly.
        for table in TABLES:
            self.conn.execute(f"DROP TABLE IF EXISTS {table}")
        self.conn.executescript(SCHEMA)
        with self.transaction() as conn:
            now = utc_now()
            for item in items:
                conn.execute(
                    "INSERT INTO items (id, category, date_found, description,"
                    " status, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
                    (
                        item["id"],
                        item["category"],
                        item["date_found"],
                        item["description"],
                        item["status"],
                        now,
                    ),
                )
        return len(items)

    def seed_if_empty(self, items=None) -> bool:
        """Seed the mock items only when the items table is empty."""
        if self.count_items() > 0:
            return False
        self.reset(items)
        return True

    # ------------------------------------------------------------------ items
    def count_items(self) -> int:
        return self.conn.execute("SELECT COUNT(*) FROM items").fetchone()[0]

    def get_item(self, item_id: str):
        return self.conn.execute(
            "SELECT * FROM items WHERE id = ?", (item_id,)
        ).fetchone()

    def list_items(self, status=None):
        if status is None:
            sql = "SELECT * FROM items ORDER BY id"
            return self.conn.execute(sql).fetchall()
        sql = "SELECT * FROM items WHERE status = ? ORDER BY id"
        return self.conn.execute(sql, (status,)).fetchall()

    def set_item_status(self, item_id: str, status: str) -> None:
        if status not in ITEM_STATUSES:
            raise ValueError(f"invalid item status: {status!r}")
        self.conn.execute(
            "UPDATE items SET status = ?, updated_at = ? WHERE id = ?",
            (status, utc_now(), item_id),
        )

    # ----------------------------------------------------------------- claims
    def add_claim(self, item_id: str, member: str, note: str = "") -> int:
        cur = self.conn.execute(
            "INSERT INTO claims (item_id, member, status, note, created_at)"
            " VALUES (?, ?, 'pending', ?, ?)",
            (item_id, member, note, utc_now()),
        )
        return int(cur.lastrowid)

    def get_claim(self, claim_id: int):
        return self.conn.execute(
            "SELECT * FROM claims WHERE id = ?", (claim_id,)
        ).fetchone()

    def list_claims(self, item_id=None, member=None, status=None):
        sql = "SELECT * FROM claims WHERE 1 = 1"
        params = []
        if item_id is not None:
            sql += " AND item_id = ?"
            params.append(item_id)
        if member is not None:
            sql += " AND member = ?"
            params.append(member)
        if status is not None:
            sql += " AND status = ?"
            params.append(status)
        sql += " ORDER BY id"
        return self.conn.execute(sql, params).fetchall()

    def set_claim_status(self, claim_id: int, status: str, note=None) -> None:
        if status not in CLAIM_STATUSES:
            raise ValueError(f"invalid claim status: {status!r}")
        if note is None:
            self.conn.execute(
                "UPDATE claims SET status = ?, decided_at = ? WHERE id = ?",
                (status, utc_now(), claim_id),
            )
        else:
            self.conn.execute(
                "UPDATE claims SET status = ?, note = ?, decided_at = ?"
                " WHERE id = ?",
                (status, note, utc_now(), claim_id),
            )

    def count_claims(self, item_id: str, status: str) -> int:
        return self.conn.execute(
            "SELECT COUNT(*) FROM claims WHERE item_id = ? AND status = ?",
            (item_id, status),
        ).fetchone()[0]

    # -------------------------------------------------------------- conflicts
    def add_conflict(self, item_id: str, claim_id: int, other_claim_id: int) -> int:
        cur = self.conn.execute(
            "INSERT INTO conflicts (item_id, claim_id, other_claim_id, created_at)"
            " VALUES (?, ?, ?, ?)",
            (item_id, claim_id, other_claim_id, utc_now()),
        )
        return int(cur.lastrowid)

    def list_conflicts(self, open_only=True):
        sql = (
            "SELECT c.*, i.description AS item_description, i.status AS item_status,"
            " a.member AS claim_member, a.status AS claim_status,"
            " b.member AS other_member, b.status AS other_claim_status"
            " FROM conflicts c"
            " JOIN items i ON i.id = c.item_id"
            " JOIN claims a ON a.id = c.claim_id"
            " JOIN claims b ON b.id = c.other_claim_id"
        )
        if open_only:
            sql += " WHERE c.resolved_at IS NULL"
        sql += " ORDER BY c.id"
        return self.conn.execute(sql).fetchall()

    def resolve_conflicts_for_item(self, item_id: str) -> int:
        cur = self.conn.execute(
            "UPDATE conflicts SET resolved_at = ?"
            " WHERE item_id = ? AND resolved_at IS NULL",
            (utc_now(), item_id),
        )
        return cur.rowcount

    def resolve_conflicts_for_claim(self, claim_id: int) -> int:
        """Resolve every open conflict that involves one particular claim.

        A conflict row is only meaningful while BOTH of its claims are still
        pending (Rule 2). As soon as one side is decided the row is stale, so
        it is closed here even if other claims on the same item are still
        pending.
        """
        cur = self.conn.execute(
            "UPDATE conflicts SET resolved_at = ?"
            " WHERE resolved_at IS NULL"
            " AND (claim_id = ? OR other_claim_id = ?)",
            (utc_now(), claim_id, claim_id),
        )
        return cur.rowcount
