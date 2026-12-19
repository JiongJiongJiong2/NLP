"""Command-line interface for the lost-and-found log.

Two ways to use it:

* one-shot subcommands, e.g. ``python3 -m lost_and_found list``
* an interactive menu, e.g. ``python3 -m lost_and_found`` with no arguments

Everything is local: no network access, no third-party packages.
"""

from __future__ import annotations

import argparse
import sys

from .service import LostAndFound, LostAndFoundError
from .store import default_db_path

STATUS_ORDER = ("stored", "claim_pending", "returned", "disposed")


# --------------------------------------------------------------------- output
def _print_items(items) -> None:
    if not items:
        print("  (no items)")
        return
    print(f"  {'ID':<7} {'STATUS':<14} {'DATE':<11} {'CATEGORY':<12} DESCRIPTION")
    print("  " + "-" * 88)
    for item in items:
        print(
            f"  {item['id']:<7} {item['status']:<14} {item['date_found']:<11} "
            f"{item['category']:<12} {item['description']}"
        )


def _print_claim(claim) -> None:
    item = claim.get("item") or {}
    print(f"  Claim #{claim['claim_id']}  member={claim['member']}  "
          f"status={claim['status'].upper()}")
    print(f"  Item {claim['item_id']}: {item.get('description', '?')}")
    print(f"  Item status: {item.get('status', '?')}")
    if claim.get("note"):
        print(f"  Note: {claim['note']}")
    if claim.get("created_at"):
        print(f"  Filed: {claim['created_at']}")
    if claim.get("decided_at"):
        print(f"  Decided: {claim['decided_at']}")


# ------------------------------------------------------------------ commands
def cmd_list(app, args) -> int:
    items = app.list_items(args.status)
    label = f" ({args.status})" if args.status else ""
    print(f"Items{label}: {len(items)}")
    _print_items(items)
    return 0


def cmd_show(app, args) -> int:
    item = app.get_item(args.item_id)
    print(f"Item {item['id']}")
    print(f"  category:   {item['category']}")
    print(f"  date found: {item['date_found']}")
    print(f"  status:     {item['status']}")
    print(f"  description:{item['description']}")
    claims = app.store.list_claims(item_id=item["id"])
    if claims:
        print("  claims:")
        for row in claims:
            print(f"    #{row['id']} {row['member']} -> {row['status']}"
                  + (f" ({row['note']})" if row["note"] else ""))
    else:
        print("  claims: none")
    return 0


def cmd_claim(app, args) -> int:
    result = app.file_claim(args.item_id, args.member)
    print(result["message"])
    print(f"  claim #{result['claim_id']} status: {result['status']}")
    if result["conflict_flagged"]:
        print("  CONFLICT FLAGGED for the organizer (see: organizer).")
    return 0


def cmd_my_claims(app, args) -> int:
    claims = app.member_claims(args.member)
    print(f"Claims filed by {args.member}: {len(claims)}")
    if not claims:
        print("  (none)")
        return 0
    for claim in claims:
        item = claim["item"] or {}
        print(f"  #{claim['claim_id']}  {claim['item_id']}  "
              f"{claim['status'].upper():<9} {item.get('description', '?')}")
        if claim["note"]:
            print(f"      note: {claim['note']}")
    return 0


def cmd_claim_status(app, args) -> int:
    _print_claim(app.claim_status(args.claim_id))
    return 0


def cmd_organizer(app, args) -> int:
    view = app.organizer_view()
    counts = view["counts"]
    print("ORGANIZER VIEW")
    print(f"  items: {counts['items']}   pending claims: "
          f"{counts['pending_claims']}   open conflicts: {counts['open_conflicts']}")
    print()
    print("Items:")
    _print_items(view["items"])
    print()
    print("Pending claims:")
    if not view["pending_claims"]:
        print("  (none)")
    for claim in view["pending_claims"]:
        print(f"  #{claim['claim_id']}  {claim['item_id']}  {claim['member']}")
    print()
    print("CONFLICTS (flagged, not auto-decided):")
    if not view["conflicts"]:
        print("  (none)")
    for conflict in view["conflicts"]:
        print(f"  ! item {conflict['item_id']}: claim #{conflict['claim_id']} "
              f"({conflict['claim_member']}) vs claim #{conflict['other_claim_id']} "
              f"({conflict['other_member']})")
        print(f"    {conflict['item_description']}")
        # Report the real statuses instead of assuming both claims are pending.
        print(f"    claim #{conflict['claim_id']} is {conflict['claim_status']}, "
              f"claim #{conflict['other_claim_id']} is "
              f"{conflict['other_claim_status']}; "
              f"item status: {conflict['item_status']}")
    return 0


def cmd_accept(app, args) -> int:
    print(app.accept_claim(args.claim_id)["message"])
    return 0


def cmd_reject(app, args) -> int:
    print(app.reject_claim(args.claim_id, reason=args.reason or "")["message"])
    return 0


def cmd_dispose(app, args) -> int:
    print(app.dispose_item(args.item_id)["message"])
    return 0


def cmd_reset(app, args) -> int:
    if not args.yes:
        answer = input("Reset the database and reload the 10 mock items? [y/N] ")
        if answer.strip().lower() not in ("y", "yes"):
            print("Cancelled.")
            return 1
    count = app.reset()
    print(f"Database reset. Loaded {count} mock items.")
    return 0


def cmd_seed(app, args) -> int:
    seeded = app.ensure_seeded()
    if seeded:
        print(f"Database was empty; loaded {app.store.count_items()} mock items.")
    else:
        print(f"Database already has {app.store.count_items()} items; nothing to do.")
    return 0


# ------------------------------------------------------------------ interact
MENU = """
Lost-and-Found Log  (db: {db})
 1) List items
 2) Show one item
 3) File a claim
 4) My claims
 5) Organizer view (pending claims + conflicts)
 6) Accept a claim
 7) Reject a claim
 8) Dispose of a stored item
 9) Reset to the 10 mock items
 0) Quit
"""


def interactive(app) -> int:
    print(MENU.format(db=app.store.path))
    while True:
        try:
            choice = input("choice> ").strip()
        except (EOFError, KeyboardInterrupt):
            print()
            return 0
        try:
            if choice == "1":
                _print_items(app.list_items())
            elif choice == "2":
                _print_claim_item(app, input("item id> ").strip())
            elif choice == "3":
                item_id = input("item id> ").strip()
                member = input("your name/ID> ").strip()
                result = app.file_claim(item_id, member)
                print(result["message"])
                if result["conflict_flagged"]:
                    print("  CONFLICT FLAGGED for the organizer.")
            elif choice == "4":
                member = input("your name/ID> ").strip()
                for claim in app.member_claims(member):
                    item = claim["item"] or {}
                    print(f"  #{claim['claim_id']} {claim['item_id']} "
                          f"{claim['status'].upper()} {item.get('description', '')}")
            elif choice == "5":
                cmd_organizer(app, None)
            elif choice == "6":
                print(app.accept_claim(int(input("claim id> ").strip()))["message"])
            elif choice == "7":
                claim_id = int(input("claim id> ").strip())
                reason = input("reason (optional)> ").strip()
                print(app.reject_claim(claim_id, reason=reason)["message"])
            elif choice == "8":
                print(app.dispose_item(input("item id> ").strip())["message"])
            elif choice == "9":
                print(f"Reset. Loaded {app.reset()} mock items.")
            elif choice in ("0", "q", "quit"):
                return 0
            else:
                print("Unknown choice.")
        except LostAndFoundError as exc:
            print(f"ERROR: {exc}")
        except ValueError as exc:
            print(f"ERROR: {exc}")


def _print_claim_item(app, item_id: str) -> None:
    item = app.get_item(item_id)
    print(f"  {item['id']} [{item['status']}] {item['category']} "
          f"{item['date_found']} - {item['description']}")


# --------------------------------------------------------------------- parser
def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python3 -m lost_and_found",
        description="Local lost-and-found log (stdlib only, works offline).",
    )
    parser.add_argument(
        "--db",
        default=None,
        help=f"database file (default: {default_db_path()})",
    )
    sub = parser.add_subparsers(dest="command")

    p = sub.add_parser("list", help="list items")
    p.add_argument("--status", choices=STATUS_ORDER, default=None)
    p.set_defaults(func=cmd_list)

    p = sub.add_parser("show", help="show one item and its claims")
    p.add_argument("item_id")
    p.set_defaults(func=cmd_show)

    p = sub.add_parser("claim", help="file a claim on a stored item")
    p.add_argument("item_id")
    p.add_argument("--member", required=True, help="your name or member ID")
    p.set_defaults(func=cmd_claim)

    p = sub.add_parser("my-claims", help="list the claims you filed")
    p.add_argument("--member", required=True)
    p.set_defaults(func=cmd_my_claims)

    p = sub.add_parser("claim-status", help="show one claim's status")
    p.add_argument("claim_id", type=int)
    p.set_defaults(func=cmd_claim_status)

    p = sub.add_parser("organizer", help="organizer view: claims and conflicts")
    p.set_defaults(func=cmd_organizer)

    p = sub.add_parser("accept", help="organizer: accept a pending claim")
    p.add_argument("claim_id", type=int)
    p.set_defaults(func=cmd_accept)

    p = sub.add_parser("reject", help="organizer: reject a pending claim")
    p.add_argument("claim_id", type=int)
    p.add_argument("--reason", default="")
    p.set_defaults(func=cmd_reject)

    p = sub.add_parser("dispose", help="organizer: mark a stored item disposed")
    p.add_argument("item_id")
    p.set_defaults(func=cmd_dispose)

    p = sub.add_parser("reset", help="wipe data and reload the 10 mock items")
    p.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    p.set_defaults(func=cmd_reset)

    p = sub.add_parser("seed", help="load mock items only if the database is empty")
    p.set_defaults(func=cmd_seed)

    return parser


def main(argv=None) -> int:
    parser = build_parser()
    args = parser.parse_args(argv)

    app = LostAndFound(db_path=args.db)
    try:
        app.ensure_seeded()
        if args.command is None:
            return interactive(app)
        return args.func(app, args)
    except LostAndFoundError as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1
    finally:
        app.close()


if __name__ == "__main__":  # pragma: no cover
    raise SystemExit(main())
