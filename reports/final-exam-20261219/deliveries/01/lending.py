#!/usr/bin/env python3
"""Student Society Equipment Lending - a small offline CLI application.

Standard library only. No network access, no third-party packages.

Data is persisted as JSON in a single local file (default: ``lending_data.json``
next to this script). See README.md for usage and design notes.

Rules implemented:
  R1  A member can list available items and borrow an available item for 7 days
      (borrower, borrow date and due date are recorded).
  R2  A member may hold at most 2 items at a time; a third borrow is refused.
  R3  The manager can list outstanding loans (overdue ones flagged) and record
      returns (the item becomes available again).
  R4  The manager can mark an item as under maintenance; such items cannot be
      borrowed and the attempt is refused with a clear message.
"""

import argparse
import datetime as _dt
import json
import os
import sys

LOAN_DAYS = 7
MAX_ITEMS_PER_MEMBER = 2

STATUS_AVAILABLE = "available"
STATUS_ON_LOAN = "on loan"
STATUS_MAINTENANCE = "under maintenance"
ALL_STATUSES = (STATUS_AVAILABLE, STATUS_ON_LOAN, STATUS_MAINTENANCE)

DEFAULT_DATA_FILE = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "lending_data.json"
)

# Exactly 10 clearly labelled mock items. Nine start available; PRJ-02 starts
# under maintenance so that all three statuses are visible from a fresh seed.
SEED_ITEMS = [
    {"id": "CAM-01", "name": "Canon EOS 250D DSLR camera", "category": "Camera", "status": STATUS_AVAILABLE},
    {"id": "CAM-02", "name": "Sony ZV-1 vlogging camera", "category": "Camera", "status": STATUS_AVAILABLE},
    {"id": "MIC-01", "name": "Rode Wireless GO II mic kit", "category": "Microphone", "status": STATUS_AVAILABLE},
    {"id": "MIC-02", "name": "Shure SM58 vocal microphone", "category": "Microphone", "status": STATUS_AVAILABLE},
    {"id": "PRJ-01", "name": "Epson EB-X51 projector", "category": "Projector", "status": STATUS_AVAILABLE},
    {"id": "PRJ-02", "name": "BenQ MH733 projector", "category": "Projector", "status": STATUS_MAINTENANCE},
    {"id": "LGT-01", "name": "Godox SL-60W LED video light", "category": "Lighting", "status": STATUS_AVAILABLE},
    {"id": "TRP-01", "name": "Manfrotto Befree tripod", "category": "Tripod", "status": STATUS_AVAILABLE},
    {"id": "AUD-01", "name": "Zoom H5 audio recorder", "category": "Audio Recorder", "status": STATUS_AVAILABLE},
    {"id": "SCR-01", "name": "100-inch portable projector screen", "category": "Screen", "status": STATUS_AVAILABLE},
]


# --------------------------------------------------------------------------
# Persistence
# --------------------------------------------------------------------------

def seed_data():
    """Return a fresh in-memory database with the 10 mock items and no loans."""
    return {
        "version": 1,
        "items": [dict(item) for item in SEED_ITEMS],
        "loans": [],
    }


def save_data(path, data):
    """Write the database to ``path`` atomically (temp file + os.replace)."""
    directory = os.path.dirname(os.path.abspath(path))
    if directory and not os.path.isdir(directory):
        os.makedirs(directory, exist_ok=True)
    tmp_path = path + ".tmp"
    with open(tmp_path, "w", encoding="utf-8") as handle:
        json.dump(data, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    os.replace(tmp_path, path)


def load_data(path):
    """Load the database, creating it from the seed if it does not exist yet."""
    if not os.path.exists(path):
        data = seed_data()
        save_data(path, data)
        return data
    with open(path, "r", encoding="utf-8") as handle:
        data = json.load(handle)
    data.setdefault("items", [])
    data.setdefault("loans", [])
    return data


# --------------------------------------------------------------------------
# Date helpers
# --------------------------------------------------------------------------

def parse_date(text):
    """Parse an ISO date string (YYYY-MM-DD) into a date object."""
    return _dt.date.fromisoformat(text)


def resolve_today(today=None):
    """Return the reference 'today' as a date (override allowed for testing)."""
    return today if today is not None else _dt.date.today()


# --------------------------------------------------------------------------
# Lookups
# --------------------------------------------------------------------------

def find_item(data, item_id):
    """Find an item by ID (case-insensitive, surrounding spaces ignored)."""
    key = (item_id or "").strip().upper()
    if not key:
        return None
    for item in data["items"]:
        if item["id"].upper() == key:
            return item
    return None


def active_loan_for_item(data, item_id):
    """Return the open (not yet returned) loan for an item, or None."""
    for loan in data["loans"]:
        if loan["item_id"] == item_id and loan.get("returned_date") is None:
            return loan
    return None


def active_loans_for_member(data, member):
    """Return the list of open loans held by a member (case-insensitive)."""
    key = (member or "").strip().lower()
    return [
        loan
        for loan in data["loans"]
        if loan.get("returned_date") is None and loan["member"].strip().lower() == key
    ]


def available_items(data):
    """Return the items whose status is 'available'."""
    return [item for item in data["items"] if item["status"] == STATUS_AVAILABLE]


def outstanding_loans(data, today=None):
    """Return open loans, each annotated with 'overdue' and 'days_overdue'."""
    reference = resolve_today(today)
    rows = []
    for loan in data["loans"]:
        if loan.get("returned_date") is not None:
            continue
        due = parse_date(loan["due_date"])
        overdue = due < reference
        row = dict(loan)
        row["overdue"] = overdue
        row["days_overdue"] = (reference - due).days if overdue else 0
        rows.append(row)
    rows.sort(key=lambda row: (row["due_date"], row["item_id"]))
    return rows


# --------------------------------------------------------------------------
# Rule operations - each returns (ok: bool, message: str)
# --------------------------------------------------------------------------

def borrow_item(data, member, item_id, today=None):
    """R1 + R2 + R4: borrow an available item for LOAN_DAYS days."""
    member = (member or "").strip()
    if not member:
        return False, "A member name is required before borrowing."

    item = find_item(data, item_id)
    if item is None:
        return False, "No item with ID %r. Choose option 1 to list available items." % (item_id,)

    if item["status"] == STATUS_MAINTENANCE:
        return False, (
            "Item %s (%s) is under maintenance and cannot be borrowed."
            % (item["id"], item["name"])
        )

    if item["status"] == STATUS_ON_LOAN:
        loan = active_loan_for_item(data, item["id"])
        if loan is not None:
            return False, (
                "Item %s (%s) is already on loan to %s (due %s)."
                % (item["id"], item["name"], loan["member"], loan["due_date"])
            )
        return False, "Item %s (%s) is already on loan." % (item["id"], item["name"])

    held = active_loans_for_member(data, member)
    if len(held) >= MAX_ITEMS_PER_MEMBER:
        return False, (
            "%s already holds %d items, which is the maximum of %d. "
            "Return an item before borrowing another."
            % (member, len(held), MAX_ITEMS_PER_MEMBER)
        )

    start = resolve_today(today)
    due = start + _dt.timedelta(days=LOAN_DAYS)
    data["loans"].append(
        {
            "item_id": item["id"],
            "member": member,
            "borrow_date": start.isoformat(),
            "due_date": due.isoformat(),
            "returned_date": None,
        }
    )
    item["status"] = STATUS_ON_LOAN
    return True, (
        "OK: %s borrowed %s (%s). Borrow date %s, due date %s (%d days)."
        % (member, item["id"], item["name"], start.isoformat(), due.isoformat(), LOAN_DAYS)
    )


def return_item(data, item_id, today=None):
    """R3: record a return; the item becomes available again."""
    item = find_item(data, item_id)
    if item is None:
        return False, "No item with ID %r." % (item_id,)

    loan = active_loan_for_item(data, item["id"])
    if loan is None:
        return False, (
            "Item %s (%s) is not on loan, so it cannot be returned."
            % (item["id"], item["name"])
        )

    when = resolve_today(today).isoformat()
    loan["returned_date"] = when
    item["status"] = STATUS_AVAILABLE
    return True, (
        "OK: %s returned %s (%s) on %s. The item is available again."
        % (loan["member"], item["id"], item["name"], when)
    )


def set_maintenance(data, item_id):
    """R4: mark an item as under maintenance."""
    item = find_item(data, item_id)
    if item is None:
        return False, "No item with ID %r." % (item_id,)
    if item["status"] == STATUS_MAINTENANCE:
        return False, "Item %s (%s) is already under maintenance." % (item["id"], item["name"])
    if item["status"] == STATUS_ON_LOAN:
        return False, (
            "Item %s (%s) is on loan; record its return before marking it under maintenance."
            % (item["id"], item["name"])
        )
    item["status"] = STATUS_MAINTENANCE
    return True, (
        "OK: %s (%s) is now under maintenance and cannot be borrowed."
        % (item["id"], item["name"])
    )


def clear_maintenance(data, item_id):
    """R4 (reverse): end maintenance and make the item available again."""
    item = find_item(data, item_id)
    if item is None:
        return False, "No item with ID %r." % (item_id,)
    if item["status"] != STATUS_MAINTENANCE:
        return False, "Item %s (%s) is not under maintenance." % (item["id"], item["name"])
    item["status"] = STATUS_AVAILABLE
    return True, "OK: %s (%s) is available again." % (item["id"], item["name"])


# --------------------------------------------------------------------------
# Formatting
# --------------------------------------------------------------------------

def format_items(items):
    """Render a list of items as an aligned text table."""
    lines = ["  %-8s %-36s %-16s %s" % ("ID", "ITEM", "CATEGORY", "STATUS")]
    lines.append("  " + "-" * 78)
    if not items:
        lines.append("  (no items)")
    for item in items:
        lines.append(
            "  %-8s %-36s %-16s %s"
            % (item["id"], item["name"], item["category"], item["status"])
        )
    return "\n".join(lines)


def format_loans(rows):
    """Render outstanding loans, flagging overdue ones."""
    lines = [
        "  %-8s %-14s %-12s %-12s %s"
        % ("ID", "BORROWER", "BORROWED", "DUE", "STATUS")
    ]
    lines.append("  " + "-" * 78)
    if not rows:
        lines.append("  (no outstanding loans)")
    for row in rows:
        if row["overdue"]:
            status = "OVERDUE by %d day(s)" % row["days_overdue"]
        else:
            status = "on time"
        lines.append(
            "  %-8s %-14s %-12s %-12s %s"
            % (row["item_id"], row["member"], row["borrow_date"], row["due_date"], status)
        )
    return "\n".join(lines)


# --------------------------------------------------------------------------
# Interactive menus
# --------------------------------------------------------------------------

def ask(prompt):
    """Read a line from stdin; return None on end of input (EOF)."""
    try:
        return input(prompt)
    except EOFError:
        return None


def member_menu(data, path, today):
    """R1 + R2: member-facing menu."""
    name = ask("Enter your member name: ")
    if name is None:
        return
    name = name.strip()
    if not name:
        print("A member name is required.")
        return

    while True:
        print()
        print("Member menu - %s" % name)
        print("  1) List available items")
        print("  2) Borrow an item (7 days)")
        print("  3) My current loans")
        print("  4) Back to main menu")
        choice = ask("Choose 1-4: ")
        if choice is None:
            return
        choice = choice.strip()

        if choice == "1":
            print()
            print("Available items:")
            print(format_items(available_items(data)))
        elif choice == "2":
            item_id = ask("Item ID to borrow: ")
            if item_id is None:
                return
            ok, message = borrow_item(data, name, item_id, today)
            if ok:
                save_data(path, data)
            print(message)
        elif choice == "3":
            mine = [
                row
                for row in outstanding_loans(data, today)
                if row["member"].strip().lower() == name.lower()
            ]
            print()
            print("Your current loans:")
            print(format_loans(mine))
        elif choice == "4":
            return
        else:
            print("Invalid choice %r. Please enter 1, 2, 3 or 4." % choice)


def manager_menu(data, path, today):
    """R3 + R4: manager-facing menu."""
    while True:
        print()
        print("Manager menu")
        print("  1) List outstanding loans (overdue flagged)")
        print("  2) Record a return")
        print("  3) Mark an item under maintenance")
        print("  4) Mark an item available again (end maintenance)")
        print("  5) List all items")
        print("  6) Back to main menu")
        choice = ask("Choose 1-6: ")
        if choice is None:
            return
        choice = choice.strip()

        if choice == "1":
            print()
            print("Outstanding loans:")
            print(format_loans(outstanding_loans(data, today)))
        elif choice == "2":
            item_id = ask("Item ID to return: ")
            if item_id is None:
                return
            ok, message = return_item(data, item_id, today)
            if ok:
                save_data(path, data)
            print(message)
        elif choice == "3":
            item_id = ask("Item ID to mark under maintenance: ")
            if item_id is None:
                return
            ok, message = set_maintenance(data, item_id)
            if ok:
                save_data(path, data)
            print(message)
        elif choice == "4":
            item_id = ask("Item ID to mark available again: ")
            if item_id is None:
                return
            ok, message = clear_maintenance(data, item_id)
            if ok:
                save_data(path, data)
            print(message)
        elif choice == "5":
            print()
            print("All items:")
            print(format_items(data["items"]))
        elif choice == "6":
            return
        else:
            print("Invalid choice %r. Please enter 1, 2, 3, 4, 5 or 6." % choice)


def run_cli(data, path, today):
    """Top-level interactive loop."""
    print("=== Student Society Equipment Lending ===")
    print("Data file: %s" % path)
    print("Today: %s" % resolve_today(today).isoformat())
    while True:
        print()
        print("Main menu")
        print("  1) Member menu")
        print("  2) Manager menu")
        print("  3) Quit")
        choice = ask("Choose 1-3: ")
        if choice is None:
            print()
            print("Input closed. Bye.")
            return 0
        choice = choice.strip()
        if choice == "1":
            member_menu(data, path, today)
        elif choice == "2":
            manager_menu(data, path, today)
        elif choice == "3":
            print("Bye.")
            return 0
        else:
            print("Invalid choice %r. Please enter 1, 2 or 3." % choice)


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------

def build_parser():
    parser = argparse.ArgumentParser(
        description="Student society equipment lending (offline, standard library only)."
    )
    parser.add_argument(
        "--data",
        default=os.environ.get("LENDING_DATA_FILE", DEFAULT_DATA_FILE),
        help="Path to the JSON data file (default: %(default)s).",
    )
    parser.add_argument(
        "--today",
        default=os.environ.get("LENDING_TODAY"),
        help="Override today's date as YYYY-MM-DD (testing aid for overdue loans).",
    )
    parser.add_argument(
        "--reset",
        action="store_true",
        help="Reset the data file to the 10 mock items and exit.",
    )
    parser.add_argument(
        "--list", action="store_true", help="Print all items and exit."
    )
    parser.add_argument(
        "--loans", action="store_true", help="Print outstanding loans and exit."
    )
    return parser


def main(argv=None):
    args = build_parser().parse_args(argv)

    today = None
    if args.today:
        try:
            today = parse_date(args.today)
        except ValueError:
            print(
                "Invalid --today value %r; expected YYYY-MM-DD." % args.today,
                file=sys.stderr,
            )
            return 2

    if args.reset:
        save_data(args.data, seed_data())
        print("Reset %s to the 10 mock items." % args.data)
        return 0

    data = load_data(args.data)

    if args.list:
        print(format_items(data["items"]))
        return 0
    if args.loans:
        print(format_loans(outstanding_loans(data, today)))
        return 0

    return run_cli(data, args.data, today)


if __name__ == "__main__":
    sys.exit(main())
