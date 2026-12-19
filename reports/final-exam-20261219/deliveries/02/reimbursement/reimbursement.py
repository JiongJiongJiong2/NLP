"""Reimbursement tracker for a small student society (Python 3, stdlib only).

A menu-driven local CLI backed by SQLite. Members submit expense claims and can
see the status of their own claims; the treasurer approves, rejects and pays
claims, and sees how much of the HKD 5,000 semester budget is left.

Business rules implemented here:
  R1  A member submits a claim (amount HKD, category, expense date, purpose)
      and can view only their own claims.
  R2  A member may have at most 3 claims in WAITING status at any time.
  R3  Treasurer: WAITING -> APPROVED or REJECTED; APPROVED -> PAID.
      Any other transition is refused with a clear message.
  R4  An approval that would push APPROVED + PAID spending above the
      HKD 5,000 budget is refused with a warning; the claim stays WAITING.

Money is stored as integer cents to avoid floating point rounding errors.
Every status change is written to an `audit` table with a timestamp.

Run the app:   python3 reimbursement.py
Run the tests: python3 -m unittest -v test_reimbursement
"""

from __future__ import annotations

import argparse
import datetime as _dt
import os
import sqlite3
import sys
from decimal import Decimal, InvalidOperation

# --------------------------------------------------------------------------
# Constants
# --------------------------------------------------------------------------

BUDGET_CENTS = 500_000  # HKD 5,000.00 semester budget
MAX_WAITING_CLAIMS = 3

WAITING = "WAITING"
APPROVED = "APPROVED"
REJECTED = "REJECTED"
PAID = "PAID"
STATUSES = (WAITING, APPROVED, REJECTED, PAID)

DEFAULT_DB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "reimbursement.db")

SCHEMA = """
CREATE TABLE IF NOT EXISTS members (
    id      INTEGER PRIMARY KEY,
    code    TEXT NOT NULL UNIQUE,
    name    TEXT NOT NULL,
    role    TEXT NOT NULL CHECK (role IN ('member', 'treasurer'))
);

CREATE TABLE IF NOT EXISTS claims (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    member_id    INTEGER NOT NULL REFERENCES members(id),
    amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
    category     TEXT NOT NULL,
    expense_date TEXT NOT NULL,
    purpose      TEXT NOT NULL,
    status       TEXT NOT NULL CHECK (status IN ('WAITING','APPROVED','REJECTED','PAID')),
    created_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    claim_id   INTEGER NOT NULL REFERENCES claims(id),
    old_status TEXT,
    new_status TEXT NOT NULL,
    actor      TEXT NOT NULL,
    note       TEXT,
    at         TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS meta (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
);
"""

# Clearly labelled mock data so the app is usable on first start.
MOCK_MEMBERS = [
    ("M001", "MOCK Alice Chan", "member"),
    ("M002", "MOCK Ben Wong", "member"),
    ("M003", "MOCK Cara Lee", "member"),
    ("T001", "MOCK Treasurer", "treasurer"),
]

# (member_code, amount_cents, category, expense_date, purpose, status)
MOCK_CLAIMS = [
    ("M001", 12_000, "Stationery", "2026-09-02", "MOCK: printing society posters", WAITING),
    ("M001", 8_050, "Refreshments", "2026-09-05", "MOCK: snacks for the AGM", APPROVED),
    ("M002", 25_000, "Equipment", "2026-09-08", "MOCK: HDMI cable for projector", PAID),
    ("M002", 4_500, "Transport", "2026-09-09", "MOCK: taxi to the venue", REJECTED),
    ("M003", 30_000, "Venue", "2026-09-11", "MOCK: room booking deposit", WAITING),
]


# --------------------------------------------------------------------------
# Errors
# --------------------------------------------------------------------------

class ReimbursementError(Exception):
    """Base class for expected, user-facing errors."""


class ValidationError(ReimbursementError):
    """Bad user input (amount, date, category, purpose)."""


class NotFound(ReimbursementError):
    """Unknown member code or claim id."""


class ClaimLimitExceeded(ReimbursementError):
    """Rule 2: member already has MAX_WAITING_CLAIMS waiting claims."""


class InvalidTransition(ReimbursementError):
    """Rule 3: the requested status change is not allowed."""


class BudgetExceeded(ReimbursementError):
    """Rule 4: approval would exceed the semester budget."""

    def __init__(self, message, claim_id, amount_cents, committed_cents):
        super().__init__(message)
        self.claim_id = claim_id
        self.amount_cents = amount_cents
        self.committed_cents = committed_cents


# --------------------------------------------------------------------------
# Formatting / validation helpers
# --------------------------------------------------------------------------

def format_hkd(cents: int) -> str:
    """Render integer cents as 'HKD 1,234.50'."""
    sign = "-" if cents < 0 else ""
    cents = abs(int(cents))
    return f"{sign}HKD {cents // 100:,}.{cents % 100:02d}"


def parse_amount(text: str) -> int:
    """Parse a user-entered HKD amount into integer cents.

    Accepts '120', '120.5', '120.50', '1,200.00'. Rejects zero, negatives,
    non-numeric text and more than two decimal places.
    """
    if text is None:
        raise ValidationError("Amount is required.")
    cleaned = str(text).strip().replace(",", "").replace("HKD", "").replace("$", "").strip()
    if not cleaned:
        raise ValidationError("Amount is required.")
    try:
        value = Decimal(cleaned)
    except InvalidOperation:
        raise ValidationError(f"Amount {text!r} is not a valid number.") from None
    if not value.is_finite():
        raise ValidationError(f"Amount {text!r} is not a valid number.")
    if value <= 0:
        raise ValidationError("Amount must be greater than zero.")
    if value.as_tuple().exponent < -2:
        raise ValidationError("Amount may have at most two decimal places (cents).")
    return int((value * 100).to_integral_value())


def parse_date(text: str) -> str:
    """Validate an ISO date (YYYY-MM-DD) and return it normalised."""
    if text is None or not str(text).strip():
        raise ValidationError("Expense date is required (YYYY-MM-DD).")
    raw = str(text).strip()
    try:
        parsed = _dt.date.fromisoformat(raw)
    except ValueError:
        raise ValidationError(
            f"Expense date {raw!r} is not a valid date; use YYYY-MM-DD."
        ) from None
    return parsed.isoformat()


def _require_text(text: str, field: str, max_len: int = 120) -> str:
    if text is None or not str(text).strip():
        raise ValidationError(f"{field} must not be empty.")
    value = " ".join(str(text).split())
    if len(value) > max_len:
        raise ValidationError(f"{field} must be at most {max_len} characters.")
    return value


def _now() -> str:
    return _dt.datetime.now().replace(microsecond=0).isoformat(sep=" ")


# --------------------------------------------------------------------------
# Service layer
# --------------------------------------------------------------------------

class ReimbursementService:
    """All business logic and persistence for the reimbursement app."""

    def __init__(self, db_path: str = DEFAULT_DB, seed: bool = True):
        self.db_path = db_path
        self.conn = sqlite3.connect(db_path)
        self.conn.row_factory = sqlite3.Row
        self.conn.execute("PRAGMA foreign_keys = ON")
        self.conn.executescript(SCHEMA)
        self.conn.commit()
        if seed:
            self.seed_mock_data()

    # -- lifecycle ---------------------------------------------------------

    def close(self) -> None:
        self.conn.close()

    def __enter__(self):
        return self

    def __exit__(self, *exc_info):
        self.close()

    # -- seeding -----------------------------------------------------------

    def seed_mock_data(self) -> bool:
        """Insert MOCK members/claims once. Returns True if seeding happened.

        Idempotent: guarded by a `meta` flag, so restarting the app never
        duplicates rows and never resets data the user has changed.
        """
        row = self.conn.execute(
            "SELECT value FROM meta WHERE key = 'seed_version'"
        ).fetchone()
        if row is not None:
            return False

        with self.conn:
            for code, name, role in MOCK_MEMBERS:
                self.conn.execute(
                    "INSERT OR IGNORE INTO members (code, name, role) VALUES (?, ?, ?)",
                    (code, name, role),
                )
            existing = self.conn.execute("SELECT COUNT(*) AS n FROM claims").fetchone()["n"]
            if existing == 0:
                ids = {
                    r["code"]: r["id"]
                    for r in self.conn.execute("SELECT id, code FROM members")
                }
                for code, cents, category, date, purpose, status in MOCK_CLAIMS:
                    cur = self.conn.execute(
                        "INSERT INTO claims (member_id, amount_cents, category,"
                        " expense_date, purpose, status, created_at)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (ids[code], cents, category, date, purpose, status, _now()),
                    )
                    self.conn.execute(
                        "INSERT INTO audit (claim_id, old_status, new_status, actor, note, at)"
                        " VALUES (?, NULL, ?, 'seed', 'MOCK seed data', ?)",
                        (cur.lastrowid, status, _now()),
                    )
            self.conn.execute(
                "INSERT INTO meta (key, value) VALUES ('seed_version', '1')"
            )
        return True

    # -- lookups -----------------------------------------------------------

    def get_member(self, code: str) -> sqlite3.Row:
        row = self.conn.execute(
            "SELECT * FROM members WHERE code = ?", (str(code).strip().upper(),)
        ).fetchone()
        if row is None:
            raise NotFound(f"No member with code {code!r}.")
        return row

    def list_members(self):
        return self.conn.execute(
            "SELECT * FROM members ORDER BY role DESC, code"
        ).fetchall()

    def get_claim(self, claim_id: int) -> sqlite3.Row:
        row = self.conn.execute(
            "SELECT c.*, m.code AS member_code, m.name AS member_name"
            " FROM claims c JOIN members m ON m.id = c.member_id"
            " WHERE c.id = ?",
            (int(claim_id),),
        ).fetchone()
        if row is None:
            raise NotFound(f"No claim with id {claim_id}.")
        return row

    def list_claims(self, member_id: int | None = None, status: str | None = None):
        """List claims, optionally filtered. Members pass their own member_id."""
        sql = (
            "SELECT c.*, m.code AS member_code, m.name AS member_name"
            " FROM claims c JOIN members m ON m.id = c.member_id"
        )
        clauses, params = [], []
        if member_id is not None:
            clauses.append("c.member_id = ?")
            params.append(int(member_id))
        if status is not None:
            if status not in STATUSES:
                raise ValidationError(f"Unknown status {status!r}.")
            clauses.append("c.status = ?")
            params.append(status)
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY c.id"
        return self.conn.execute(sql, params).fetchall()

    def waiting_count(self, member_id: int) -> int:
        return self.conn.execute(
            "SELECT COUNT(*) AS n FROM claims WHERE member_id = ? AND status = ?",
            (int(member_id), WAITING),
        ).fetchone()["n"]

    # -- budget ------------------------------------------------------------

    def committed_cents(self) -> int:
        """Total of APPROVED + PAID claims (money the society has promised)."""
        return self.conn.execute(
            "SELECT COALESCE(SUM(amount_cents), 0) AS total FROM claims"
            " WHERE status IN (?, ?)",
            (APPROVED, PAID),
        ).fetchone()["total"]

    def budget_summary(self) -> dict:
        committed = self.committed_cents()
        return {
            "budget_cents": BUDGET_CENTS,
            "committed_cents": committed,
            "remaining_cents": BUDGET_CENTS - committed,
        }

    # -- rule 1: submission ------------------------------------------------

    def submit_claim(self, member_code: str, amount, category: str,
                     expense_date: str, purpose: str) -> int:
        """Create a WAITING claim for a member. Returns the new claim id."""
        member = self.get_member(member_code)
        if member["role"] != "member":
            raise ValidationError("Only members can submit claims.")

        cents = parse_amount(amount)
        category = _require_text(category, "Category", 40)
        purpose = _require_text(purpose, "Purpose", 120)
        date = parse_date(expense_date)

        # Rule 2: at most three WAITING claims per member.
        waiting = self.waiting_count(member["id"])
        if waiting >= MAX_WAITING_CLAIMS:
            raise ClaimLimitExceeded(
                f"Refused: {member['code']} already has {waiting} claims waiting for a"
                f" decision (limit is {MAX_WAITING_CLAIMS}). Wait for the treasurer to"
                " approve or reject one before submitting another."
            )

        with self.conn:
            cur = self.conn.execute(
                "INSERT INTO claims (member_id, amount_cents, category, expense_date,"
                " purpose, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
                (member["id"], cents, category, date, purpose, WAITING, _now()),
            )
            claim_id = cur.lastrowid
            self._audit(claim_id, None, WAITING, member["code"], "claim submitted")
        return claim_id

    # -- rule 3 + 4: treasurer transitions ---------------------------------

    def approve(self, claim_id: int, actor: str = "T001") -> None:
        claim = self.get_claim(claim_id)
        if claim["status"] != WAITING:
            raise InvalidTransition(
                f"Refused: claim #{claim_id} is {claim['status']}, not {WAITING};"
                " only a WAITING claim can be approved."
            )
        committed = self.committed_cents()
        if committed + claim["amount_cents"] > BUDGET_CENTS:
            over = committed + claim["amount_cents"] - BUDGET_CENTS
            raise BudgetExceeded(
                f"WARNING: approving claim #{claim_id} ({format_hkd(claim['amount_cents'])})"
                f" would raise approved+paid spending to"
                f" {format_hkd(committed + claim['amount_cents'])}, which is"
                f" {format_hkd(over)} over the {format_hkd(BUDGET_CENTS)} semester budget."
                f" Claim #{claim_id} was NOT approved and stays {WAITING}."
                f" Remaining budget: {format_hkd(BUDGET_CENTS - committed)}.",
                claim_id=claim_id,
                amount_cents=claim["amount_cents"],
                committed_cents=committed,
            )
        with self.conn:
            self.conn.execute(
                "UPDATE claims SET status = ? WHERE id = ?", (APPROVED, claim_id)
            )
            self._audit(claim_id, WAITING, APPROVED, actor, "approved by treasurer")

    def reject(self, claim_id: int, actor: str = "T001", reason: str = "") -> None:
        claim = self.get_claim(claim_id)
        if claim["status"] != WAITING:
            raise InvalidTransition(
                f"Refused: claim #{claim_id} is {claim['status']}, not {WAITING};"
                " only a WAITING claim can be rejected."
            )
        note = "rejected by treasurer"
        if reason and reason.strip():
            note += f": {' '.join(reason.split())[:120]}"
        with self.conn:
            self.conn.execute(
                "UPDATE claims SET status = ? WHERE id = ?", (REJECTED, claim_id)
            )
            self._audit(claim_id, WAITING, REJECTED, actor, note)

    def mark_paid(self, claim_id: int, actor: str = "T001") -> None:
        claim = self.get_claim(claim_id)
        if claim["status"] == PAID:
            raise InvalidTransition(
                f"Refused: claim #{claim_id} is already {PAID}; it cannot be paid again."
            )
        if claim["status"] != APPROVED:
            raise InvalidTransition(
                f"Refused: claim #{claim_id} is {claim['status']}; only an {APPROVED}"
                " claim can be marked as paid."
            )
        with self.conn:
            self.conn.execute(
                "UPDATE claims SET status = ? WHERE id = ?", (PAID, claim_id)
            )
            self._audit(claim_id, APPROVED, PAID, actor, "marked paid by treasurer")

    # -- audit -------------------------------------------------------------

    def _audit(self, claim_id: int, old_status, new_status: str,
               actor: str, note: str) -> None:
        self.conn.execute(
            "INSERT INTO audit (claim_id, old_status, new_status, actor, note, at)"
            " VALUES (?, ?, ?, ?, ?, ?)",
            (claim_id, old_status, new_status, actor, note, _now()),
        )

    def audit_trail(self, claim_id: int | None = None):
        sql = (
            "SELECT a.*, c.member_id FROM audit a JOIN claims c ON c.id = a.claim_id"
        )
        params = []
        if claim_id is not None:
            sql += " WHERE a.claim_id = ?"
            params.append(int(claim_id))
        sql += " ORDER BY a.id"
        return self.conn.execute(sql, params).fetchall()


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------

def _print_claim_table(rows) -> None:
    if not rows:
        print("  (no claims)")
        return
    print(f"  {'ID':>4}  {'MEMBER':<6} {'AMOUNT':>13}  {'STATUS':<8} {'DATE':<10} "
          f"{'CATEGORY':<14} PURPOSE")
    for r in rows:
        print(f"  {r['id']:>4}  {r['member_code']:<6} {format_hkd(r['amount_cents']):>13}  "
              f"{r['status']:<8} {r['expense_date']:<10} {r['category'][:14]:<14} "
              f"{r['purpose']}")


def _print_budget(svc: ReimbursementService) -> None:
    s = svc.budget_summary()
    print(f"  Semester budget : {format_hkd(s['budget_cents'])}")
    print(f"  Approved + paid : {format_hkd(s['committed_cents'])}")
    print(f"  Remaining       : {format_hkd(s['remaining_cents'])}")


def _ask(prompt: str) -> str:
    return input(prompt).strip()


def _member_menu(svc: ReimbursementService, member) -> None:
    while True:
        print(f"\n--- Member menu: {member['code']} {member['name']} ---")
        print("  1) Submit a claim")
        print("  2) My claims and their status")
        print("  3) Log out")
        choice = _ask("Choose 1-3: ")
        if choice == "1":
            try:
                amount = _ask("  Amount (HKD): ")
                category = _ask("  Category: ")
                date = _ask("  Expense date (YYYY-MM-DD): ")
                purpose = _ask("  Short purpose: ")
                claim_id = svc.submit_claim(member["code"], amount, category, date, purpose)
                print(f"  OK: claim #{claim_id} submitted and is now {WAITING}.")
                print(f"  Waiting claims: {svc.waiting_count(member['id'])}"
                      f"/{MAX_WAITING_CLAIMS}")
            except ReimbursementError as exc:
                print(f"  {exc}")
        elif choice == "2":
            rows = svc.list_claims(member_id=member["id"])
            print(f"\n  Claims for {member['code']} only:")
            _print_claim_table(rows)
            print(f"  Waiting: {svc.waiting_count(member['id'])}/{MAX_WAITING_CLAIMS}")
        elif choice == "3":
            return
        else:
            print("  Please choose 1, 2 or 3.")


def _treasurer_menu(svc: ReimbursementService, member) -> None:
    while True:
        print(f"\n--- Treasurer menu: {member['code']} {member['name']} ---")
        print("  1) List all claims")
        print("  2) Approve a waiting claim")
        print("  3) Reject a waiting claim")
        print("  4) Mark an approved claim as paid")
        print("  5) Budget summary")
        print("  6) Audit trail for a claim")
        print("  7) Log out")
        choice = _ask("Choose 1-7: ")
        try:
            if choice == "1":
                status = _ask("  Filter by status (blank = all): ").upper()
                rows = svc.list_claims(status=status or None)
                _print_claim_table(rows)
                _print_budget(svc)
            elif choice == "2":
                claim_id = int(_ask("  Claim id to approve: "))
                svc.approve(claim_id, actor=member["code"])
                print(f"  OK: claim #{claim_id} is now {APPROVED}.")
                _print_budget(svc)
            elif choice == "3":
                claim_id = int(_ask("  Claim id to reject: "))
                reason = _ask("  Reason (optional): ")
                svc.reject(claim_id, actor=member["code"], reason=reason)
                print(f"  OK: claim #{claim_id} is now {REJECTED}.")
            elif choice == "4":
                claim_id = int(_ask("  Claim id to mark paid: "))
                svc.mark_paid(claim_id, actor=member["code"])
                print(f"  OK: claim #{claim_id} is now {PAID}.")
            elif choice == "5":
                _print_budget(svc)
            elif choice == "6":
                claim_id = int(_ask("  Claim id: "))
                for row in svc.audit_trail(claim_id):
                    print(f"  {row['at']}  #{row['claim_id']}  "
                          f"{row['old_status'] or '-'} -> {row['new_status']}  "
                          f"by {row['actor']}  ({row['note']})")
            elif choice == "7":
                return
            else:
                print("  Please choose 1-7.")
        except ValueError:
            print("  Claim id must be a number.")
        except ReimbursementError as exc:
            print(f"  {exc}")


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="Student society reimbursement tracker")
    parser.add_argument("--db", default=DEFAULT_DB, help="path to the SQLite database file")
    args = parser.parse_args(argv)

    svc = ReimbursementService(args.db)
    print("Student Society Reimbursement Tracker")
    print(f"Database: {os.path.abspath(args.db)}")
    print(f"Semester budget: {format_hkd(BUDGET_CENTS)}")
    print("\nMock logins: M001 / M002 / M003 (members), T001 (treasurer)")
    try:
        while True:
            print("\n=== Log in ===")
            code = _ask("Member code (or Q to quit): ")
            if code.upper() in ("Q", "QUIT", "EXIT", ""):
                print("Bye.")
                return 0
            try:
                member = svc.get_member(code)
            except NotFound as exc:
                print(f"  {exc}")
                continue
            if member["role"] == "treasurer":
                _treasurer_menu(svc, member)
            else:
                _member_menu(svc, member)
    except (EOFError, KeyboardInterrupt):
        print("\nBye.")
        return 0
    finally:
        svc.close()


if __name__ == "__main__":
    sys.exit(main())
