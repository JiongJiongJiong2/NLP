#!/usr/bin/env python3
"""
Student Society Reimbursement App
=================================

A small, offline, single-file reimbursement tracker for a student society.

* Python 3 standard library only (no installs, no network, no external services).
* All records live in one local JSON file and are reloaded on every start.
* Semester budget is fixed at HKD 5,000.00.

Run `python3 reimbursement.py` for the interactive menu, or use the
sub-commands (`python3 reimbursement.py --help`) for scripted use.

See README.md for instructions and EVIDENCE.md for the recorded self-check.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import date, datetime
from decimal import Decimal, InvalidOperation

# --------------------------------------------------------------------------
# Fixed configuration
# --------------------------------------------------------------------------

BUDGET_CENTS = 500_000  # HKD 5,000.00 semester budget (money is kept in cents)
MAX_WAITING_CLAIMS = 3  # rule 2: at most three claims waiting per member

STATUSES = ("waiting", "approved", "rejected", "paid")
COMMITTED_STATUSES = ("approved", "paid")  # rule 4: committed = approved + paid

SUGGESTED_CATEGORIES = (
    "Printing",
    "Transport",
    "Refreshments",
    "Stationery",
    "Venue",
    "Equipment",
    "Other",
)

DEFAULT_DATA_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "reimbursement_data.json"
)


# --------------------------------------------------------------------------
# Small helpers
# --------------------------------------------------------------------------


def _now() -> str:
    return datetime.now().isoformat(timespec="seconds")


def fmt_money(cents: int) -> str:
    """Format an integer number of cents as 'HKD 1,234.50'."""
    sign = "-" if cents < 0 else ""
    cents = abs(int(cents))
    return "%sHKD %s.%02d" % (sign, format(cents // 100, ","), cents % 100)


def parse_amount_cents(text) -> int:
    """Parse a user supplied HKD amount into integer cents, or raise ValueError."""
    raw = str(text).strip().replace(",", "")
    for prefix in ("HKD", "hkd", "$"):
        if raw.startswith(prefix):
            raw = raw[len(prefix):].strip()
    if not raw:
        raise ValueError("Amount is required (for example 120.50).")
    try:
        value = Decimal(raw)
    except InvalidOperation:
        raise ValueError("Amount %r is not a number (for example 120.50)." % (text,))
    if not value.is_finite():
        raise ValueError("Amount %r is not a number (for example 120.50)." % (text,))
    if value <= 0:
        raise ValueError("Amount must be greater than zero.")
    try:
        if value != value.quantize(Decimal("0.01")):
            raise ValueError("Amount may have at most 2 decimal places.")
        cents = int((value * 100).to_integral_value())
    except InvalidOperation:
        raise ValueError("Amount %r is not a usable number." % (text,))
    if cents > BUDGET_CENTS:
        raise ValueError(
            "Amount %s is larger than the whole semester budget (%s)."
            % (fmt_money(cents), fmt_money(BUDGET_CENTS))
        )
    return cents


def parse_expense_date(text) -> str:
    """Validate an ISO date (YYYY-MM-DD) and return it normalised."""
    raw = str(text).strip()
    if not raw:
        raise ValueError("Expense date is required (YYYY-MM-DD).")
    try:
        parsed = date.fromisoformat(raw)
    except ValueError:
        raise ValueError(
            "Expense date %r is not a valid date. Use YYYY-MM-DD, e.g. 2026-09-08."
            % (text,)
        )
    return parsed.isoformat()


def parse_category(text) -> str:
    raw = str(text).strip()
    if not raw:
        raise ValueError(
            "Category is required. Suggested: %s." % ", ".join(SUGGESTED_CATEGORIES)
        )
    if len(raw) > 40:
        raise ValueError("Category must be 40 characters or fewer.")
    return raw


def parse_purpose(text) -> str:
    raw = " ".join(str(text).split())
    if not raw:
        raise ValueError("A short purpose is required.")
    if len(raw) > 80:
        raise ValueError("Purpose must be 80 characters or fewer.")
    return raw


# --------------------------------------------------------------------------
# Data access
# --------------------------------------------------------------------------


def seed_data() -> dict:
    """Fresh database with clearly labelled mock members and mock claims."""
    now = _now()

    def claim(cid, member, cents, category, when, purpose, status, note=""):
        return {
            "id": cid,
            "member_id": member,
            "amount_cents": cents,
            "category": category,
            "expense_date": when,
            "purpose": purpose,
            "status": status,
            "created_at": now,
            "history": [
                {
                    "at": now,
                    "action": "seeded as %s" % status,
                    "by": "seed",
                    "note": note,
                }
            ],
        }

    return {
        "version": 1,
        "semester": "Mock Semester A 2026",
        "budget_cents": BUDGET_CENTS,
        "next_claim_id": 8,
        "members": [
            {"id": "M1", "name": "Mock Member Alice Chan", "role": "member"},
            {"id": "M2", "name": "Mock Member Ben Lee", "role": "member"},
            {"id": "M3", "name": "Mock Member Chloe Wong", "role": "member"},
            {"id": "TREASURER", "name": "Mock Treasurer Dana Ip", "role": "treasurer"},
        ],
        "claims": [
            claim("C1", "M1", 12_000, "Printing", "2026-09-08",
                  "Print 60 event posters", "waiting"),
            claim("C2", "M1", 30_000, "Transport", "2026-09-05",
                  "Van hire for outreach visit", "approved"),
            claim("C3", "M2", 25_000, "Refreshments", "2026-09-02",
                  "Drinks for welcome night", "paid"),
            claim("C4", "M2", 480_000, "Venue", "2026-09-10",
                  "Venue deposit for semester-end dinner", "waiting",
                  "mock over-budget claim: approving it would exceed HKD 5,000"),
            claim("C5", "M3", 9_000, "Stationery", "2026-09-09",
                  "Folders and markers", "waiting"),
            claim("C6", "M3", 20_000, "Transport", "2026-08-30",
                  "Taxi to supplier", "rejected",
                  "mock rejected claim: not a society expense"),
            claim("C7", "M3", 6_000, "Printing", "2026-09-11",
                  "Name badges", "waiting"),
        ],
    }


def _check_data(data) -> None:
    if not isinstance(data, dict):
        raise ValueError("data file is not a JSON object")
    for key in ("budget_cents", "members", "claims", "next_claim_id"):
        if key not in data:
            raise ValueError("data file is missing key %r" % (key,))
    if not isinstance(data["members"], list) or not isinstance(data["claims"], list):
        raise ValueError("data file 'members' and 'claims' must be lists")
    for c in data["claims"]:
        if c.get("status") not in STATUSES:
            raise ValueError("claim %r has unknown status %r" % (c.get("id"), c.get("status")))


class Store:
    """Loads and saves the whole database as one JSON file."""

    def __init__(self, path: str):
        self.path = path
        self.data = None

    def load(self) -> dict:
        if not os.path.exists(self.path):
            self.data = seed_data()
            self.save()
            return self.data
        with open(self.path, "r", encoding="utf-8") as fh:
            try:
                self.data = json.load(fh)
            except json.JSONDecodeError as exc:
                raise ValueError("data file %s is not valid JSON: %s" % (self.path, exc))
        _check_data(self.data)
        return self.data

    def save(self) -> None:
        directory = os.path.dirname(os.path.abspath(self.path)) or "."
        os.makedirs(directory, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=directory, prefix=".reimb-", suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(self.data, fh, indent=2, ensure_ascii=False)
                fh.write("\n")
            os.replace(tmp, self.path)  # atomic replace: no half-written data file
        except BaseException:
            if os.path.exists(tmp):
                os.unlink(tmp)
            raise


def get_member(data: dict, member_id: str):
    wanted = str(member_id).strip().upper()
    for member in data["members"]:
        if member["id"].upper() == wanted:
            return member
    return None


def find_claim(data: dict, claim_id: str):
    wanted = str(claim_id).strip().upper()
    for claim in data["claims"]:
        if claim["id"].upper() == wanted:
            return claim
    return None


def member_claims(data: dict, member_id: str) -> list:
    """Rule 1: a member only ever sees their own claims."""
    wanted = str(member_id).strip().upper()
    return [c for c in data["claims"] if c["member_id"].upper() == wanted]


def waiting_claims(data: dict, member_id: str) -> list:
    return [c for c in member_claims(data, member_id) if c["status"] == "waiting"]


def committed_cents(data: dict) -> int:
    """Rule 4: committed total = approved + paid."""
    return sum(c["amount_cents"] for c in data["claims"] if c["status"] in COMMITTED_STATUSES)


def remaining_cents(data: dict) -> int:
    return data["budget_cents"] - committed_cents(data)


def _log(claim: dict, action: str, by: str, note: str = "") -> None:
    claim.setdefault("history", []).append(
        {"at": _now(), "action": action, "by": by, "note": note}
    )


# --------------------------------------------------------------------------
# Rule 1 + 2: member submission
# --------------------------------------------------------------------------


def submit_claim(data, member_id, amount, category, expense_date, purpose):
    """Validate and record a new claim. Returns (ok, message, claim_or_None)."""
    member = get_member(data, member_id)
    if member is None:
        return False, "Refused: unknown member %r." % (member_id,), None
    if member["role"] != "member":
        return False, (
            "Refused: %s is the treasurer account and cannot submit claims."
            % member["id"]
        ), None

    try:
        cents = parse_amount_cents(amount)
        category = parse_category(category)
        expense_date = parse_expense_date(expense_date)
        purpose = parse_purpose(purpose)
    except ValueError as exc:
        return False, "Refused: %s" % exc, None

    # Rule 2: at most three claims waiting for a decision.
    waiting = waiting_claims(data, member["id"])
    if len(waiting) >= MAX_WAITING_CLAIMS:
        ids = ", ".join(c["id"] for c in waiting)
        return False, (
            "Refused: %s already has %d claims waiting for a decision (limit is %d: %s). "
            "The treasurer must approve or reject one of them before another claim "
            "can be submitted." % (member["name"], len(waiting), MAX_WAITING_CLAIMS, ids)
        ), None

    claim = {
        "id": "C%d" % data["next_claim_id"],
        "member_id": member["id"],
        "amount_cents": cents,
        "category": category,
        "expense_date": expense_date,
        "purpose": purpose,
        "status": "waiting",
        "created_at": _now(),
        "history": [],
    }
    _log(claim, "submitted", member["id"])
    data["next_claim_id"] += 1
    data["claims"].append(claim)
    return True, (
        "Submitted claim %s for %s (%s, %s) - status: WAITING for the treasurer. "
        "%s now has %d of %d waiting claims."
        % (claim["id"], fmt_money(cents), category, expense_date,
           member["name"], len(waiting) + 1, MAX_WAITING_CLAIMS)
    ), claim


# --------------------------------------------------------------------------
# Rule 3 + 4: treasurer transitions
# --------------------------------------------------------------------------


def approve_claim(data, claim_id, by="TREASURER"):
    claim = find_claim(data, claim_id)
    if claim is None:
        return False, "Refused: no claim with id %r." % (claim_id,)
    cid, status = claim["id"], claim["status"]

    if status == "paid":
        return False, (
            "Refused: claim %s is already PAID. Paid claims are final and cannot be "
            "approved again." % cid
        )
    if status == "approved":
        return False, (
            "Refused: claim %s is already APPROVED and only needs to be marked as paid."
            % cid
        )
    if status == "rejected":
        return False, (
            "Refused: claim %s was REJECTED and cannot be approved." % cid
        )

    # status == "waiting" -> rule 4 budget guard
    amount = claim["amount_cents"]
    new_total = committed_cents(data) + amount
    budget = data["budget_cents"]
    if new_total > budget:
        return False, (
            "WARNING: approving claim %s (%s) would make the committed total "
            "(approved + paid) %s, which exceeds the %s semester budget by %s. "
            "Claim %s stays WAITING - nothing was approved. Reject it, or ask the "
            "member to claim a smaller amount."
            % (cid, fmt_money(amount), fmt_money(new_total), fmt_money(budget),
               fmt_money(new_total - budget), cid)
        )

    claim["status"] = "approved"
    _log(claim, "approved", by)
    return True, (
        "Approved claim %s for %s. Committed total is now %s of %s; remaining budget %s."
        % (cid, fmt_money(amount), fmt_money(new_total), fmt_money(budget),
           fmt_money(budget - new_total))
    )


def reject_claim(data, claim_id, reason="", by="TREASURER"):
    claim = find_claim(data, claim_id)
    if claim is None:
        return False, "Refused: no claim with id %r." % (claim_id,)
    cid, status = claim["id"], claim["status"]

    if status == "paid":
        return False, "Refused: claim %s is already PAID and cannot be rejected." % cid
    if status == "rejected":
        return False, "Refused: claim %s is already REJECTED." % cid
    if status == "approved":
        return False, (
            "Refused: claim %s is already APPROVED; only waiting claims can be rejected."
            % cid
        )

    claim["status"] = "rejected"
    _log(claim, "rejected", by, reason)
    return True, "Rejected claim %s for %s.%s" % (
        cid,
        fmt_money(claim["amount_cents"]),
        (" Reason: %s" % reason) if reason else "",
    )


def pay_claim(data, claim_id, by="TREASURER"):
    claim = find_claim(data, claim_id)
    if claim is None:
        return False, "Refused: no claim with id %r." % (claim_id,)
    cid, status = claim["id"], claim["status"]

    if status == "paid":
        return False, (
            "Refused: claim %s is already PAID. Paid claims are final and cannot be "
            "paid again." % cid
        )
    if status == "waiting":
        return False, (
            "Refused: claim %s is still WAITING; approve it before marking it as paid."
            % cid
        )
    if status == "rejected":
        return False, "Refused: claim %s was REJECTED and cannot be paid." % cid

    claim["status"] = "paid"
    _log(claim, "paid", by)
    return True, (
        "Marked claim %s (%s) as PAID. Committed total stays %s of %s; remaining budget %s."
        % (cid, fmt_money(claim["amount_cents"]), fmt_money(committed_cents(data)),
           fmt_money(data["budget_cents"]), fmt_money(remaining_cents(data)))
    )


# --------------------------------------------------------------------------
# Printing
# --------------------------------------------------------------------------


def print_claims(data, member_id=None, status=None, title=None) -> None:
    claims = data["claims"] if member_id is None else member_claims(data, member_id)
    if status:
        claims = [c for c in claims if c["status"] == status]
    if title:
        print(title)
    if not claims:
        print("  (no claims)")
        return
    print("  %-4s %-6s %-14s %-12s %-10s %-10s %s"
          % ("ID", "MEMBER", "AMOUNT", "CATEGORY", "DATE", "STATUS", "PURPOSE"))
    for c in claims:
        print("  %-4s %-6s %-14s %-12s %-10s %-10s %s"
              % (c["id"], c["member_id"], fmt_money(c["amount_cents"]),
                 c["category"][:12], c["expense_date"], c["status"], c["purpose"]))


def print_budget(data) -> None:
    committed = committed_cents(data)
    budget = data["budget_cents"]
    print("Budget summary (%s)" % data.get("semester", "semester"))
    print("  Semester budget : %s" % fmt_money(budget))
    print("  Committed       : %s  (approved + paid)" % fmt_money(committed))
    print("  Remaining       : %s" % fmt_money(budget - committed))
    waiting = [c for c in data["claims"] if c["status"] == "waiting"]
    print("  Waiting claims  : %d (%s)"
          % (len(waiting), fmt_money(sum(c["amount_cents"] for c in waiting))))


def print_members(data) -> None:
    print("Mock accounts (all data is mock data for demonstration):")
    for m in data["members"]:
        print("  %-10s %-28s %s" % (m["id"], m["name"], m["role"]))


# --------------------------------------------------------------------------
# Interactive mode
# --------------------------------------------------------------------------


def _ask(prompt: str) -> str:
    return input(prompt).strip()


def _interactive_submit(store: Store, member: dict) -> None:
    data = store.data
    print("\nNew claim for %s (%s)" % (member["name"], member["id"]))
    print("  Suggested categories: %s" % ", ".join(SUGGESTED_CATEGORIES))
    try:
        amount = _ask("  Amount in HKD (e.g. 120.50): ")
        category = _ask("  Category: ")
        expense_date = _ask("  Expense date YYYY-MM-DD: ")
        purpose = _ask("  Short purpose: ")
    except (EOFError, KeyboardInterrupt):
        print("\n(cancelled)")
        return
    ok, message, _claim = submit_claim(
        data, member["id"], amount, category, expense_date, purpose
    )
    print(("OK: " if ok else "") + message)
    if ok:
        store.save()


def member_menu(store: Store, member: dict) -> None:
    while True:
        print("\n--- %s (%s) ---" % (member["name"], member["id"]))
        print("  1) Submit a claim")
        print("  2) My claims and their status")
        print("  0) Log out")
        try:
            choice = _ask("Choose: ")
        except (EOFError, KeyboardInterrupt):
            print()
            return
        if choice == "1":
            _interactive_submit(store, member)
        elif choice == "2":
            print_claims(store.data, member_id=member["id"],
                         title="Your claims (only your own claims are shown):")
        elif choice in ("0", "q", "quit"):
            return
        else:
            print("Please choose 1, 2 or 0.")


def treasurer_menu(store: Store, member: dict) -> None:
    while True:
        data = store.data
        print("\n--- %s (%s) ---" % (member["name"], member["id"]))
        print("  1) Claims waiting for a decision")
        print("  2) Approve a waiting claim")
        print("  3) Reject a waiting claim")
        print("  4) Mark an approved claim as paid")
        print("  5) Budget summary")
        print("  6) All claims")
        print("  0) Log out")
        try:
            choice = _ask("Choose: ")
        except (EOFError, KeyboardInterrupt):
            print()
            return
        if choice == "1":
            print_claims(data, status="waiting", title="Waiting claims:")
            print_budget(data)
        elif choice in ("2", "3", "4"):
            try:
                cid = _ask("  Claim id (e.g. C1): ")
                reason = _ask("  Reason (optional): ") if choice == "3" else ""
            except (EOFError, KeyboardInterrupt):
                print("\n(cancelled)")
                continue
            if choice == "2":
                ok, message = approve_claim(data, cid, by=member["id"])
            elif choice == "3":
                ok, message = reject_claim(data, cid, reason, by=member["id"])
            else:
                ok, message = pay_claim(data, cid, by=member["id"])
            print(("OK: " if ok else "") + message)
            if ok:
                store.save()
        elif choice == "5":
            print_budget(data)
        elif choice == "6":
            print_claims(data, title="All claims:")
        elif choice in ("0", "q", "quit"):
            return
        else:
            print("Please choose 1-6 or 0.")


def interactive(store: Store) -> int:
    data = store.data
    print("=" * 72)
    print("Student Society Reimbursement App - offline, local JSON storage")
    print("Semester budget: %s   Data file: %s"
          % (fmt_money(data["budget_cents"]), store.path))
    print("=" * 72)
    while True:
        print()
        print_members(data)
        try:
            who = _ask("\nLog in as (M1 / M2 / M3 / TREASURER, q to quit): ")
        except (EOFError, KeyboardInterrupt):
            print("\nBye.")
            return 0
        if who.lower() in ("q", "quit", "exit"):
            print("Bye.")
            return 0
        member = get_member(data, who)
        if member is None:
            print("Unknown account %r. Try M1, M2, M3 or TREASURER." % (who,))
            continue
        if member["role"] == "treasurer":
            treasurer_menu(store, member)
        else:
            member_menu(store, member)


# --------------------------------------------------------------------------
# Command line mode
# --------------------------------------------------------------------------


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="reimbursement.py",
        description="Offline student society reimbursement app (HKD 5,000 semester budget).",
    )
    parser.add_argument("--data", default=DEFAULT_DATA_FILE,
                        help="path to the JSON data file (default: %(default)s)")
    sub = parser.add_subparsers(dest="command")

    sub.add_parser("members", help="list mock members and the treasurer account")
    sub.add_parser("claims", help="list every claim (treasurer view)")
    sub.add_parser("queue", help="list claims waiting for a decision")
    sub.add_parser("budget", help="show budget, committed total and remaining")

    p = sub.add_parser("submit", help="submit a claim for a member")
    p.add_argument("--member", required=True)
    p.add_argument("--amount", required=True, help="amount in HKD, e.g. 120.50")
    p.add_argument("--category", required=True)
    p.add_argument("--date", required=True, help="expense date YYYY-MM-DD")
    p.add_argument("--purpose", required=True)

    p = sub.add_parser("my-claims", help="show one member's own claims")
    p.add_argument("--member", required=True)

    p = sub.add_parser("approve", help="approve a waiting claim")
    p.add_argument("claim")

    p = sub.add_parser("reject", help="reject a waiting claim")
    p.add_argument("claim")
    p.add_argument("--reason", default="")

    p = sub.add_parser("pay", help="mark an approved claim as paid")
    p.add_argument("claim")

    p = sub.add_parser("reset", help="delete the data file and re-seed mock data")
    p.add_argument("--yes", action="store_true", help="confirm the reset")

    return parser


def run_command(store: Store, args) -> int:
    data = store.data
    cmd = args.command

    if cmd == "members":
        print_members(data)
        return 0
    if cmd == "claims":
        print_claims(data, title="All claims:")
        return 0
    if cmd == "queue":
        print_claims(data, status="waiting", title="Waiting claims:")
        print_budget(data)
        return 0
    if cmd == "budget":
        print_budget(data)
        return 0
    if cmd == "my-claims":
        member = get_member(data, args.member)
        if member is None:
            print("Refused: unknown member %r." % (args.member,))
            return 1
        print_claims(data, member_id=member["id"],
                     title="Claims for %s (%s) - only their own claims:"
                           % (member["name"], member["id"]))
        return 0
    if cmd == "submit":
        ok, message, _claim = submit_claim(
            data, args.member, args.amount, args.category, args.date, args.purpose
        )
        print(("OK: " if ok else "") + message)
        if ok:
            store.save()
        return 0 if ok else 1
    if cmd == "approve":
        ok, message = approve_claim(data, args.claim)
        print(("OK: " if ok else "") + message)
        if ok:
            store.save()
        return 0 if ok else 1
    if cmd == "reject":
        ok, message = reject_claim(data, args.claim, args.reason)
        print(("OK: " if ok else "") + message)
        if ok:
            store.save()
        return 0 if ok else 1
    if cmd == "pay":
        ok, message = pay_claim(data, args.claim)
        print(("OK: " if ok else "") + message)
        if ok:
            store.save()
        return 0 if ok else 1
    if cmd == "reset":
        if not args.yes:
            print("Refused: reset deletes %s. Re-run with --yes to confirm." % store.path)
            return 1
        if os.path.exists(store.path):
            os.unlink(store.path)
        store.data = seed_data()
        store.save()
        print("Reset: %s now holds fresh mock data." % store.path)
        return 0

    print("No command given; starting interactive mode.")
    return interactive(store)


def main(argv=None) -> int:
    args = build_parser().parse_args(argv)
    store = Store(args.data)
    try:
        store.load()
    except (OSError, ValueError) as exc:
        print("Error: could not load data file: %s" % exc, file=sys.stderr)
        return 2
    if args.command is None:
        return interactive(store)
    return run_command(store, args)


if __name__ == "__main__":
    sys.exit(main())
