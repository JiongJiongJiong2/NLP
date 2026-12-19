#!/usr/bin/env python3
"""
Independent CLI-level verification of reimbursement.py (QA, request-verify-rules).

Unlike selfcheck.py (which imports the app and calls its functions in-process),
this script drives the app as a *separate process* for every step, so what it
prints is real command output: the exact argv, stdout, stderr and exit code.

    python3 qa_verify.py            # throw-away data file in a temp directory
    python3 qa_verify.py --keep     # keep the temp directory and print its path

Exit code 0 = every check passed, 1 = at least one check failed.
Python 3 standard library only; no network access.
"""

import argparse
import ast
import json
import os
import shutil
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "reimbursement.py")
RESULTS = []


def run(data, *args):
    """Run one app command in a fresh process and echo the real transcript."""
    cmd = [sys.executable, APP, "--data", data] + list(args)
    proc = subprocess.run(cmd, capture_output=True, text=True)
    print("\n$ python3 reimbursement.py --data <data> " + " ".join(args))
    out = (proc.stdout or "").rstrip()
    err = (proc.stderr or "").rstrip()
    if out:
        print(out)
    if err:
        print("[stderr] " + err)
    print("[exit %d]" % proc.returncode)
    return proc


def check(name, cond, detail=""):
    RESULTS.append((name, bool(cond)))
    print("[%s] %s%s" % ("PASS" if cond else "FAIL", name,
                        ("  -> " + detail) if (detail and not cond) else ""))
    return bool(cond)


def row(text, cid):
    """Return the table row whose first column is cid ('' if absent)."""
    for line in text.splitlines():
        parts = line.split()
        if parts and parts[0] == cid:
            return line
    return ""


def main():
    ap = argparse.ArgumentParser(description="Independent CLI verification.")
    ap.add_argument("--keep", action="store_true", help="keep the temp data directory")
    opts = ap.parse_args()

    tmpdir = tempfile.mkdtemp(prefix="reimb-qa-")
    data = os.path.join(tmpdir, "data.json")
    print("=" * 78)
    print("Independent CLI verification of reimbursement.py")
    print("Data file: %s" % data)
    print("=" * 78)

    # ---------------------------------------------------------- baseline
    print("\n-- Baseline: seeded mock data and budget --")
    p = run(data, "budget")
    check("baseline: semester budget HKD 5,000.00 shown", "HKD 5,000.00" in p.stdout, p.stdout)
    check("baseline: committed HKD 550.00 (approved + paid)", "HKD 550.00" in p.stdout, p.stdout)
    check("baseline: remaining HKD 4,450.00", "HKD 4,450.00" in p.stdout, p.stdout)
    check("baseline: data file created on first run", os.path.exists(data))

    # ------------------------------------------- Rule 1: own-claims view
    print("\n-- Rule 1: a member sees only their own claims --")
    p = run(data, "my-claims", "--member", "M1")
    check("R1: M1 view shows M1's own claims C1 and C2",
          "C1" in p.stdout and "C2" in p.stdout, p.stdout)
    check("R1: M1 view does NOT show M2's claims C3 and C4",
          "C3" not in p.stdout and "C4" not in p.stdout, p.stdout)
    check("R1: status is shown for each claim",
          "waiting" in p.stdout and "approved" in p.stdout, p.stdout)
    p = run(data, "my-claims", "--member", "M2")
    check("R1: M2 view shows C3 and C4 and hides M1's C1",
          "C3" in p.stdout and "C4" in p.stdout and "C1" not in p.stdout, p.stdout)

    # --------------------------------------- Rule 1: submission + fields
    print("\n-- Rule 1: submit a claim (amount, category, date, purpose) --")
    p = run(data, "submit", "--member", "M1", "--amount", "45.50",
            "--category", "Printing", "--date", "2026-09-12",
            "--purpose", "Flyers for open day")
    check("R1: valid claim accepted (exit 0)", p.returncode == 0, p.stdout + p.stderr)
    check("R1: new claim stored as WAITING", "WAITING" in p.stdout, p.stdout)
    check("R1: claim id C8 allocated", "C8" in p.stdout, p.stdout)
    p = run(data, "my-claims", "--member", "M1")
    check("R1: new claim appears in the member's own view with its amount",
          "C8" in p.stdout and "HKD 45.50" in p.stdout, p.stdout)

    print("\n-- Rule 1: invalid submissions are refused --")
    bad = [
        ("non-numeric amount", {"--amount": "abc"}),
        ("zero amount", {"--amount": "0"}),
        ("negative amount", {"--amount": "-5"}),
        ("three decimal places", {"--amount": "1.234"}),
        ("bad date", {"--date": "12/09/2026"}),
        ("blank purpose", {"--purpose": "   "}),
        ("blank category", {"--category": "  "}),
    ]
    for label, override in bad:
        fields = {"--member": "M1", "--amount": "10", "--category": "Printing",
                  "--date": "2026-09-12", "--purpose": "x"}
        fields.update(override)
        argv = ["submit"]
        for key, value in fields.items():
            argv += [key, value]
        p = run(data, *argv)
        check("R1: refused %s (exit 1 + Refused: message)" % label,
              p.returncode == 1 and "Refused:" in p.stdout, p.stdout + p.stderr)

    # ------------------------------------------ Rule 2: three-waiting cap
    print("\n-- Rule 2: at most three waiting claims per member --")
    # M1 now has C1 + C8 waiting = 2.
    p = run(data, "submit", "--member", "M1", "--amount", "10",
            "--category", "Stationery", "--date", "2026-09-12", "--purpose", "Pens")
    check("R2: third waiting claim accepted (exit 0)", p.returncode == 0, p.stdout)
    p = run(data, "submit", "--member", "M1", "--amount", "10",
            "--category", "Stationery", "--date", "2026-09-12", "--purpose", "Glue")
    check("R2: fourth waiting claim refused (exit 1)", p.returncode == 1, p.stdout)
    check("R2: refusal message names the limit of 3", "limit is 3" in p.stdout, p.stdout)
    check("R2: refusal message lists the waiting claim ids",
          "C1" in p.stdout and "C8" in p.stdout, p.stdout)
    p = run(data, "my-claims", "--member", "M1")
    check("R2: refused claim was not stored", "Glue" not in p.stdout, p.stdout)
    check("R2: M1 still has exactly 3 waiting claims",
          p.stdout.count("waiting") == 3, p.stdout)
    p = run(data, "my-claims", "--member", "M3")
    check("R2: another member is unaffected by M1's limit",
          "C5" in p.stdout and "C7" in p.stdout, p.stdout)

    # ------------------------------------------- Rule 4: budget guard
    print("\n-- Rule 4: budget guard (committed = approved + paid) --")
    p = run(data, "approve", "C4")
    check("R4: over-budget approval refused (exit 1)", p.returncode == 1, p.stdout)
    check("R4: WARNING shown to the treasurer", "WARNING" in p.stdout, p.stdout)
    check("R4: warning names the would-be total HKD 5,350.00",
          "5,350.00" in p.stdout, p.stdout)
    check("R4: warning says the total exceeds the budget", "exceeds" in p.stdout, p.stdout)
    p = run(data, "claims")
    check("R4: C4 stays WAITING after the warning",
          "waiting" in row(p.stdout, "C4"), row(p.stdout, "C4"))
    p = run(data, "budget")
    check("R4: committed total unchanged at HKD 550.00", "HKD 550.00" in p.stdout, p.stdout)
    check("R4: remaining budget unchanged at HKD 4,450.00",
          "HKD 4,450.00" in p.stdout, p.stdout)

    # ------------------------------------- Rule 3: treasurer transitions
    print("\n-- Rule 3: approve / reject / mark paid; paid is terminal --")
    p = run(data, "approve", "C1")
    check("R3: approve a waiting claim (exit 0)",
          p.returncode == 0 and "Approved" in p.stdout, p.stdout)
    p = run(data, "approve", "C1")
    check("R3: approving an already-approved claim refused",
          p.returncode == 1 and "APPROVED" in p.stdout, p.stdout)
    p = run(data, "pay", "C1")
    check("R3: mark an approved claim as paid (exit 0)",
          p.returncode == 0 and "PAID" in p.stdout, p.stdout)
    p = run(data, "approve", "C1")
    check("R3: approving a PAID claim refused",
          p.returncode == 1 and "already PAID" in p.stdout, p.stdout)
    p = run(data, "pay", "C1")
    check("R3: paying a PAID claim again refused",
          p.returncode == 1 and "already PAID" in p.stdout, p.stdout)
    p = run(data, "reject", "C1")
    check("R3: rejecting a PAID claim refused", p.returncode == 1, p.stdout)
    p = run(data, "pay", "C7")
    check("R3: paying a still-WAITING claim refused",
          p.returncode == 1 and "WAITING" in p.stdout, p.stdout)
    p = run(data, "reject", "C5", "--reason", "no receipt")
    check("R3: reject a waiting claim (exit 0)",
          p.returncode == 0 and "Rejected" in p.stdout, p.stdout)
    p = run(data, "approve", "C5")
    check("R3: approving a REJECTED claim refused",
          p.returncode == 1 and "REJECTED" in p.stdout, p.stdout)
    p = run(data, "approve", "C999")
    check("R3: unknown claim id refused", p.returncode == 1, p.stdout)

    # ------------------------------- Persistence across fresh processes
    print("\n-- Persistence: every command above was a separate process --")
    p = run(data, "budget")
    check("R5: fresh process sees committed HKD 670.00 (550 + C1 120)",
          "HKD 670.00" in p.stdout, p.stdout)
    check("R5: fresh process sees remaining HKD 4,330.00",
          "HKD 4,330.00" in p.stdout, p.stdout)
    p = run(data, "claims")
    check("R5: C1 persisted as paid", "paid" in row(p.stdout, "C1"), row(p.stdout, "C1"))
    check("R5: C5 persisted as rejected", "rejected" in row(p.stdout, "C5"), row(p.stdout, "C5"))
    check("R5: C4 persisted as waiting", "waiting" in row(p.stdout, "C4"), row(p.stdout, "C4"))
    with open(data, "r", encoding="utf-8") as fh:
        saved = json.load(fh)
    check("R5: data file is valid JSON holding all 9 claims",
          len(saved["claims"]) == 9, str(len(saved["claims"])))

    # ------------------------------------- Offline / standard library only
    print("\n-- Offline: standard library only, no network modules --")
    with open(APP, "r", encoding="utf-8") as fh:
        tree = ast.parse(fh.read())
    imported = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            imported.update(a.name.split(".")[0] for a in node.names)
        elif isinstance(node, ast.ImportFrom) and node.module:
            imported.add(node.module.split(".")[0])
    allowed = {"argparse", "json", "os", "sys", "tempfile", "datetime",
               "decimal", "__future__"}
    check("R5: app imports only standard-library modules",
          imported <= allowed, str(sorted(imported - allowed)))
    check("R5: app imports no network modules",
          not (imported & {"socket", "urllib", "http", "ssl", "requests",
                           "ftplib", "smtplib", "asyncio"}),
          str(sorted(imported)))

    # ------------------------------------------- documented gap, not a fail
    print("\n-- Documented gap (see QA_REPORT.md G-1) --")
    p = run(data, "my-claims", "--member", "M2")
    print("[OBSERVED] the CLI has no authentication: any caller can read another")
    print("           member's claims by passing --member. Isolation is enforced by")
    print("           the interactive member menu only. Disclosed in README assumption 8.")

    # ------------------------------------------------------------ summary
    passed = sum(1 for _, ok in RESULTS if ok)
    failed = len(RESULTS) - passed
    print("\n" + "=" * 78)
    print("RESULT: %d passed, %d failed, %d checks total" % (passed, failed, len(RESULTS)))
    if opts.keep:
        print("Temp data directory kept: %s" % tmpdir)
    else:
        shutil.rmtree(tmpdir, ignore_errors=True)
    print("=" * 78)
    return 0 if failed == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
