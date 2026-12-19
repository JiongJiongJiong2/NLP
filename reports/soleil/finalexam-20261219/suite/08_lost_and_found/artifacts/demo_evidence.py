#!/usr/bin/env python3
"""Self-contained evidence script for the lost-and-found log.

Runs rules R1-R4 end-to-end against a throw-away temp data file, then proves
persistence by re-reading the same file from a *separate* Python process
(the CLI). Prints one PASS/FAIL line per check with the observed state.

Usage:
    python3 demo_evidence.py

Exit code 0 = every check passed, 1 = at least one failure.
Standard library only; no network.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile

import lostfound as lf

APP = os.path.abspath(lf.__file__)
CHECKS = []
FAILURES = []


def check(name: str, ok: bool, observed) -> None:
    CHECKS.append((name, ok))
    if not ok:
        FAILURES.append(name)
    print(f"[{'PASS' if ok else 'FAIL'}] {name}")
    print(f"        observed: {observed}")


def expect_error(fn, *args, **kwargs):
    """Return the AppError message, or None if the call unexpectedly succeeded."""
    try:
        fn(*args, **kwargs)
    except lf.AppError as exc:
        return str(exc)
    return None


def cli(data_path: str, *argv: str):
    """Run the real CLI in a fresh process; return (returncode, stdout, stderr)."""
    proc = subprocess.run(
        [sys.executable, APP, "--data", data_path, *argv],
        capture_output=True,
        text=True,
    )
    return proc.returncode, proc.stdout, proc.stderr


def main() -> int:
    tmpdir = tempfile.mkdtemp(prefix="lostfound-demo-")
    data_path = os.path.join(tmpdir, "demo_data.json")
    store = lf.Store(data_path)

    print("=" * 78)
    print("Lost-and-found evidence run")
    print(f"python      : {sys.version.split()[0]}")
    print(f"app         : {APP}")
    print(f"temp data   : {data_path}")
    print("=" * 78)

    # ---------------------------------------------------------------- seed
    data = store.reset()
    statuses = sorted({i["status"] for i in data["items"]})
    check(
        "SEED: 10 mock items with unique ids and all four statuses",
        len(data["items"]) == 10
        and len({i["id"] for i in data["items"]}) == 10
        and statuses == sorted(lf.ITEM_STATUSES)
        and all(i.get("mock") for i in data["items"]),
        f"{len(data['items'])} items, statuses={statuses}, ids="
        f"{[i['id'] for i in data['items']]}",
    )

    # ------------------------------------------------------------------ R1
    print("\n--- R1: member files a claim on a stored item and sees its status ---")
    claim_a = lf.file_claim(data, "LF-001", "Alice Chan")
    store.save(data)
    item_001 = lf.find_item(data, "LF-001")
    check(
        "R1 claim filed on stored item LF-001 is pending",
        claim_a["status"] == "pending" and claim_a["item_id"] == "LF-001",
        f"{claim_a['id']} item={claim_a['item_id']} member={claim_a['member']} "
        f"status={claim_a['status']}",
    )
    check(
        "R1 item LF-001 moved to 'claim pending'",
        item_001["status"] == "claim pending",
        f"LF-001 status={item_001['status']}",
    )
    mine = lf.claims_for_member(data, "Alice Chan")
    check(
        "R1 member can view their own claim status",
        len(mine) == 1 and mine[0]["status"] == "pending",
        f"member_claims('Alice Chan') -> {[(c['id'], c['status']) for c in mine]}",
    )

    # ------------------------------------------------------------------ R2
    print("\n--- R2: second member claims the same item -> conflict, no auto-decision ---")
    claim_b = lf.file_claim(data, "LF-001", "Ben Ortiz")
    store.save(data)
    pending_001 = [c for c in lf.claims_for_item(data, "LF-001") if c["status"] == "pending"]
    accepted_001 = [c for c in lf.claims_for_item(data, "LF-001") if c["status"] == "accepted"]
    conflicts = lf.open_conflicts(data)
    check(
        "R2 second claim is recorded as pending",
        claim_b["status"] == "pending" and claim_b["id"] != claim_a["id"],
        f"{claim_b['id']} member={claim_b['member']} status={claim_b['status']}",
    )
    check(
        "R2 conflict flag set on the second claim",
        claim_b["conflict"] is True and claim_a["conflict"] is False,
        f"{claim_b['id']}.conflict={claim_b['conflict']}, "
        f"{claim_a['id']}.conflict={claim_a['conflict']}",
    )
    check(
        "R2 organizer conflict list shows LF-001 with both claims",
        any(c["item_id"] == "LF-001" and len(c["pending_claims"]) == 2 for c in conflicts),
        json.dumps(conflicts, indent=2) if conflicts else "no conflicts",
    )
    check(
        "R2 nothing decided automatically (2 pending, 0 accepted)",
        len(pending_001) == 2 and len(accepted_001) == 0,
        f"pending={[c['id'] for c in pending_001]} accepted={[c['id'] for c in accepted_001]}",
    )

    # ------------------------------------------------------------------ R3
    print("\n--- R3: organizer accepts/rejects; at most one accepted; accept -> returned ---")
    accepted = lf.accept_claim(data, claim_a["id"])
    store.save(data)
    item_001 = lf.find_item(data, "LF-001")
    check(
        "R3 organizer accept sets claim to accepted",
        accepted["status"] == "accepted" and accepted["decided_at"],
        f"{accepted['id']} status={accepted['status']} decided_at={accepted['decided_at']}",
    )
    check(
        "R3 accepting marks item LF-001 returned",
        item_001["status"] == "returned",
        f"LF-001 status={item_001['status']}",
    )
    second_accept_err = expect_error(lf.accept_claim, data, claim_b["id"])
    accepted_001 = [c for c in lf.claims_for_item(data, "LF-001") if c["status"] == "accepted"]
    check(
        "R3 a second accepted claim on the same item is refused",
        second_accept_err is not None and len(accepted_001) == 1,
        f"error={second_accept_err!r}; accepted claims on LF-001="
        f"{[c['id'] for c in accepted_001]}",
    )
    rejected = lf.reject_claim(data, claim_b["id"])
    store.save(data)
    accepted_001 = [c for c in lf.claims_for_item(data, "LF-001") if c["status"] == "accepted"]
    check(
        "R3 organizer reject sets claim to rejected, invariant still holds",
        rejected["status"] == "rejected" and len(accepted_001) == 1,
        f"{rejected['id']} status={rejected['status']}; accepted on LF-001="
        f"{[c['id'] for c in accepted_001]}",
    )
    ben = lf.claims_for_member(data, "Ben Ortiz")
    check(
        "R3 member sees the rejected outcome",
        len(ben) == 1 and ben[0]["status"] == "rejected",
        f"member_claims('Ben Ortiz') -> {[(c['id'], c['status']) for c in ben]}",
    )

    # ------------------------------------------------------------------ R4
    print("\n--- R4: organizer disposes a stored item; disposed/returned accept no claims ---")
    disposed = lf.dispose_item(data, "LF-004")
    store.save(data)
    check(
        "R4 organizer marks stored item LF-004 disposed",
        disposed["status"] == "disposed",
        f"LF-004 status={disposed['status']} disposed_at={disposed.get('disposed_at')}",
    )
    disposed_err = expect_error(lf.file_claim, data, "LF-004", "Chloe Tan")
    check(
        "R4 disposed item refuses a new claim",
        disposed_err is not None,
        f"error={disposed_err!r}",
    )
    returned_err = expect_error(lf.file_claim, data, "LF-006", "Chloe Tan")
    check(
        "R4 returned item refuses a new claim",
        returned_err is not None,
        f"error={returned_err!r}",
    )
    dispose_err = expect_error(lf.dispose_item, data, "LF-001")
    check(
        "R4 only a stored item can be disposed (returned LF-001 refused)",
        dispose_err is not None,
        f"error={dispose_err!r}",
    )
    store.save(data)

    # ------------------------------------------------------- persistence
    print("\n--- Persistence: same data file read by a separate process (restart) ---")
    with open(data_path, "r", encoding="utf-8") as fh:
        on_disk = json.load(fh)
    check(
        "PERSIST: data file on disk holds the accepted claim and disposed item",
        any(c["id"] == claim_a["id"] and c["status"] == "accepted" for c in on_disk["claims"])
        and any(i["id"] == "LF-004" and i["status"] == "disposed" for i in on_disk["items"]),
        f"{data_path} ({os.path.getsize(data_path)} bytes)",
    )

    rc, out, err = cli(data_path, "member", "status", "--name", "Alice Chan", "--json")
    try:
        payload = json.loads(out)
    except json.JSONDecodeError:
        payload = {}
    claims_seen = payload.get("claims", [])
    check(
        "RESTART: fresh CLI process still shows Alice's accepted claim",
        rc == 0
        and len(claims_seen) == 1
        and claims_seen[0]["status"] == "accepted"
        and claims_seen[0]["item_id"] == "LF-001",
        f"rc={rc} claims={[(c['id'], c['item_id'], c['status']) for c in claims_seen]}"
        + (f" stderr={err.strip()!r}" if err.strip() else ""),
    )

    rc, out, err = cli(data_path, "organizer", "show", "--item", "LF-001", "--json")
    try:
        payload = json.loads(out)
    except json.JSONDecodeError:
        payload = {}
    check(
        "RESTART: fresh CLI process still shows LF-001 returned with 2 claims",
        rc == 0
        and payload.get("item", {}).get("status") == "returned"
        and len(payload.get("claims", [])) == 2,
        f"rc={rc} item_status={payload.get('item', {}).get('status')} "
        f"claims={[(c['id'], c['status']) for c in payload.get('claims', [])]}",
    )

    rc, out, err = cli(data_path, "organizer", "conflicts", "--json")
    try:
        payload = json.loads(out)
    except json.JSONDecodeError:
        payload = []
    check(
        "RESTART: conflict list is empty again after the organizer decided",
        rc == 0 and payload == [],
        f"rc={rc} conflicts={payload}",
    )

    # ------------------------------------------------- CLI end-to-end path
    print("\n--- CLI end-to-end: member claim + organizer accept through the real CLI ---")
    rc1, out1, err1 = cli(data_path, "member", "claim", "--item", "LF-007",
                          "--name", "Chloe Tan", "--json")
    try:
        new_claim = json.loads(out1).get("claim", {})
    except json.JSONDecodeError:
        new_claim = {}
    rc2, out2, err2 = cli(data_path, "organizer", "accept", "--claim",
                          new_claim.get("id", "C-9999"), "--json")
    try:
        accepted_cli = json.loads(out2)
    except json.JSONDecodeError:
        accepted_cli = {}
    check(
        "CLI: claim via CLI then accept via CLI -> item returned",
        rc1 == 0
        and rc2 == 0
        and accepted_cli.get("claim", {}).get("status") == "accepted"
        and accepted_cli.get("item", {}).get("status") == "returned",
        f"claim rc={rc1} id={new_claim.get('id')} status={new_claim.get('status')}; "
        f"accept rc={rc2} item_status={accepted_cli.get('item', {}).get('status')}"
        + (f" stderr={(err1 + err2).strip()!r}" if (err1 + err2).strip() else ""),
    )

    # ------------------------------------------------------------- summary
    passed = sum(1 for _, ok in CHECKS if ok)
    print("\n" + "=" * 78)
    print(f"RESULT: {passed}/{len(CHECKS)} checks passed")
    if FAILURES:
        print("FAILED CHECKS:")
        for name in FAILURES:
            print(f"  - {name}")
    else:
        print("All four rules and restart persistence verified.")
    print(f"temp data file kept for inspection: {data_path}")
    print("=" * 78)
    return 0 if not FAILURES else 1


if __name__ == "__main__":
    sys.exit(main())
