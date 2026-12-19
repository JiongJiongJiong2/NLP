#!/usr/bin/env python3
"""Automated evidence for the equipment lending app (standard library only).

This script drives the *real* CLI (lending.py) as a subprocess against a
temporary data file, so what it reports is the behaviour of the shipped
application, not a re-implementation of it.

It prints PASS/FAIL for each rule (R1-R4), the edge cases and persistence, and
writes the same report to evidence.txt next to this script.

Run with:  python3 test_evidence.py
Exit code 0 = every check passed, 1 = at least one check failed.
"""

import ast
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "lending.py")
REPORT_PATH = os.path.join(HERE, "evidence.txt")

ALLOWED_STATUSES = {"available", "on loan", "under maintenance"}
STDLIB_ALLOWLIST = {"argparse", "datetime", "json", "os", "sys"}

_lines = []
_results = []


# --------------------------------------------------------------------------
# Reporting helpers
# --------------------------------------------------------------------------

def say(text=""):
    print(text)
    _lines.append(text)


def record(name, ok, details):
    _results.append((name, bool(ok)))
    say("%s  %s" % ("PASS" if ok else "FAIL", name))
    for line in details:
        say("        " + line)
    say()


def run(args, stdin_text="", data_file=None):
    """Run lending.py in a fresh process and capture its output."""
    cmd = [sys.executable, APP]
    if data_file is not None:
        cmd.extend(["--data", data_file])
    cmd.extend(args)
    return subprocess.run(
        cmd, input=stdin_text, capture_output=True, text=True, timeout=120
    )


def read_db(path):
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def line_with(needle, output):
    """Return the first output line containing ``needle`` (stripped)."""
    for line in output.splitlines():
        if needle in line:
            return line.strip()
    return "(line containing %r not found)" % needle


def item_by_id(db, item_id):
    for item in db["items"]:
        if item["id"] == item_id:
            return item
    return None


def open_loans(db, member=None):
    rows = [loan for loan in db["loans"] if loan.get("returned_date") is None]
    if member is not None:
        rows = [loan for loan in rows if loan["member"] == member]
    return rows


# --------------------------------------------------------------------------
# Checks
# --------------------------------------------------------------------------

def check_environment():
    """Static check: the app imports only standard-library modules."""
    with open(APP, "r", encoding="utf-8") as handle:
        tree = ast.parse(handle.read(), filename=APP)
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                imported.add(alias.name.split(".")[0])
        elif isinstance(node, ast.ImportFrom):
            if node.module and node.level == 0:
                imported.add(node.module.split(".")[0])
    unexpected = sorted(imported - STDLIB_ALLOWLIST)
    record(
        "ENV  lending.py imports only standard-library modules",
        not unexpected,
        [
            "python: %s" % sys.version.split()[0],
            "imports found: %s" % ", ".join(sorted(imported)),
            "unexpected imports: %s" % (unexpected or "none"),
        ],
    )


def check_seed(data_file):
    """Exactly 10 mock items, unique IDs, each with a category and a status."""
    proc = run(["--reset"], data_file=data_file)
    db = read_db(data_file)
    items = db["items"]
    ids = [item["id"] for item in items]
    statuses = sorted({item["status"] for item in items})
    ok = (
        proc.returncode == 0
        and len(items) == 10
        and len(set(ids)) == 10
        and all(item.get("name") for item in items)
        and all(item.get("category") for item in items)
        and all(item.get("status") in ALLOWED_STATUSES for item in items)
        and db["loans"] == []
    )

    # --reset must also clear loans that already exist, not merely create a file.
    # Uses its own scratch file so the shared data_file stays pristine for R1.
    reset_file = os.path.join(os.path.dirname(data_file), "reset_check.json")
    run(["--reset"], data_file=reset_file)
    run(["--today", "2026-03-02"], "1\nZoe\n2\nCAM-01\n4\n3\n", reset_file)
    loans_before_reset = len(read_db(reset_file)["loans"])
    run(["--reset"], data_file=reset_file)
    reset_db = read_db(reset_file)
    reset_ok = (
        loans_before_reset == 1
        and reset_db["loans"] == []
        and len(reset_db["items"]) == 10
        and item_by_id(reset_db, "CAM-01")["status"] == "available"
    )
    ok = ok and reset_ok

    record(
        "SEED exactly 10 mock items with unique ID, category and status",
        ok,
        [
            "item count: %d, unique IDs: %d" % (len(items), len(set(ids))),
            "IDs: %s" % ", ".join(ids),
            "statuses present: %s" % ", ".join(statuses),
            "loans at seed: %d" % len(db["loans"]),
            "reset clears an existing loan: %s (loans before reset: %d, after: %d)"
            % ("yes" if reset_ok else "no", loans_before_reset, len(reset_db["loans"])),
        ],
    )


def check_r1(data_file):
    """R1: list available items, then borrow one for 7 days."""
    listing = run(["--today", "2026-03-02"], "1\nAlice\n1\n4\n3\n", data_file)
    list_ok = (
        listing.returncode == 0
        and "CAM-01" in listing.stdout
        and "available" in listing.stdout
        and "PRJ-02" not in listing.stdout  # under maintenance, must be hidden
    )

    borrow = run(["--today", "2026-03-02"], "1\nAlice\n2\nCAM-01\n4\n3\n", data_file)
    db = read_db(data_file)
    loans = open_loans(db, "Alice")
    cam01 = item_by_id(db, "CAM-01")
    borrow_ok = (
        borrow.returncode == 0
        and "due date 2026-03-09" in borrow.stdout
        and len(loans) == 1
        and loans[0]["item_id"] == "CAM-01"
        and loans[0]["member"] == "Alice"
        and loans[0]["borrow_date"] == "2026-03-02"
        and loans[0]["due_date"] == "2026-03-09"
        and cam01["status"] == "on loan"
    )

    # Member menu option 3: the member can see their own open loan.
    mine = run(["--today", "2026-03-02"], "1\nAlice\n3\n4\n3\n", data_file)
    mine_ok = (
        mine.returncode == 0
        and "Your current loans:" in mine.stdout
        and "CAM-01" in mine.stdout
    )

    record(
        "R1  member lists available items and borrows one for 7 days",
        list_ok and borrow_ok and mine_ok,
        [
            "available list shows CAM-01 and hides maintenance item PRJ-02: %s"
            % ("yes" if list_ok else "no"),
            "borrow output: %s" % line_with("OK:", borrow.stdout),
            "recorded loan: %s"
            % (loans[0] if loans else "none"),
            "CAM-01 status after borrow: %s" % cam01["status"],
            "member's own loans view shows the loan: %s"
            % ("yes" if mine_ok else "no"),
        ],
    )


def check_r2(data_file):
    """R2: a member holding 2 items is refused a third."""
    proc = run(
        ["--today", "2026-03-02"],
        "1\nAlice\n2\nCAM-02\n2\nMIC-01\n4\n3\n",
        data_file,
    )
    db = read_db(data_file)
    held = open_loans(db, "Alice")
    mic01 = item_by_id(db, "MIC-01")
    refused = "maximum of 2" in proc.stdout
    ok = (
        proc.returncode == 0
        and refused
        and len(held) == 2
        and mic01["status"] == "available"
    )

    # "at a time": returning one item must free a slot for a third borrow.
    # Own scratch file, so the shared data_file is untouched for R3.
    slot_file = os.path.join(os.path.dirname(data_file), "slot_check.json")
    run(["--reset"], data_file=slot_file)
    run(["--today", "2026-03-02"], "1\nDan\n2\nCAM-01\n2\nCAM-02\n4\n3\n", slot_file)
    run(["--today", "2026-03-02"], "2\n2\nCAM-01\n6\n3\n", slot_file)
    third = run(["--today", "2026-03-02"], "1\nDan\n2\nMIC-01\n4\n3\n", slot_file)
    slot_db = read_db(slot_file)
    slot_ok = (
        third.returncode == 0
        and "OK: Dan borrowed MIC-01" in third.stdout
        and len(open_loans(slot_db, "Dan")) == 2
        and item_by_id(slot_db, "MIC-01")["status"] == "on loan"
    )

    record(
        "R2  third borrow refused when member already holds 2 items",
        ok and slot_ok,
        [
            "items held by Alice: %d (%s)"
            % (len(held), ", ".join(loan["item_id"] for loan in held)),
            "refusal message present: %s" % ("yes" if refused else "no"),
            "MIC-01 status after refused borrow: %s" % mic01["status"],
            "returning one item frees a slot for a third borrow: %s"
            % ("yes" if slot_ok else "no"),
        ],
    )


def check_r3(data_file):
    """R3: manager lists outstanding loans with overdue flags, records returns."""
    listing = run(["--today", "2026-03-20"], "2\n1\n6\n3\n", data_file)
    overdue_flags = listing.stdout.count("OVERDUE")
    list_ok = (
        listing.returncode == 0
        and "CAM-01" in listing.stdout
        and "CAM-02" in listing.stdout
        and overdue_flags == 2
    )

    ret = run(["--today", "2026-03-20"], "2\n2\nCAM-01\n6\n3\n", data_file)
    db = read_db(data_file)
    cam01 = item_by_id(db, "CAM-01")
    cam01_loan = [loan for loan in db["loans"] if loan["item_id"] == "CAM-01"][0]
    after = run(["--today", "2026-03-20"], "2\n1\n6\n3\n", data_file)
    return_ok = (
        ret.returncode == 0
        and "returned" in ret.stdout
        and cam01["status"] == "available"
        and cam01_loan["returned_date"] == "2026-03-20"
        and "CAM-01" not in after.stdout
        and "CAM-02" in after.stdout
    )
    record(
        "R3  manager lists outstanding/overdue loans and records a return",
        list_ok and return_ok,
        [
            "loans listed with OVERDUE flag: %d (expected 2)" % overdue_flags,
            "return output: %s" % line_with("OK:", ret.stdout),
            "CAM-01 status after return: %s" % cam01["status"],
            "CAM-01 still in outstanding list after return: %s"
            % ("yes" if "CAM-01" in after.stdout else "no"),
        ],
    )


def check_r4(data_file):
    """R4: manager marks an item under maintenance; borrowing it is refused."""
    mark = run(["--today", "2026-03-20"], "2\n3\nPRJ-01\n6\n3\n", data_file)
    db = read_db(data_file)
    prj01 = item_by_id(db, "PRJ-01")
    mark_ok = mark.returncode == 0 and prj01["status"] == "under maintenance"

    attempt = run(["--today", "2026-03-20"], "1\nBob\n2\nPRJ-01\n4\n3\n", data_file)
    db = read_db(data_file)
    prj01_after = item_by_id(db, "PRJ-01")
    refused = "under maintenance and cannot be borrowed" in attempt.stdout
    ok = (
        mark_ok
        and refused
        and prj01_after["status"] == "under maintenance"
        and not [loan for loan in db["loans"] if loan["item_id"] == "PRJ-01"]
    )
    # R4 (reverse): ending maintenance makes the item borrowable again.
    clear = run(["--today", "2026-03-20"], "2\n4\nPRJ-01\n6\n3\n", data_file)
    cleared_db = read_db(data_file)
    cleared_status = item_by_id(cleared_db, "PRJ-01")["status"]
    reborrow = run(["--today", "2026-03-20"], "1\nBob\n2\nPRJ-01\n4\n3\n", data_file)
    reborrow_db = read_db(data_file)
    clear_ok = (
        clear.returncode == 0
        and cleared_status == "available"
        and "OK: Bob borrowed PRJ-01" in reborrow.stdout
        and item_by_id(reborrow_db, "PRJ-01")["status"] == "on loan"
    )

    record(
        "R4  maintenance item cannot be borrowed (clear refusal)",
        ok and clear_ok,
        [
            "PRJ-01 status after manager action: %s" % prj01["status"],
            "refusal message present: %s" % ("yes" if refused else "no"),
            "PRJ-01 status after refused borrow: %s" % prj01_after["status"],
            "loans created for PRJ-01: %d"
            % len([loan for loan in db["loans"] if loan["item_id"] == "PRJ-01"]),
            "ending maintenance makes PRJ-01 borrowable again: %s (status %s)"
            % ("yes" if clear_ok else "no", cleared_status),
        ],
    )


def check_edge_cases(data_file):
    """Non-existent item, already-on-loan item, return of a non-loaned item,
    and invalid menu input."""
    missing = run(["--today", "2026-03-20"], "1\nBob\n2\nNOPE-99\n4\n3\n", data_file)
    missing_ok = "No item with ID" in missing.stdout

    on_loan = run(["--today", "2026-03-20"], "1\nBob\n2\nCAM-02\n4\n3\n", data_file)
    on_loan_ok = "already on loan to Alice" in on_loan.stdout

    not_loaned = run(["--today", "2026-03-20"], "2\n2\nTRP-01\n6\n3\n", data_file)
    not_loaned_ok = "is not on loan" in not_loaned.stdout

    invalid = run(["--today", "2026-03-20"], "9\nabc\n3\n", data_file)
    invalid_ok = (
        invalid.returncode == 0
        and invalid.stdout.count("Invalid choice") == 2
        and "Bye." in invalid.stdout
    )

    db = read_db(data_file)
    no_side_effects = (
        item_by_id(db, "TRP-01")["status"] == "available"
        and not [loan for loan in db["loans"] if loan["item_id"] == "TRP-01"]
    )
    record(
        "EDGE non-existent item, already-on-loan item, return of non-loaned item, invalid input",
        missing_ok and on_loan_ok and not_loaned_ok and invalid_ok and no_side_effects,
        [
            "borrow NOPE-99 refused: %s" % ("yes" if missing_ok else "no"),
            "borrow CAM-02 (on loan) refused: %s" % ("yes" if on_loan_ok else "no"),
            "return TRP-01 (not on loan) refused: %s" % ("yes" if not_loaned_ok else "no"),
            "invalid menu input handled, exit code %d: %s"
            % (invalid.returncode, "yes" if invalid_ok else "no"),
            "no side effects on TRP-01: %s" % ("yes" if no_side_effects else "no"),
        ],
    )


def check_persistence(tmpdir):
    """Borrow, exit the process, restart, and confirm the loan is still there."""
    persist_file = os.path.join(tmpdir, "persist.json")
    run(["--reset"], data_file=persist_file)

    first = run(
        ["--today", "2026-04-01"], "1\nCara\n2\nAUD-01\n4\n3\n", data_file=persist_file
    )
    # The process above has now exited; the next call is a brand-new process.
    second = run(["--loans"], data_file=persist_file)
    third = run(["--list"], data_file=persist_file)

    ok = (
        first.returncode == 0
        and "OK: Cara borrowed AUD-01" in first.stdout
        and second.returncode == 0
        and "AUD-01" in second.stdout
        and "Cara" in second.stdout
        and "2026-04-08" in second.stdout
        and "on loan" in third.stdout
    )
    record(
        "PERSIST loan survives process exit and restart",
        ok,
        [
            "run 1 (borrow, then exit): %s" % line_with("OK:", first.stdout),
            "run 2 (new process, --loans): %s"
            % " | ".join(line.strip() for line in second.stdout.strip().splitlines()),
            "run 3 (new process, --list) shows AUD-01 on loan: %s"
            % ("yes" if "on loan" in third.stdout else "no"),
            "data file: %s" % persist_file,
        ],
    )


# --------------------------------------------------------------------------
# Main
# --------------------------------------------------------------------------

def main():
    say("Equipment lending - automated evidence")
    say("=" * 60)
    say("app under test : %s" % APP)
    say("python         : %s" % sys.version.split()[0])
    say("command        : %s %s" % (os.path.basename(sys.executable), os.path.basename(__file__)))
    say()

    tmpdir = tempfile.mkdtemp(prefix="lending_evidence_")
    data_file = os.path.join(tmpdir, "data.json")
    say("temporary data file: %s" % data_file)
    say()

    check_environment()
    check_seed(data_file)
    check_r1(data_file)
    check_r2(data_file)
    check_r3(data_file)
    check_r4(data_file)
    check_edge_cases(data_file)
    check_persistence(tmpdir)

    passed = sum(1 for _, ok in _results if ok)
    total = len(_results)
    say("=" * 60)
    say("SUMMARY: %d/%d checks passed" % (passed, total))
    for name, ok in _results:
        say("  %s  %s" % ("PASS" if ok else "FAIL", name))
    say("=" * 60)

    # Leave no scratch directories behind (the paths above are for the record).
    shutil.rmtree(tmpdir, ignore_errors=True)
    say("temporary data directory removed: %s" % tmpdir)
    say("=" * 60)

    with open(REPORT_PATH, "w", encoding="utf-8") as handle:
        handle.write("\n".join(_lines) + "\n")
    print()
    print("Report written to %s" % REPORT_PATH)

    return 0 if passed == total else 1


if __name__ == "__main__":
    sys.exit(main())
