#!/usr/bin/env python3
"""Lost-and-found log for a student society.

Offline, single-machine, Python 3 standard library only (no network, no packages).

Data model
----------
item  : id, category, date_found, description, status, mock
        status in {"stored", "claim pending", "returned", "disposed"}
claim : id, item_id, member, status, timestamp, conflict, decided_at, decided_by
        status in {"pending", "accepted", "rejected"}

Rules
-----
R1  A member files a claim on a stored item and can view its status.
R2  A second member claiming an item that already has a pending claim is
    recorded and flagged as a conflict for the organizer. Nothing is decided
    automatically.
R3  The organizer accepts or rejects a claim. At most one accepted claim per
    item; accepting a claim marks the item "returned".
R4  The organizer can mark a stored item "disposed". Disposed and returned
    items accept no new claims.

Persistence: one JSON file, written atomically (temp file + os.replace + fsync).
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
from datetime import datetime, timezone

APP_VERSION = "1.0.0"
SCHEMA_VERSION = 1

ITEM_STATUSES = ("stored", "claim pending", "returned", "disposed")
CLAIM_STATUSES = ("pending", "accepted", "rejected")

DEFAULT_DATA_PATH = os.path.join(
    os.path.dirname(os.path.abspath(__file__)), "lostfound_data.json"
)


class AppError(Exception):
    """A rule violation or bad input that should be shown to the user."""


# --------------------------------------------------------------------------
# helpers
# --------------------------------------------------------------------------
def now_iso() -> str:
    """UTC timestamp, second precision, e.g. 2026-09-20T10:15:30Z."""
    return (
        datetime.now(timezone.utc)
        .replace(microsecond=0)
        .isoformat()
        .replace("+00:00", "Z")
    )


def seed_data() -> dict:
    """About ten clearly labelled mock items plus a few consistent claims."""
    items = [
        {
            "id": "LF-001",
            "category": "Electronics",
            "date_found": "2026-09-02",
            "description": "Black wireless earbuds in a white charging case",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-002",
            "category": "Clothing",
            "date_found": "2026-09-03",
            "description": "Navy blue hoodie, size M, left in the common room",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-003",
            "category": "Stationery",
            "date_found": "2026-09-05",
            "description": "Green A5 notebook with lecture notes inside",
            "status": "claim pending",
            "mock": True,
        },
        {
            "id": "LF-004",
            "category": "Keys",
            "date_found": "2026-09-06",
            "description": "Single brass key on a red keyring",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-005",
            "category": "Sports",
            "date_found": "2026-09-08",
            "description": "Blue badminton racket in a black cover",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-006",
            "category": "Electronics",
            "date_found": "2026-09-10",
            "description": "USB-C charger with a slightly frayed cable",
            "status": "returned",
            "mock": True,
        },
        {
            "id": "LF-007",
            "category": "Bags",
            "date_found": "2026-09-11",
            "description": "Grey canvas tote bag with a society pin on the strap",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-008",
            "category": "Drinkware",
            "date_found": "2026-09-12",
            "description": "Insulated steel water bottle, dented lid, stickers",
            "status": "disposed",
            "mock": True,
        },
        {
            "id": "LF-009",
            "category": "Books",
            "date_found": "2026-09-14",
            "description": "Copy of 'Introduction to Algorithms', 3rd edition",
            "status": "stored",
            "mock": True,
        },
        {
            "id": "LF-010",
            "category": "Accessories",
            "date_found": "2026-09-15",
            "description": "Silver analogue wristwatch with a cracked strap",
            "status": "claim pending",
            "mock": True,
        },
    ]

    claims = [
        {
            "id": "C-0001",
            "item_id": "LF-003",
            "member": "Priya Nair",
            "status": "pending",
            "timestamp": "2026-09-16T09:12:00Z",
            "conflict": False,
            "decided_at": None,
            "decided_by": None,
        },
        {
            "id": "C-0002",
            "item_id": "LF-006",
            "member": "Daniel Wong",
            "status": "accepted",
            "timestamp": "2026-09-11T14:05:00Z",
            "conflict": False,
            "decided_at": "2026-09-11T16:40:00Z",
            "decided_by": "organizer",
        },
        {
            "id": "C-0003",
            "item_id": "LF-010",
            "member": "Mei Lin",
            "status": "pending",
            "timestamp": "2026-09-16T11:30:00Z",
            "conflict": False,
            "decided_at": None,
            "decided_by": None,
        },
    ]

    return {
        "schema_version": SCHEMA_VERSION,
        "app_version": APP_VERSION,
        "seeded_at": now_iso(),
        "items": items,
        "claims": claims,
        "conflict_log": [],
    }


# --------------------------------------------------------------------------
# persistence
# --------------------------------------------------------------------------
class Store:
    """Loads/saves the whole log as one JSON document, written atomically."""

    def __init__(self, path: str):
        self.path = os.path.abspath(path)

    def exists(self) -> bool:
        return os.path.isfile(self.path)

    def load(self) -> dict:
        if not self.exists():
            data = seed_data()
            self.save(data)
            return data
        try:
            with open(self.path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        except json.JSONDecodeError as exc:
            raise AppError(
                f"data file {self.path} is not valid JSON ({exc}); "
                f"fix it or run: python3 lostfound.py --data {self.path} reset --yes"
            ) from exc
        for key in ("items", "claims"):
            if key not in data or not isinstance(data[key], list):
                raise AppError(f"data file {self.path} is missing a '{key}' list")
        data.setdefault("conflict_log", [])
        return data

    def save(self, data: dict) -> None:
        directory = os.path.dirname(self.path) or "."
        os.makedirs(directory, exist_ok=True)
        fd, tmp_path = tempfile.mkstemp(
            dir=directory, prefix=".lostfound-", suffix=".tmp"
        )
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as fh:
                json.dump(data, fh, indent=2, ensure_ascii=False)
                fh.write("\n")
                fh.flush()
                os.fsync(fh.fileno())
            os.replace(tmp_path, self.path)  # atomic on POSIX and Windows
        except BaseException:
            if os.path.exists(tmp_path):
                os.unlink(tmp_path)
            raise
        # best-effort durability of the rename itself
        try:
            dir_fd = os.open(directory, os.O_RDONLY)
        except OSError:
            return
        try:
            os.fsync(dir_fd)
        except OSError:
            pass
        finally:
            os.close(dir_fd)

    def reset(self) -> dict:
        data = seed_data()
        self.save(data)
        return data


# --------------------------------------------------------------------------
# lookups
# --------------------------------------------------------------------------
def find_item(data: dict, item_id: str) -> dict:
    wanted = (item_id or "").strip().upper()
    for item in data["items"]:
        if item["id"].upper() == wanted:
            return item
    raise AppError(f"no item with id {item_id!r} (try: organizer list)")


def find_claim(data: dict, claim_id: str) -> dict:
    wanted = (claim_id or "").strip().upper()
    for claim in data["claims"]:
        if claim["id"].upper() == wanted:
            return claim
    raise AppError(f"no claim with id {claim_id!r} (try: organizer list)")


def claims_for_item(data: dict, item_id: str) -> list:
    return [c for c in data["claims"] if c["item_id"] == item_id]


def claims_for_member(data: dict, member: str) -> list:
    wanted = (member or "").strip().casefold()
    return [c for c in data["claims"] if c["member"].strip().casefold() == wanted]


def next_claim_id(data: dict) -> str:
    highest = 0
    for claim in data["claims"]:
        digits = "".join(ch for ch in claim["id"] if ch.isdigit())
        if digits:
            highest = max(highest, int(digits))
    return f"C-{highest + 1:04d}"


def open_conflicts(data: dict) -> list:
    """Items that currently have two or more pending claims (organizer view)."""
    found = []
    for item in data["items"]:
        pending = [c for c in claims_for_item(data, item["id"]) if c["status"] == "pending"]
        if len(pending) >= 2:
            found.append(
                {
                    "item_id": item["id"],
                    "item_status": item["status"],
                    "description": item["description"],
                    "pending_claims": [c["id"] for c in pending],
                    "members": [c["member"] for c in pending],
                }
            )
    return found


def recompute_item_status(data: dict, item: dict) -> str:
    """Derive item status from its claims. 'disposed' is terminal."""
    if item["status"] == "disposed":
        return item["status"]
    related = claims_for_item(data, item["id"])
    if any(c["status"] == "accepted" for c in related):
        item["status"] = "returned"
    elif any(c["status"] == "pending" for c in related):
        item["status"] = "claim pending"
    else:
        item["status"] = "stored"
    return item["status"]


# --------------------------------------------------------------------------
# rules
# --------------------------------------------------------------------------
def file_claim(data: dict, item_id: str, member: str) -> dict:
    """R1 + R2 + R4: file a claim, flagging a conflict instead of deciding."""
    item = find_item(data, item_id)
    member = (member or "").strip()
    if not member:
        raise AppError("a member name is required to file a claim")

    # R4: disposed and returned items accept no new claims.
    if item["status"] in ("returned", "disposed"):
        raise AppError(
            f"item {item['id']} is '{item['status']}' and accepts no new claims"
        )

    # R1: one open claim per member per item (keeps the log readable).
    for existing in claims_for_item(data, item["id"]):
        if existing["status"] == "pending" and existing["member"].strip().casefold() == member.casefold():
            raise AppError(
                f"{member} already has pending claim {existing['id']} on {item['id']}"
            )

    # R2: a second member claiming an item with a pending claim -> conflict flag.
    pending_before = [c for c in claims_for_item(data, item["id"]) if c["status"] == "pending"]
    conflict = len(pending_before) >= 1

    claim = {
        "id": next_claim_id(data),
        "item_id": item["id"],
        "member": member,
        "status": "pending",
        "timestamp": now_iso(),
        "conflict": conflict,
        "decided_at": None,
        "decided_by": None,
    }
    data["claims"].append(claim)

    if conflict:
        data["conflict_log"].append(
            {
                "item_id": item["id"],
                "claim_id": claim["id"],
                "member": member,
                "flagged_at": claim["timestamp"],
                "note": "second pending claim on this item; organizer decision required",
            }
        )

    recompute_item_status(data, item)
    return claim


def accept_claim(data: dict, claim_id: str, organizer: str = "organizer") -> dict:
    """R3: accept a pending claim; at most one accepted claim per item."""
    claim = find_claim(data, claim_id)
    if claim["status"] != "pending":
        raise AppError(
            f"claim {claim['id']} is already '{claim['status']}' and cannot be accepted"
        )
    item = find_item(data, claim["item_id"])
    if item["status"] == "disposed":
        raise AppError(f"item {item['id']} is disposed; its claims cannot be accepted")
    for other in claims_for_item(data, item["id"]):
        if other["status"] == "accepted":
            raise AppError(
                f"item {item['id']} already has accepted claim {other['id']}; "
                f"at most one accepted claim per item"
            )

    claim["status"] = "accepted"
    claim["decided_at"] = now_iso()
    claim["decided_by"] = organizer
    recompute_item_status(data, item)  # -> "returned"
    return claim


def reject_claim(data: dict, claim_id: str, organizer: str = "organizer") -> dict:
    """R3: reject a pending claim; the item returns to 'stored' if nothing is open."""
    claim = find_claim(data, claim_id)
    if claim["status"] != "pending":
        raise AppError(
            f"claim {claim['id']} is already '{claim['status']}' and cannot be rejected"
        )
    claim["status"] = "rejected"
    claim["decided_at"] = now_iso()
    claim["decided_by"] = organizer
    item = find_item(data, claim["item_id"])
    recompute_item_status(data, item)
    return claim


def dispose_item(data: dict, item_id: str, organizer: str = "organizer") -> dict:
    """R4: the organizer marks a stored item as disposed."""
    item = find_item(data, item_id)
    if item["status"] != "stored":
        raise AppError(
            f"item {item['id']} is '{item['status']}'; only a stored item can be disposed"
        )
    item["status"] = "disposed"
    item["disposed_at"] = now_iso()
    item["disposed_by"] = organizer
    return item


# --------------------------------------------------------------------------
# formatting
# --------------------------------------------------------------------------
def format_item(item: dict) -> str:
    mock = "  [MOCK]" if item.get("mock") else ""
    return (
        f"{item['id']}  {item['status']:<13} {item['category']:<12} "
        f"{item['date_found']}  {item['description']}{mock}"
    )


def format_claim(claim: dict) -> str:
    flag = "  <-- CONFLICT" if claim.get("conflict") else ""
    decided = f"  decided={claim['decided_at']}" if claim.get("decided_at") else ""
    return (
        f"{claim['id']}  item={claim['item_id']}  member={claim['member']:<16} "
        f"status={claim['status']:<8} filed={claim['timestamp']}{decided}{flag}"
    )


def print_items(items: list) -> None:
    if not items:
        print("(no items)")
        return
    print(f"{'ID':<7} {'STATUS':<13} {'CATEGORY':<12} {'FOUND':<10}  DESCRIPTION")
    for item in items:
        print(format_item(item))


def print_claims(claims: list) -> None:
    if not claims:
        print("(no claims)")
        return
    for claim in claims:
        print(format_claim(claim))


# --------------------------------------------------------------------------
# CLI
# --------------------------------------------------------------------------
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="lostfound.py",
        description="Offline lost-and-found log (member and organizer commands).",
        epilog="Put --data before the subcommand, e.g. "
        "python3 lostfound.py --data my.json organizer list",
    )
    parser.add_argument(
        "--data",
        default=DEFAULT_DATA_PATH,
        help=f"path to the JSON data file (default: {DEFAULT_DATA_PATH})",
    )
    parser.add_argument("--version", action="version", version=f"lostfound {APP_VERSION}")

    sub = parser.add_subparsers(dest="command", required=True)

    # ---- member -----------------------------------------------------------
    member = sub.add_parser("member", help="member commands")
    msub = member.add_subparsers(dest="member_command", required=True)

    p = msub.add_parser("claim", help="file a claim on a stored item (R1)")
    p.add_argument("--item", required=True, help="item id, e.g. LF-001")
    p.add_argument("--name", required=True, help="member name")
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = msub.add_parser("status", help="view claim status (R1)")
    p.add_argument("--name", help="show all claims filed by this member")
    p.add_argument("--claim", help="show one claim by id, e.g. C-0001")
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = msub.add_parser("items", help="list items")
    p.add_argument("--status", choices=ITEM_STATUSES, help="filter by item status")
    p.add_argument("--json", action="store_true", help="machine-readable output")

    # ---- organizer --------------------------------------------------------
    org = sub.add_parser("organizer", help="organizer commands")
    osub = org.add_subparsers(dest="organizer_command", required=True)

    p = osub.add_parser("list", help="list items with their claims")
    p.add_argument("--status", choices=ITEM_STATUSES, help="filter by item status")
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = osub.add_parser("show", help="show one item and all of its claims")
    p.add_argument("--item", required=True)
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = osub.add_parser("conflicts", help="items with competing pending claims (R2)")
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = osub.add_parser("accept", help="accept a pending claim (R3)")
    p.add_argument("--claim", required=True)
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = osub.add_parser("reject", help="reject a pending claim (R3)")
    p.add_argument("--claim", required=True)
    p.add_argument("--json", action="store_true", help="machine-readable output")

    p = osub.add_parser("dispose", help="mark a stored item disposed (R4)")
    p.add_argument("--item", required=True)
    p.add_argument("--json", action="store_true", help="machine-readable output")

    # ---- data management --------------------------------------------------
    p = sub.add_parser("reset", help="overwrite the data file with the seed data")
    p.add_argument("--yes", action="store_true", help="confirm the reset")

    sub.add_parser("init", help="create the data file with seed data if missing")

    return parser


def run(argv=None) -> int:
    args = build_parser().parse_args(argv)
    store = Store(args.data)

    if args.command == "reset":
        if not args.yes:
            print(
                f"refusing to reset {store.path} without --yes "
                f"(this overwrites all records with the seed data)",
                file=sys.stderr,
            )
            return 1
        data = store.reset()
        print(f"reset {store.path} to seed data: "
              f"{len(data['items'])} items, {len(data['claims'])} claims")
        return 0

    if args.command == "init":
        if store.exists():
            print(f"data file already exists: {store.path}")
            return 0
        data = store.load()
        print(f"created {store.path} with seed data: "
              f"{len(data['items'])} items, {len(data['claims'])} claims")
        return 0

    created = not store.exists()
    data = store.load()
    if created:
        print(f"note: created new data file with seed data at {store.path}",
              file=sys.stderr)

    # ---- member -----------------------------------------------------------
    if args.command == "member":
        if args.member_command == "claim":
            claim = file_claim(data, args.item, args.name)
            store.save(data)
            item = find_item(data, claim["item_id"])
            if args.json:
                print(json.dumps({"claim": claim, "item": item}, indent=2))
            else:
                print(f"claim filed: {claim['id']}")
                print(format_claim(claim))
                print(f"item {item['id']} is now '{item['status']}'")
                if claim["conflict"]:
                    print("NOTE: another member already has a pending claim on this "
                          "item; the organizer has been flagged (no automatic decision).")
            return 0

        if args.member_command == "status":
            if not args.name and not args.claim:
                raise AppError("give --name or --claim (e.g. member status --name 'Alice Chan')")
            if args.claim:
                claim = find_claim(data, args.claim)
                item = find_item(data, claim["item_id"])
                if args.json:
                    print(json.dumps({"claim": claim, "item": item}, indent=2))
                else:
                    print(format_claim(claim))
                    print(f"item {item['id']}: {item['description']} "
                          f"({item['status']})")
                return 0
            claims = claims_for_member(data, args.name)
            if args.json:
                print(json.dumps({"member": args.name, "claims": claims}, indent=2))
            else:
                print(f"claims filed by {args.name}: {len(claims)}")
                print_claims(claims)
            return 0

        if args.member_command == "items":
            items = data["items"]
            if args.status:
                items = [i for i in items if i["status"] == args.status]
            if args.json:
                print(json.dumps(items, indent=2))
            else:
                print_items(items)
            return 0

    # ---- organizer --------------------------------------------------------
    if args.command == "organizer":
        if args.organizer_command == "list":
            items = data["items"]
            if args.status:
                items = [i for i in items if i["status"] == args.status]
            if args.json:
                print(json.dumps(items, indent=2))
            else:
                print_items(items)
                print()
                print(f"open conflicts: {len(open_conflicts(data))}")
            return 0

        if args.organizer_command == "show":
            item = find_item(data, args.item)
            claims = claims_for_item(data, item["id"])
            if args.json:
                print(json.dumps({"item": item, "claims": claims}, indent=2))
            else:
                print(format_item(item))
                print("claims:")
                print_claims(claims)
            return 0

        if args.organizer_command == "conflicts":
            conflicts = open_conflicts(data)
            if args.json:
                print(json.dumps(conflicts, indent=2))
            else:
                if not conflicts:
                    print("no open conflicts")
                for entry in conflicts:
                    print(f"CONFLICT {entry['item_id']} ({entry['item_status']}): "
                          f"{entry['description']}")
                    print(f"  pending claims: {', '.join(entry['pending_claims'])}")
                    print(f"  members: {', '.join(entry['members'])}")
                    print("  action: organizer must accept one claim or reject the others")
            return 0

        if args.organizer_command in ("accept", "reject"):
            if args.organizer_command == "accept":
                claim = accept_claim(data, args.claim)
            else:
                claim = reject_claim(data, args.claim)
            store.save(data)
            item = find_item(data, claim["item_id"])
            if args.json:
                print(json.dumps({"claim": claim, "item": item}, indent=2))
            else:
                print(f"claim {claim['id']} {claim['status']}")
                print(format_claim(claim))
                print(f"item {item['id']} is now '{item['status']}'")
            return 0

        if args.organizer_command == "dispose":
            item = dispose_item(data, args.item)
            store.save(data)
            if args.json:
                print(json.dumps(item, indent=2))
            else:
                print(f"item {item['id']} is now '{item['status']}'")
                print(format_item(item))
            return 0

    raise AppError("unrecognised command")


def main(argv=None) -> int:
    try:
        return run(argv)
    except AppError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 2
    except BrokenPipeError:
        return 0


if __name__ == "__main__":
    sys.exit(main())
