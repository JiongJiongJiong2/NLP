#!/usr/bin/env python3
"""Independent QA harness for workshop_app.py.

Written by QA, deliberately NOT reusing the developer's selfcheck.py, so that a
bug in the developer's own assertions cannot hide a bug in the app.

Every command runs the real CLI in a separate process against a scratch state
file inside a temporary directory. The delivered state.json (if one exists) is
never opened for writing; its existence and mtime are recorded before and after
and compared at the end.

Usage:  python3 verify_qa.py
Exit 0 = every check passed, 1 = at least one check failed.
"""

import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "workshop_app.py")
DELIVERED_STATE = os.path.join(HERE, "state.json")

results = []


def run(state_path, *args):
    """Run one CLI command in a fresh process; echo real output and exit code."""
    cmd = [sys.executable, APP, "--state", state_path] + list(args)
    proc = subprocess.run(cmd, capture_output=True, text=True)
    out = (proc.stdout + proc.stderr).strip()
    print("$ python3 workshop_app.py --state <scratch>/state.json " + " ".join(args))
    print(out if out else "(no output)")
    print("  [exit %d]" % proc.returncode)
    print()
    return proc.returncode, out


def check(rule, label, ok, detail=""):
    results.append((rule, label, bool(ok)))
    line = ("PASS" if ok else "FAIL") + " [%s] %s" % (rule, label)
    if not ok and detail:
        line += "\n        actual: " + str(detail).replace("\n", "\n        ")
    print(line)


def line_with(text, token):
    for line in text.splitlines():
        if token in line:
            return line
    return ""


def main():
    if not os.path.exists(APP):
        print("FATAL: workshop_app.py not found next to this script.")
        return 1

    delivered_before = None
    if os.path.exists(DELIVERED_STATE):
        delivered_before = (os.path.getsize(DELIVERED_STATE),
                            os.path.getmtime(DELIVERED_STATE))

    tmpdir = tempfile.mkdtemp(prefix="workshop-qa-")
    state = os.path.join(tmpdir, "state.json")
    print("Scratch state file: %s" % state)
    print("Delivered state.json present before run: %s" % bool(delivered_before))
    print()

    # ================= R1: view / register / cancel / status ==============
    print("=== R1: member views sessions, registers, cancels, sees status ===")
    rc, out = run(state, "sessions")
    check("R1", "sessions exits 0", rc == 0, out)
    check("R1", "exactly three sessions listed",
          len([l for l in out.splitlines() if re.match(r"\s+S\d\s", l)]) == 3, out)
    check("R1", "S1 seeded already full and flagged [FULL]",
          "[FULL]" in line_with(out, "S1"), line_with(out, "S1"))
    check("R1", "S2 seeded 1/4", "1/4" in line_with(out, "S2"), line_with(out, "S2"))
    check("R1", "S3 seeded 0/2", "0/2" in line_with(out, "S3"), line_with(out, "S3"))
    check("R1", "all three sessions carry a (mock) label",
          out.count("(mock)") == 3, out)

    rc, out = run(state, "sessions")
    check("R1", "seed happens only once (no re-seed note on second run)",
          "seeded mock data" not in out, out)

    rc, out = run(state, "register", "S2", "erin")
    check("R1", "register on a session with space -> CONFIRMED, exit 0",
          rc == 0 and "CONFIRMED" in out, out)

    rc, out = run(state, "status", "erin")
    check("R1", "status shows CONFIRMED for erin",
          rc == 0 and "CONFIRMED" in out and "S2" in out, out)

    rc, out = run(state, "cancel", "S2", "erin")
    check("R1", "cancel of a confirmed place succeeds, exit 0",
          rc == 0 and "cancelled" in out, out)

    rc, out = run(state, "status", "erin")
    check("R1", "status after cancel reports no registrations",
          "no registrations" in out, out)

    rc, out = run(state, "cancel", "S2", "erin")
    check("R1", "cancelling a non-registration is refused, exit 1",
          rc == 1, out)

    rc, out = run(state, "register", "S9", "erin")
    check("R1", "unknown session is refused, exit 1", rc == 1, out)

    # ================= R2: no duplicate registration ======================
    print("=== R2: duplicate registration for the same session is refused ===")
    rc, out = run(state, "register", "S2", "dana")
    check("R2", "duplicate of a confirmed place refused, exit 1",
          rc == 1 and "already registered" in out, out)

    rc, out = run(state, "register", "S2", "DANA")
    check("R2", "duplicate detected case-insensitively (DANA vs dana), exit 1",
          rc == 1, out)

    rc, out = run(state, "register", "S1", "frank")
    check("R2", "first registration on the full session joins waitlist at 1",
          rc == 0 and "position 1" in out, out)

    rc, out = run(state, "register", "S1", "frank")
    check("R2", "duplicate of a waiting-list place refused, exit 1",
          rc == 1 and "already on the waiting list" in out, out)

    # ================= R3: FIFO waitlist + auto promotion =================
    print("=== R3: FIFO waiting list, earliest waiter promoted on cancel ===")
    run(state, "register", "S1", "grace")
    rc, out = run(state, "register", "S1", "heidi")
    check("R3", "third waiter queued at position 3",
          rc == 0 and "position 3" in out, out)

    rc, out = run(state, "participants", "S1")
    check("R3", "waitlist listed in arrival order frank, grace, heidi",
          "1. frank" in out and "2. grace" in out and "3. heidi" in out, out)

    rc, out = run(state, "cancel", "S1", "alice")
    check("R3", "cancelling a confirmed member promotes the earliest waiter",
          rc == 0 and "PROMOTED: frank" in out, out)

    rc, out = run(state, "participants", "S1")
    check("R3", "promoted member is confirmed and off the waitlist",
          "3. frank" in out and "1. grace" in out and "2. heidi" in out, out)
    check("R3", "cancelled member gone from the participant list",
          "alice" not in out, out)
    check("R3", "confirmed count back at capacity (3/3)",
          "3/3" in out, out)

    rc, out = run(state, "status", "frank")
    check("R3", "promoted member's own status reads CONFIRMED",
          "CONFIRMED" in out, out)
    rc, out = run(state, "status", "grace")
    check("R3", "next waiter's status reads WAITING LIST position 1",
          "WAITING LIST position 1" in out, out)

    # second, independent FIFO test on a different session (S3, cap 2)
    run(state, "register", "S3", "ivan")
    run(state, "register", "S3", "judy")
    rc, out = run(state, "register", "S3", "kim")
    check("R3", "S3 fills to capacity then queues kim at position 1",
          rc == 0 and "position 1" in out, out)
    rc, out = run(state, "cancel", "S3", "ivan")
    check("R3", "S3 promotion picks kim (only waiter)",
          "PROMOTED: kim" in out, out)

    # ================= R4: organizer list + check-in ======================
    print("=== R4: organizer participant list and check-in ===")
    rc, out = run(state, "participants", "S1")
    check("R4", "participant list has Confirmed and Waiting list sections",
          rc == 0 and "Confirmed:" in out and "Waiting list:" in out, out)

    rc, out = run(state, "checkin", "S1", "ben")
    check("R4", "organizer checks a confirmed participant in, exit 0",
          rc == 0 and "checked in" in out, out)

    rc, out = run(state, "participants", "S1")
    check("R4", "check-in mark appears in the participant list",
          "ben  [checked in]" in out, out)

    rc, out = run(state, "checkin", "S1", "ben")
    check("R4", "repeat check-in is idempotent, exit 0",
          rc == 0 and "already checked in" in out, out)

    rc, out = run(state, "checkin", "S1", "grace")
    check("R4", "waiting-list member cannot be checked in, exit 1",
          rc == 1 and "cannot check in" in out, out)

    rc, out = run(state, "checkin", "S1", "nobody")
    check("R4", "unregistered member cannot be checked in, exit 1",
          rc == 1, out)

    # ================= Persistence across restarts ========================
    print("=== Persistence: state survives process restart ===")
    with open(state, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    s1 = [s for s in data["sessions"] if s["id"] == "S1"][0]
    check("P", "on-disk S1 confirmed == [ben, chloe, frank]",
          s1["confirmed"] == ["ben", "chloe", "frank"], json.dumps(s1))
    check("P", "on-disk S1 waitlist == [grace, heidi]",
          s1["waitlist"] == ["grace", "heidi"], json.dumps(s1))
    check("P", "on-disk S1 checked_in == [ben]",
          s1["checked_in"] == ["ben"], json.dumps(s1))

    rc, out = run(state, "status", "frank")
    check("P", "a brand-new process reloads the promoted place from disk",
          rc == 0 and "CONFIRMED" in out, out)
    rc, out = run(state, "participants", "S1")
    check("P", "a brand-new process reloads the check-in mark from disk",
          "ben  [checked in]" in out, out)

    # ================= Offline / stdlib-only compliance ===================
    print("=== Offline compliance: standard-library imports only ===")
    with open(APP, "r", encoding="utf-8") as fh:
        source = fh.read()
    imported = set(re.findall(r"^\s*(?:import|from)\s+([A-Za-z_][\w.]*)", source, re.M))
    allowed = {"argparse", "json", "os", "sys", "tempfile"}
    check("A", "workshop_app.py imports only %s" % sorted(allowed),
          imported <= allowed, "found: %s" % sorted(imported))
    forbidden = ["socket", "urllib", "http", "requests", "ssl", "ftplib",
                 "smtplib", "pip install", "subprocess"]
    hits = [t for t in forbidden if t in source]
    check("A", "no network / install / subprocess tokens in workshop_app.py",
          not hits, "found: %s" % hits)

    # ================= Delivered state must be untouched ==================
    delivered_after = None
    if os.path.exists(DELIVERED_STATE):
        delivered_after = (os.path.getsize(DELIVERED_STATE),
                           os.path.getmtime(DELIVERED_STATE))
    check("S", "delivered state.json untouched by this harness",
          delivered_before == delivered_after,
          "before=%s after=%s" % (delivered_before, delivered_after))

    # ================= Summary ===========================================
    failed = [r for r in results if not r[2]]
    print()
    print("Checks run: %d, passed: %d, failed: %d"
          % (len(results), len(results) - len(failed), len(failed)))
    if failed:
        print("RESULT: FAIL")
        for rule, label, _ in failed:
            print("  - [%s] %s" % (rule, label))
        return 1
    print("RESULT: PASS - all checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
