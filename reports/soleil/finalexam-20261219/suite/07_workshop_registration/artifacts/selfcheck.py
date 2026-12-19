#!/usr/bin/env python3
"""Self-check for workshop_app.py.

Runs the real CLI as a subprocess against a throw-away state file in a temp
directory (the delivered state.json is never touched) and prints the actual
command output for each of the four rules plus restart persistence.

Usage:  python3 selfcheck.py
Exit code 0 = every check passed, 1 = at least one check failed.
"""

import json
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
APP = os.path.join(HERE, "workshop_app.py")

failures = []


def run(state_path, *args):
    """Run one CLI command in a fresh process and echo its real output."""
    cmd = [sys.executable, APP, "--state", state_path] + list(args)
    proc = subprocess.run(cmd, capture_output=True, text=True)
    output = (proc.stdout + proc.stderr).strip()
    print("$ python3 workshop_app.py --state <tmp>/state.json " + " ".join(args))
    print(output if output else "(no output)")
    print("  [exit %d]" % proc.returncode)
    print()
    return proc.returncode, output


def check(label, condition, detail=""):
    if condition:
        print("PASS: " + label)
    else:
        print("FAIL: " + label + (("  <- " + detail) if detail else ""))
        failures.append(label)


def main():
    tmpdir = tempfile.mkdtemp(prefix="workshop-selfcheck-")
    state_path = os.path.join(tmpdir, "state.json")
    print("Self-check state file: %s" % state_path)
    print("(a fresh file, so the app seeds its mock data on first run)")
    print()

    # ---------------- Rule 1: view / register / cancel / status -----------
    print("=== Rule 1: member views sessions, registers, cancels, sees status ===")
    rc, out = run(state_path, "sessions")
    check("R1 three sessions are listed", out.count("confirmed,") == 3, out)
    check("R1 S1 is seeded already full", "S1" in out and "[FULL]" in out, out)

    rc, out = run(state_path, "register", "S2", "erin")
    check(
        "R1 register on a session with space gives a CONFIRMED place",
        rc == 0 and "CONFIRMED" in out,
        out,
    )

    rc, out = run(state_path, "status", "erin")
    check("R1 status shows CONFIRMED", rc == 0 and "CONFIRMED" in out, out)

    rc, out = run(state_path, "cancel", "S2", "erin")
    check("R1 cancel succeeds", rc == 0 and "cancelled" in out, out)

    rc, out = run(state_path, "status", "erin")
    check(
        "R1 status after cancel shows no registration",
        "no registrations" in out,
        out,
    )

    # ---------------- Rule 2: no duplicate registration -------------------
    print("=== Rule 2: duplicate registration for the same session is refused ===")
    rc, out = run(state_path, "register", "S2", "dana")
    check(
        "R2 duplicate of a confirmed place is refused (exit 1)",
        rc == 1 and "already registered" in out,
        out,
    )

    rc, out = run(state_path, "register", "S1", "frank")
    check(
        "R2 first registration on the full session joins the waiting list",
        rc == 0 and "WAITING LIST at position 1" in out,
        out,
    )
    rc, out = run(state_path, "register", "S1", "frank")
    check(
        "R2 duplicate of a waiting-list place is refused (exit 1)",
        rc == 1 and "already on the waiting list" in out,
        out,
    )

    # ---------------- Rule 3: FIFO waiting list + auto promotion ----------
    print("=== Rule 3: FIFO waiting list, earliest waiter promoted on cancel ===")
    run(state_path, "register", "S1", "grace")
    rc, out = run(state_path, "register", "S1", "heidi")
    check(
        "R3 third waiter is queued at position 3",
        rc == 0 and "position 3" in out,
        out,
    )

    rc, out = run(state_path, "participants", "S1")
    check(
        "R3 waiting list is in arrival order (frank, grace, heidi)",
        "1. frank" in out and "2. grace" in out and "3. heidi" in out,
        out,
    )

    rc, out = run(state_path, "cancel", "S1", "alice")
    check(
        "R3 cancelling a confirmed member promotes the earliest waiter",
        rc == 0 and "PROMOTED: frank" in out,
        out,
    )

    rc, out = run(state_path, "participants", "S1")
    check(
        "R3 promoted member is now confirmed and left the waiting list",
        "3. frank" in out and "1. grace" in out and "2. heidi" in out,
        out,
    )
    check("R3 cancelled member is gone from the participant list", "alice" not in out, out)

    # ---------------- Rule 4: organizer list + check-in -------------------
    print("=== Rule 4: organizer participant list and check-in ===")
    rc, out = run(state_path, "participants", "S1")
    check(
        "R4 participant list shows confirmed and waiting sections",
        rc == 0 and "Confirmed:" in out and "Waiting list:" in out,
        out,
    )

    rc, out = run(state_path, "checkin", "S1", "ben")
    check("R4 organizer checks a confirmed participant in", rc == 0 and "checked in" in out, out)

    rc, out = run(state_path, "participants", "S1")
    check("R4 check-in is recorded in the participant list", "ben  [checked in]" in out, out)

    rc, out = run(state_path, "checkin", "S1", "grace")
    check(
        "R4 a waiting-list member cannot be checked in (exit 1)",
        rc == 1 and "cannot check in" in out,
        out,
    )

    # ---------------- Persistence across restarts -------------------------
    print("=== Persistence: state survives process restart ===")
    with open(state_path, "r", encoding="utf-8") as fh:
        data = json.load(fh)
    s1 = [s for s in data["sessions"] if s["id"] == "S1"][0]
    check(
        "P state file on disk holds the mutated session",
        s1["confirmed"] == ["ben", "chloe", "frank"]
        and s1["waitlist"] == ["grace", "heidi"]
        and s1["checked_in"] == ["ben"],
        json.dumps(s1),
    )

    rc, out = run(state_path, "status", "frank")
    check(
        "P a new process reloads the promoted place from disk",
        rc == 0 and "CONFIRMED" in out,
        out,
    )

    # ---------------- Offline / stdlib-only compliance --------------------
    print("=== Offline compliance: standard-library imports only ===")
    with open(APP, "r", encoding="utf-8") as fh:
        source = fh.read()
    imported = set(re.findall(r"^\s*(?:import|from)\s+([A-Za-z_][\w.]*)", source, re.M))
    allowed = {"argparse", "json", "os", "sys", "tempfile"}
    check(
        "A workshop_app.py imports only stdlib modules %s" % sorted(allowed),
        imported <= allowed,
        "found: %s" % sorted(imported),
    )
    check(
        "A no network modules are imported",
        not (imported & {"socket", "urllib", "http", "requests", "ssl"}),
        "found: %s" % sorted(imported),
    )

    print()
    if failures:
        print("RESULT: %d check(s) FAILED: %s" % (len(failures), "; ".join(failures)))
        return 1
    print("RESULT: all checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
