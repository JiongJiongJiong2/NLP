#!/usr/bin/env python3
"""Self-check for the equipment lending app.

Exercises every rule against a temporary data file (the real data file is
never touched) and prints one PASS/FAIL line per check. Exits 0 when all
checks pass, 1 otherwise.

Run:  python3 selfcheck.py
"""

import json
import os
import sys
import tempfile
from datetime import date, timedelta

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lending  # noqa: E402

FAILURES = []


def check(name, ok, detail=""):
    if ok:
        print("PASS  " + name)
    else:
        print("FAIL  " + name)
        if detail:
            print("      " + str(detail))
        FAILURES.append(name)


def main():
    tmp = tempfile.mkdtemp(prefix="lending-selfcheck-")
    path = os.path.join(tmp, "equipment.json")
    day = date(2026, 1, 10)          # fixed "today" so results are repeatable
    try:
        # ---- seed data -------------------------------------------------
        state, notice = lending.load_state(path)
        check("seed: missing data file is created with 10 mock items",
              len(state["items"]) == 10 and notice is not None,
              "items=%d notice=%r" % (len(state["items"]), notice))
        ids = [item["id"] for item in state["items"]]
        check("seed: every item has a unique ID", len(set(ids)) == len(ids), ids)
        check("seed: every item has a name, category and valid status",
              all(item["name"] and item["category"] and item["status"] in lending.STATUSES
                  for item in state["items"]))
        check("seed: mock data already shows more than one status",
              len({item["status"] for item in state["items"]}) >= 2,
              sorted({item["status"] for item in state["items"]}))

        # ---- rule 1: available list + 7-day loan -----------------------
        available_ids = [item["id"] for item in lending.available_items(state)]
        check("rule 1: available list excludes the maintenance item",
              "CAM-03" not in available_ids and len(available_ids) == 9,
              available_ids)

        ok, message = lending.borrow_item(state, "CAM-01", "Alice", today=day)
        loan = lending.loan_for_item(state, "CAM-01")
        check("rule 1: borrowing an available item succeeds", ok, message)
        check("rule 1: loan records borrower, borrow date and due date",
              loan is not None
              and loan["borrower"] == "Alice"
              and loan["borrow_date"] == "2026-01-10"
              and loan["due_date"] == "2026-01-17",
              loan)
        check("rule 1: loan is exactly 7 days",
              loan is not None
              and (lending.parse_date(loan["due_date"])
                   - lending.parse_date(loan["borrow_date"])).days == 7,
              loan)
        check("rule 1: borrowed item leaves the available list and is on loan",
              "CAM-01" not in [i["id"] for i in lending.available_items(state)]
              and lending.find_item(state, "CAM-01")["status"] == lending.ON_LOAN)

        ok, message = lending.borrow_item(state, "CAM-01", "Bob", today=day)
        check("rule 1: an item already on loan cannot be borrowed again",
              not ok and "already on loan" in message, message)

        # ---- rule 2: maximum two items per member ----------------------
        ok, message = lending.borrow_item(state, "MIC-01", "Alice", today=day)
        check("rule 2: a second item can be borrowed", ok, message)

        before = json.dumps(state, sort_keys=True)
        ok, message = lending.borrow_item(state, "PRJ-01", "Alice", today=day)
        check("rule 2: a third item is refused with a clear message",
              not ok and "maximum" in message and "2" in message, message)
        check("rule 2: the refusal does not change stored state",
              json.dumps(state, sort_keys=True) == before
              and len(lending.loans_of(state, "Alice")) == 2
              and lending.find_item(state, "PRJ-01")["status"] == lending.AVAILABLE)

        ok, message = lending.borrow_item(state, "PRJ-01", "Bob", today=day)
        check("rule 2: the limit is per member, not global", ok, message)

        # ---- rule 4: maintenance blocks borrowing ----------------------
        ok, message = lending.borrow_item(state, "CAM-03", "Carol", today=day)
        check("rule 4: a maintenance item cannot be borrowed",
              not ok and "maintenance" in message, message)
        check("rule 4: maintenance item is excluded from the available list",
              "CAM-03" not in [i["id"] for i in lending.available_items(state)])

        ok, message = lending.set_maintenance(state, "PRJ-02", True)
        check("rule 4: manager can mark an item under maintenance",
              ok and lending.find_item(state, "PRJ-02")["status"] == lending.MAINTENANCE,
              message)
        ok, message = lending.borrow_item(state, "PRJ-02", "Carol", today=day)
        check("rule 4: newly marked maintenance item is not borrowable",
              not ok and "maintenance" in message, message)

        ok, message = lending.set_maintenance(state, "CAM-01", True)
        check("rule 4: an item on loan cannot be marked under maintenance",
              not ok and "on loan" in message, message)

        # ---- rule 3: outstanding loans, overdue flag, returns ----------
        table = lending.format_loans(state, today=day)
        check("rule 3: manager list shows all outstanding loans",
              all(item_id in table for item_id in ("CAM-01", "MIC-01", "PRJ-01"))
              and "Alice" in table and "Bob" in table, table)
        check("rule 3: no loan is flagged overdue before its due date",
              "OVERDUE" not in table, table)

        # Make one loan overdue by moving its due date into the past, then
        # reload from disk so the check runs on persisted data.
        for row in state["loans"]:
            if row["item_id"] == "CAM-01":
                row["due_date"] = (day - timedelta(days=1)).isoformat()
        lending.save_state(state, path)
        state, notice = lending.load_state(path)
        overdue_loan = lending.loan_for_item(state, "CAM-01")
        check("rule 3: overdue loan is detected by comparing due date to today",
              lending.is_overdue(overdue_loan, today=day)
              and not lending.is_overdue(lending.loan_for_item(state, "MIC-01"), today=day),
              overdue_loan)
        table = lending.format_loans(state, today=day)
        check("rule 3: overdue loan is flagged in the manager list",
              "OVERDUE" in table and table.count("OVERDUE") == 1, table)

        ok, message = lending.return_item(state, "MIC-01", today=day)
        check("rule 3: recording a return frees the item",
              ok
              and lending.find_item(state, "MIC-01")["status"] == lending.AVAILABLE
              and lending.loan_for_item(state, "MIC-01") is None, message)
        check("rule 3: returned item is back in the available list",
              "MIC-01" in [i["id"] for i in lending.available_items(state)])

        ok, message = lending.return_item(state, "MIC-01", today=day)
        check("rule 3: returning an item that is not on loan is refused",
              not ok and "not on loan" in message, message)

        # ---- persistence ----------------------------------------------
        lending.save_state(state, path)
        reloaded, notice = lending.load_state(path)
        check("persistence: loans survive a reload from disk",
              notice is None
              and len(reloaded["loans"]) == 2
              and lending.find_item(reloaded, "CAM-01")["status"] == lending.ON_LOAN
              and lending.find_item(reloaded, "MIC-01")["status"] == lending.AVAILABLE,
              reloaded["loans"])
        check("persistence: maintenance marks survive a reload from disk",
              lending.find_item(reloaded, "PRJ-02")["status"] == lending.MAINTENANCE
              and lending.find_item(reloaded, "CAM-03")["status"] == lending.MAINTENANCE)
        check("persistence: reloaded loan keeps its borrower and due date",
              lending.loan_for_item(reloaded, "CAM-01")["borrower"] == "Alice"
              and lending.loan_for_item(reloaded, "CAM-01")["due_date"] == "2026-01-09")

        # ---- graceful handling of a corrupt file ----------------------
        corrupt_path = os.path.join(tmp, "corrupt.json")
        with open(corrupt_path, "w", encoding="utf-8") as handle:
            handle.write("{ this is not json ")
        recovered, notice = lending.load_state(corrupt_path)
        backups = [name for name in os.listdir(tmp) if name.startswith("corrupt.json.corrupt-")]
        check("persistence: corrupt data file is recovered without crashing",
              notice is not None and len(recovered["items"]) == 10
              and recovered["loans"] == [] and len(backups) == 1,
              "notice=%r backups=%r" % (notice, backups))
        check("persistence: recovered file is valid JSON on disk",
              isinstance(json.load(open(corrupt_path, encoding="utf-8")), dict))

        # ---- data file is not left behind in the project folder -------
        check("isolation: self-check used a temporary data file only",
              os.path.abspath(path).startswith(os.path.abspath(tmp)))
    finally:
        import shutil
        shutil.rmtree(tmp, ignore_errors=True)

    print("")
    if FAILURES:
        print("RESULT: %d check(s) FAILED" % len(FAILURES))
        for name in FAILURES:
            print("  - " + name)
        return 1
    print("RESULT: all checks passed")
    return 0


if __name__ == "__main__":
    sys.exit(main())
