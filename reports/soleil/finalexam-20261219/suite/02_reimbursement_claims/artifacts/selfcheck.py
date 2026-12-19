#!/usr/bin/env python3
"""
Self-check for the reimbursement app.

Runs entirely offline with the Python 3 standard library. It works on a
throw-away data file in a temporary directory, so your real
reimbursement_data.json is never touched.

    python3 selfcheck.py

Prints one [PASS]/[FAIL] line per check and exits non-zero if anything fails.
"""

import ast
import os
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import reimbursement as app  # noqa: E402

RESULTS = []


def check(name, condition, detail=""):
    RESULTS.append((name, bool(condition), detail))
    print("[%s] %s%s" % ("PASS" if condition else "FAIL", name,
                        ("  -> " + detail) if (detail and not condition) else ""))
    return bool(condition)


def fresh_store(tmpdir, name="data.json"):
    store = app.Store(os.path.join(tmpdir, name))
    store.load()
    return store


def main():
    tmpdir = tempfile.mkdtemp(prefix="reimb-selfcheck-")
    store = fresh_store(tmpdir)
    data = store.data

    print("=" * 78)
    print("Reimbursement app self-check (temporary data file: %s)" % store.path)
    print("=" * 78)

    # ---------------------------------------------------------------- seed
    print("\n-- Seed data --")
    check("seed: semester budget is HKD 5,000.00",
          data["budget_cents"] == 500_000, str(data["budget_cents"]))
    members = [m for m in data["members"] if m["role"] == "member"]
    check("seed: three mock members plus a treasurer account",
          len(members) == 3 and any(m["role"] == "treasurer" for m in data["members"]),
          str([m["id"] for m in data["members"]]))
    check("seed: mock claims exist in several states",
          {"waiting", "approved", "rejected", "paid"} <= {c["status"] for c in data["claims"]},
          str(sorted({c["status"] for c in data["claims"]})))
    check("seed: committed total = approved + paid = HKD 550.00",
          app.committed_cents(data) == 55_000, app.fmt_money(app.committed_cents(data)))

    # ------------------------------------------------------- G1 submission
    print("\n-- Rule 1: submit a claim and see only your own claims --")
    ok, msg, claim = app.submit_claim(data, "M1", "45.50", "Printing",
                                      "2026-09-12", "Flyers for open day")
    check("G1.1 valid claim accepted", ok, msg)
    check("G1.2 claim stored as waiting with all four fields",
          claim is not None and claim["status"] == "waiting"
          and claim["amount_cents"] == 4550 and claim["category"] == "Printing"
          and claim["expense_date"] == "2026-09-12"
          and claim["purpose"] == "Flyers for open day",
          str(claim))
    own = app.member_claims(data, "M1")
    check("G1.3 member view contains only that member's claims",
          own and all(c["member_id"] == "M1" for c in own)
          and not any(c["id"] == "C3" for c in own),
          str([c["id"] for c in own]))
    check("G1.4 member view shows a status for every claim",
          all(c["status"] in app.STATUSES for c in own))

    for label, args in [
        ("non-numeric amount", ("M1", "abc", "Printing", "2026-09-12", "x")),
        ("zero amount", ("M1", "0", "Printing", "2026-09-12", "x")),
        ("negative amount", ("M1", "-5", "Printing", "2026-09-12", "x")),
        ("three decimal places", ("M1", "1.234", "Printing", "2026-09-12", "x")),
        ("bad date", ("M1", "10", "Printing", "12/09/2026", "x")),
        ("empty purpose", ("M1", "10", "Printing", "2026-09-12", "   ")),
        ("empty category", ("M1", "10", "  ", "2026-09-12", "x")),
        ("unknown member", ("M9", "10", "Printing", "2026-09-12", "x")),
        ("treasurer submitting", ("TREASURER", "10", "Printing", "2026-09-12", "x")),
    ]:
        ok, msg, _ = app.submit_claim(data, *args)
        check("G1.5 refused: %s" % label, not ok and msg.startswith("Refused:"), msg)

    # ------------------------------------------------------ G2 waiting cap
    print("\n-- Rule 2: at most three waiting claims per member --")
    # M1 currently has C1 + the claim from G1.1 = 2 waiting.
    ok, msg, _ = app.submit_claim(data, "M1", "10", "Stationery", "2026-09-12", "Pens")
    check("G2.1 third waiting claim accepted", ok, msg)
    check("G2.2 member now has exactly 3 waiting claims",
          len(app.waiting_claims(data, "M1")) == 3,
          str(len(app.waiting_claims(data, "M1"))))
    ok, msg, _ = app.submit_claim(data, "M1", "10", "Stationery", "2026-09-12", "Glue")
    check("G2.3 fourth waiting claim refused", not ok, msg)
    check("G2.4 refusal message explains the limit",
          "3" in msg and "waiting" in msg.lower() and "limit" in msg.lower(), msg)
    check("G2.5 refused claim was not stored",
          len(app.waiting_claims(data, "M1")) == 3)

    # Rejected claims must not count towards the limit.
    m1_waiting = app.waiting_claims(data, "M1")
    # Reject the newest one so that C1 stays waiting for the rule 3 checks below.
    ok, msg = app.reject_claim(data, m1_waiting[-1]["id"], "duplicate receipt")
    check("G2.6 treasurer can reject a waiting claim", ok, msg)
    check("G2.7 rejected claim no longer counts as waiting",
          len(app.waiting_claims(data, "M1")) == 2,
          str(len(app.waiting_claims(data, "M1"))))
    ok, msg, _ = app.submit_claim(data, "M1", "10", "Stationery", "2026-09-12", "Glue")
    check("G2.8 submission allowed again after a rejection", ok, msg)
    check("G2.9 other members are unaffected by M1's limit",
          len(app.waiting_claims(data, "M3")) == 2,
          str(len(app.waiting_claims(data, "M3"))))

    # ------------------------------------------------- G3 treasurer moves
    print("\n-- Rule 3: approve / reject / mark paid, paid is terminal --")
    ok, msg = app.approve_claim(data, "C1")
    check("G3.1 approve a waiting claim", ok and app.find_claim(data, "C1")["status"] == "approved", msg)
    ok, msg = app.approve_claim(data, "C1")
    check("G3.2 approving an already-approved claim refused", not ok, msg)
    ok, msg = app.pay_claim(data, "C1")
    check("G3.3 mark an approved claim as paid", ok and app.find_claim(data, "C1")["status"] == "paid", msg)
    ok, msg = app.approve_claim(data, "C1")
    check("G3.4 approving a paid claim refused", not ok and "PAID" in msg, msg)
    ok, msg = app.pay_claim(data, "C1")
    check("G3.5 paying a paid claim refused", not ok and "PAID" in msg, msg)
    ok, msg = app.reject_claim(data, "C1")
    check("G3.6 rejecting a paid claim refused", not ok, msg)
    ok, msg = app.pay_claim(data, "C5")
    check("G3.7 paying a still-waiting claim refused", not ok and "WAITING" in msg, msg)
    ok, msg = app.reject_claim(data, "C5", "no receipt")
    check("G3.8 reject a waiting claim", ok and app.find_claim(data, "C5")["status"] == "rejected", msg)
    ok, msg = app.approve_claim(data, "C5")
    check("G3.9 approving a rejected claim refused", not ok and "REJECTED" in msg, msg)
    ok, msg = app.approve_claim(data, "C999")
    check("G3.10 unknown claim id refused", not ok, msg)

    # ---------------------------------------------------- G4 budget guard
    print("\n-- Rule 4: budget guard (committed = approved + paid) --")
    committed_before = app.committed_cents(data)
    check("G4.1 committed total counts approved + paid only",
          committed_before == 30_000 + 25_000 + 12_000,
          app.fmt_money(committed_before))
    check("G4.2 remaining budget is reported",
          app.remaining_cents(data) == 500_000 - committed_before,
          app.fmt_money(app.remaining_cents(data)))
    ok, msg = app.approve_claim(data, "C4")  # HKD 4,800.00 waiting claim
    check("G4.3 over-budget approval refused", not ok, msg)
    check("G4.4 warning names the budget and the excess",
          "WARNING" in msg and "5,000.00" in msg and "exceeds" in msg, msg)
    check("G4.5 claim stays waiting after the warning",
          app.find_claim(data, "C4")["status"] == "waiting",
          app.find_claim(data, "C4")["status"])
    check("G4.6 committed total unchanged after the warning",
          app.committed_cents(data) == committed_before,
          app.fmt_money(app.committed_cents(data)))

    # Boundary: spending exactly to the budget is allowed, one cent more is not.
    ok, msg, exact = app.submit_claim(data, "M2", "4330.00", "Venue",
                                      "2026-09-13", "Exact remaining budget")
    check("G4.7 claim for exactly the remaining budget accepted", ok, msg)
    ok, msg = app.approve_claim(data, exact["id"])
    check("G4.8 approval that lands exactly on HKD 5,000.00 allowed",
          ok and app.committed_cents(data) == 500_000, msg)
    check("G4.9 remaining budget is now HKD 0.00",
          app.remaining_cents(data) == 0, app.fmt_money(app.remaining_cents(data)))
    ok, msg, tiny = app.submit_claim(data, "M2", "0.01", "Other", "2026-09-13", "One cent over")
    ok2, msg2 = app.approve_claim(data, tiny["id"])
    check("G4.10 one cent over budget refused", ok and not ok2 and "WARNING" in msg2, msg2)
    check("G4.11 over-budget claim still waiting",
          app.find_claim(data, tiny["id"])["status"] == "waiting")

    # --------------------------------------------------- G5 persistence
    print("\n-- Persistence and offline constraints --")
    store.save()
    reloaded = app.Store(store.path)
    reloaded.load()
    check("G5.1 data file exists on disk", os.path.exists(store.path))
    check("G5.2 reload from disk keeps every claim",
          len(reloaded.data["claims"]) == len(data["claims"]),
          "%d vs %d" % (len(reloaded.data["claims"]), len(data["claims"])))
    check("G5.3 reload from disk keeps every status",
          [c["status"] for c in reloaded.data["claims"]]
          == [c["status"] for c in data["claims"]])
    check("G5.4 reload from disk keeps the committed total",
          app.committed_cents(reloaded.data) == app.committed_cents(data))

    # A brand new process must see the same data.
    script = os.path.join(HERE, "reimbursement.py")
    proc = subprocess.run(
        [sys.executable, script, "--data", store.path, "budget"],
        capture_output=True, text=True,
    )
    check("G5.5 fresh process reads the same data file",
          proc.returncode == 0 and "HKD 5,000.00" in proc.stdout
          and "HKD 0.00" in proc.stdout,
          (proc.stdout + proc.stderr).strip())
    proc = subprocess.run(
        [sys.executable, script, "--data", store.path, "my-claims", "--member", "M1"],
        capture_output=True, text=True,
    )
    check("G5.6 fresh process shows only M1's claims",
          proc.returncode == 0 and "C3" not in proc.stdout and "C1" in proc.stdout,
          (proc.stdout + proc.stderr).strip())

    # Standard library only: inspect the imports of the app.
    with open(script, "r", encoding="utf-8") as fh:
        tree = ast.parse(fh.read())
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module.split(".")[0])
    allowed = {"argparse", "json", "os", "sys", "tempfile", "datetime", "decimal", "__future__"}
    check("G5.7 app imports only standard-library modules",
          imported <= allowed, str(sorted(imported - allowed)))
    check("G5.8 app imports no network modules",
          not (imported & {"socket", "urllib", "http", "requests", "ssl"}),
          str(sorted(imported)))

    # ------------------------------------------------------------ summary
    passed = sum(1 for _, ok, _ in RESULTS if ok)
    failed = len(RESULTS) - passed
    print("\n" + "=" * 78)
    print("RESULT: %d passed, %d failed, %d checks total" % (passed, failed, len(RESULTS)))
    print("Temporary data file used: %s" % store.path)
    print("=" * 78)
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
