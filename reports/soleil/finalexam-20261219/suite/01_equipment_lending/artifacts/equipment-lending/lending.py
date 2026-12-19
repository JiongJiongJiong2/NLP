#!/usr/bin/env python3
"""Simple offline equipment lending app for a student society.

Standard library only, no network access. All state lives in one local JSON
file that is reloaded on start, so loans, returns and maintenance survive a
restart.

Run:  python3 lending.py
      python3 lending.py --data /path/to/equipment.json
"""

import json
import os
import shutil
import sys
from datetime import date, datetime, timedelta

LOAN_DAYS = 7          # every loan is exactly 7 days
MAX_HELD = 2           # a member may hold at most 2 items at a time

AVAILABLE = "available"
ON_LOAN = "on loan"
MAINTENANCE = "under maintenance"
STATUSES = (AVAILABLE, ON_LOAN, MAINTENANCE)

DEFAULT_DATA_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "data", "equipment.json"
)

# Ten clearly labelled mock items. One starts under maintenance so the
# status variety is visible from the first run.
SEED_ITEMS = [
    {"id": "CAM-01", "name": "Canon EOS 250D DSLR camera", "category": "Camera", "status": AVAILABLE},
    {"id": "CAM-02", "name": "Sony ZV-1 vlogging camera", "category": "Camera", "status": AVAILABLE},
    {"id": "CAM-03", "name": "GoPro Hero 11 action camera", "category": "Camera", "status": MAINTENANCE},
    {"id": "MIC-01", "name": "Rode Wireless GO II microphone set", "category": "Microphone", "status": AVAILABLE},
    {"id": "MIC-02", "name": "Shure SM58 vocal microphone", "category": "Microphone", "status": AVAILABLE},
    {"id": "MIC-03", "name": "Zoom H5 audio recorder", "category": "Microphone", "status": AVAILABLE},
    {"id": "PRJ-01", "name": "Epson EB-X51 projector", "category": "Projector", "status": AVAILABLE},
    {"id": "PRJ-02", "name": "BenQ MH733 projector", "category": "Projector", "status": AVAILABLE},
    {"id": "LGT-01", "name": "Neewer LED panel light kit", "category": "Lighting", "status": AVAILABLE},
    {"id": "TRP-01", "name": "Manfrotto Befree tripod", "category": "Tripod", "status": AVAILABLE},
]


# --------------------------------------------------------------------------
# State: load / save
# --------------------------------------------------------------------------

def new_state():
    """Fresh state with the mock items and no loans."""
    return {"items": [dict(item) for item in SEED_ITEMS], "loans": []}


def parse_date(text):
    """Parse an ISO date string (YYYY-MM-DD). Raises ValueError if invalid."""
    return datetime.strptime(text, "%Y-%m-%d").date()


def _validate(raw):
    """Check the shape of loaded JSON; raise ValueError if it is unusable."""
    if not isinstance(raw, dict):
        raise ValueError("top level is not a JSON object")
    items = raw.get("items")
    loans = raw.get("loans", [])
    if not isinstance(items, list) or not isinstance(loans, list):
        raise ValueError("'items' and 'loans' must be lists")

    seen = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("an item is not a JSON object")
        for key in ("id", "name", "category", "status"):
            value = item.get(key)
            if not isinstance(value, str) or not value.strip():
                raise ValueError("an item is missing '%s'" % key)
        if item["status"] not in STATUSES:
            raise ValueError("unknown status %r" % item["status"])
        if item["id"] in seen:
            raise ValueError("duplicate item id %r" % item["id"])
        seen.add(item["id"])

    for loan in loans:
        if not isinstance(loan, dict):
            raise ValueError("a loan is not a JSON object")
        for key in ("item_id", "borrower", "borrow_date", "due_date"):
            value = loan.get(key)
            if not isinstance(value, str) or not value.strip():
                raise ValueError("a loan is missing '%s'" % key)
        parse_date(loan["borrow_date"])
        parse_date(loan["due_date"])
        if loan["item_id"] not in seen:
            raise ValueError("a loan refers to unknown item %r" % loan["item_id"])

    return {"items": items, "loans": loans}


def save_state(state, path=DEFAULT_DATA_FILE):
    """Write state atomically so a crash cannot leave a half-written file."""
    folder = os.path.dirname(os.path.abspath(path))
    os.makedirs(folder, exist_ok=True)
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as handle:
        json.dump(state, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    os.replace(tmp, path)


def load_state(path=DEFAULT_DATA_FILE):
    """Load state from `path`.

    Returns (state, notice). A missing file is seeded; a corrupt file is
    backed up and replaced with fresh mock data. `notice` is None when the
    file loaded cleanly.
    """
    if not os.path.exists(path):
        state = new_state()
        save_state(state, path)
        return state, "No data file at %s - created it with %d mock items." % (
            path, len(state["items"]))

    try:
        with open(path, "r", encoding="utf-8") as handle:
            raw = json.load(handle)
        return _validate(raw), None
    except (ValueError, OSError, TypeError) as exc:
        backup = None
        try:
            backup = path + ".corrupt-" + datetime.now().strftime("%Y%m%d-%H%M%S")
            shutil.copyfile(path, backup)
        except OSError:
            backup = None
        state = new_state()
        save_state(state, path)
        notice = "Data file %s could not be read (%s)." % (path, exc)
        if backup:
            notice += " Saved a copy as %s and started from fresh mock data." % backup
        else:
            notice += " Started from fresh mock data."
        return state, notice


# --------------------------------------------------------------------------
# Lookups
# --------------------------------------------------------------------------

def find_item(state, item_id):
    """Find an item by ID (case-insensitive). Returns the dict or None."""
    key = (item_id or "").strip().upper()
    for item in state["items"]:
        if item["id"].upper() == key:
            return item
    return None


def available_items(state):
    """Items a member may borrow right now."""
    return [item for item in state["items"] if item["status"] == AVAILABLE]


def loans_of(state, member):
    """Outstanding loans held by one member (name match is case-insensitive)."""
    key = (member or "").strip().lower()
    return [loan for loan in state["loans"]
            if loan["borrower"].strip().lower() == key]


def loan_for_item(state, item_id):
    """The outstanding loan for an item, or None."""
    item = find_item(state, item_id)
    if item is None:
        return None
    for loan in state["loans"]:
        if loan["item_id"] == item["id"]:
            return loan
    return None


def is_overdue(loan, today=None):
    """True when the due date is before today."""
    today = today or date.today()
    return parse_date(loan["due_date"]) < today


# --------------------------------------------------------------------------
# Rules
# --------------------------------------------------------------------------

def borrow_item(state, item_id, member, today=None):
    """Borrow an available item for LOAN_DAYS days.

    Returns (ok, message). State is only changed when ok is True.
    """
    today = today or date.today()
    member = (member or "").strip()
    if not member:
        return False, "A member name is required."

    item = find_item(state, item_id)
    if item is None:
        return False, "No item with ID %r." % item_id

    if item["status"] == MAINTENANCE:
        return False, "%s (%s) is under maintenance and cannot be borrowed." % (
            item["name"], item["id"])
    if item["status"] == ON_LOAN:
        loan = loan_for_item(state, item["id"])
        holder = loan["borrower"] if loan else "another member"
        return False, "%s (%s) is already on loan to %s." % (
            item["name"], item["id"], holder)

    held = loans_of(state, member)
    if len(held) >= MAX_HELD:
        return False, (
            "%s already holds %d items, which is the maximum of %d (%s). "
            "Return one before borrowing another."
        ) % (member, len(held), MAX_HELD,
             ", ".join(loan["item_id"] for loan in held))

    due = today + timedelta(days=LOAN_DAYS)
    state["loans"].append({
        "item_id": item["id"],
        "borrower": member,
        "borrow_date": today.isoformat(),
        "due_date": due.isoformat(),
    })
    item["status"] = ON_LOAN
    return True, "Borrowed %s (%s) for %d days. Due back %s." % (
        item["name"], item["id"], LOAN_DAYS, due.isoformat())


def return_item(state, item_id, today=None):
    """Record a return: the loan is closed and the item becomes available."""
    today = today or date.today()
    item = find_item(state, item_id)
    if item is None:
        return False, "No item with ID %r." % item_id

    loan = loan_for_item(state, item["id"])
    if loan is None:
        return False, "%s (%s) is not on loan, so there is nothing to return." % (
            item["name"], item["id"])

    state["loans"].remove(loan)
    item["status"] = AVAILABLE
    late = ""
    if is_overdue(loan, today):
        late = " (returned late; it was due %s)" % loan["due_date"]
    return True, "Returned %s (%s) from %s%s. The item is available again." % (
        item["name"], item["id"], loan["borrower"], late)


def set_maintenance(state, item_id, under_maintenance=True):
    """Mark an item under maintenance, or clear that mark."""
    item = find_item(state, item_id)
    if item is None:
        return False, "No item with ID %r." % item_id

    if under_maintenance:
        if item["status"] == ON_LOAN:
            loan = loan_for_item(state, item["id"])
            holder = loan["borrower"] if loan else "a member"
            return False, (
                "%s (%s) is on loan to %s. Record the return before marking it "
                "under maintenance." % (item["name"], item["id"], holder))
        if item["status"] == MAINTENANCE:
            return False, "%s (%s) is already under maintenance." % (
                item["name"], item["id"])
        item["status"] = MAINTENANCE
        return True, "%s (%s) is now under maintenance and cannot be borrowed." % (
            item["name"], item["id"])

    if item["status"] != MAINTENANCE:
        return False, "%s (%s) is not under maintenance." % (item["name"], item["id"])
    item["status"] = AVAILABLE
    return True, "%s (%s) is available again." % (item["name"], item["id"])


# --------------------------------------------------------------------------
# Display helpers
# --------------------------------------------------------------------------

def format_items(items):
    if not items:
        return "  (none)"
    lines = ["  %-8s %-38s %-12s %s" % ("ID", "ITEM", "CATEGORY", "STATUS")]
    for item in items:
        lines.append("  %-8s %-38s %-12s %s" % (
            item["id"], item["name"], item["category"], item["status"]))
    return "\n".join(lines)


def format_loans(state, today=None, loans=None):
    """Table of outstanding loans, with overdue ones flagged."""
    today = today or date.today()
    loans = state["loans"] if loans is None else loans
    if not loans:
        return "  (no outstanding loans)"
    lines = ["  %-8s %-34s %-12s %-11s %-11s %s" % (
        "ID", "ITEM", "BORROWER", "BORROWED", "DUE", "STATE")]
    for loan in sorted(loans, key=lambda row: row["due_date"]):
        item = find_item(state, loan["item_id"])
        name = item["name"] if item else "(unknown item)"
        flag = "OVERDUE" if is_overdue(loan, today) else "on time"
        lines.append("  %-8s %-34s %-12s %-11s %-11s %s" % (
            loan["item_id"], name, loan["borrower"],
            loan["borrow_date"], loan["due_date"], flag))
    return "\n".join(lines)


# --------------------------------------------------------------------------
# Menu-driven CLI
# --------------------------------------------------------------------------

def ask(prompt):
    """input() that returns None on Ctrl-C / Ctrl-D instead of crashing."""
    try:
        return input(prompt)
    except (EOFError, KeyboardInterrupt):
        print()
        return None


def member_menu(state, path, member):
    while True:
        print("\nMember: %s" % member)
        print("  1) List available items")
        print("  2) Borrow an item (7 days)")
        print("  3) My current loans")
        print("  4) Back to main menu")
        choice = ask("Choose 1-4: ")
        if choice is None or choice.strip() == "4":
            return
        choice = choice.strip()

        if choice == "1":
            items = available_items(state)
            print("\nAvailable items (%d):" % len(items))
            print(format_items(items))
        elif choice == "2":
            items = available_items(state)
            print("\nAvailable items (%d):" % len(items))
            print(format_items(items))
            item_id = ask("Item ID to borrow (blank to cancel): ")
            if item_id is None:
                return
            if not item_id.strip():
                continue
            ok, message = borrow_item(state, item_id, member)
            if ok:
                save_state(state, path)
            print(("OK: " if ok else "REFUSED: ") + message)
        elif choice == "3":
            mine = loans_of(state, member)
            print("\nYour outstanding loans (%d of max %d):" % (len(mine), MAX_HELD))
            print(format_loans(state, loans=mine))
        else:
            print("Please enter 1, 2, 3 or 4.")


def manager_menu(state, path):
    while True:
        print("\nManager")
        print("  1) List outstanding loans (overdue flagged)")
        print("  2) Record a return")
        print("  3) Mark an item under maintenance")
        print("  4) Clear maintenance (make available again)")
        print("  5) List all items")
        print("  6) Back to main menu")
        choice = ask("Choose 1-6: ")
        if choice is None or choice.strip() == "6":
            return
        choice = choice.strip()

        if choice == "1":
            print("\nOutstanding loans (%d):" % len(state["loans"]))
            print(format_loans(state))
        elif choice == "2":
            print("\nOutstanding loans (%d):" % len(state["loans"]))
            print(format_loans(state))
            item_id = ask("Item ID being returned (blank to cancel): ")
            if item_id is None:
                return
            if not item_id.strip():
                continue
            ok, message = return_item(state, item_id)
            if ok:
                save_state(state, path)
            print(("OK: " if ok else "REFUSED: ") + message)
        elif choice == "3":
            print("\nAll items:")
            print(format_items(state["items"]))
            item_id = ask("Item ID to mark under maintenance (blank to cancel): ")
            if item_id is None:
                return
            if not item_id.strip():
                continue
            ok, message = set_maintenance(state, item_id, True)
            if ok:
                save_state(state, path)
            print(("OK: " if ok else "REFUSED: ") + message)
        elif choice == "4":
            print("\nAll items:")
            print(format_items(state["items"]))
            item_id = ask("Item ID to make available again (blank to cancel): ")
            if item_id is None:
                return
            if not item_id.strip():
                continue
            ok, message = set_maintenance(state, item_id, False)
            if ok:
                save_state(state, path)
            print(("OK: " if ok else "REFUSED: ") + message)
        elif choice == "5":
            print("\nAll items (%d):" % len(state["items"]))
            print(format_items(state["items"]))
        else:
            print("Please enter 1-6.")


def main(argv=None):
    argv = list(sys.argv[1:] if argv is None else argv)
    path = os.environ.get("LENDING_DATA_FILE", DEFAULT_DATA_FILE)
    if "--data" in argv:
        index = argv.index("--data")
        if index + 1 >= len(argv):
            print("Usage: python3 lending.py [--data PATH]")
            return 2
        path = argv[index + 1]

    state, notice = load_state(path)
    if notice:
        print("Note: " + notice)
    print("Equipment Lending - data file: %s" % path)

    while True:
        print("\nMain menu")
        print("  1) Member")
        print("  2) Manager")
        print("  3) Quit")
        choice = ask("Choose 1-3: ")
        if choice is None or choice.strip() == "3":
            print("Bye.")
            return 0
        choice = choice.strip()
        if choice == "1":
            name = ask("Your name: ")
            if name is None:
                print("Bye.")
                return 0
            if not name.strip():
                print("A name is required.")
                continue
            member_menu(state, path, name.strip())
        elif choice == "2":
            manager_menu(state, path)
        else:
            print("Please enter 1, 2 or 3.")


if __name__ == "__main__":
    sys.exit(main())
