# Evidence — per-rule self-check

## Status of this document

**Executed evidence is now recorded.** The build environment exposed file tools
only, so the developer could not run the app; QA likewise had no shell. The
requester (test operator) then ran both harnesses on a local host with a clean
environment and temporary data:

* Interpreter: **Python 3.9.6**
* `python3 verify_qa.py` → **exit 0, 41 checks run, 41 passed, 0 failed**
* `python3 selfcheck.py` → **exit 0, 22 checks run, 22 passed, 0 failed**
  (counted from the `PASS:` lines in `host-selfcheck.txt`)
* `python3 workshop_app.py sessions` (README default path, clean copy, no
  `state.json`) → **exit 0 twice**, seeded once, identical state hash:
  `host-default-path-smoke.txt`

Full, unedited transcripts are stored in the workspace as
`host-qa-verify.txt`, `host-selfcheck.txt` and `host-default-path-smoke.txt`.
Both harnesses use a temporary state file, so the delivered seed data was never
modified.

`verify_qa.py` is QA's independent harness (it does not reuse `selfcheck.py`)
and is the stronger of the two: it adds case-insensitive duplicate detection,
unknown-session and non-registration refusals, repeat check-in, unregistered
check-in, a second independent FIFO test on S3, seed-only-once, and an
assertion that the delivered `state.json` is untouched.

## How to reproduce the evidence

```bash
cd <folder containing workshop_app.py>
python3 --version          # record the interpreter actually used
python3 verify_qa.py       # independent harness: 41 checks
echo "verify_qa exit: $?"
python3 selfcheck.py       # developer harness: 22 checks, per-rule PASS/FAIL
echo "selfcheck exit: $?"
```

Both scripts use a temporary state file, so the delivered `state.json` (if any)
is never modified. Each exits `0` only if every check passes.

**Clean start with the README command exactly as written.** Both harnesses
invoke the app as `python3 workshop_app.py --state <temp>/state.json <command>`
against a state file that does not exist yet, so the first command in each run
exercises the seeding path. In addition, the requester ran the README's literal
first-run form in a clean temporary copy with no `state.json` present:

```
$ python3 workshop_app.py sessions      # first run
note: no state file at .../state.json - seeded mock data.
Sessions (member view):
  S1  Python Basics (mock)         3/3 confirmed, 0 waiting  [FULL]
  S2  Public Speaking (mock)       1/4 confirmed, 0 waiting
  S3  Resume Writing (mock)        0/2 confirmed, 0 waiting
$ python3 workshop_app.py sessions      # second run: no seed notice
Sessions (member view):
  S1  Python Basics (mock)         3/3 confirmed, 0 waiting  [FULL]
  S2  Public Speaking (mock)       1/4 confirmed, 0 waiting
  S3  Resume Writing (mock)        0/2 confirmed, 0 waiting
First exit=0, second exit=0
```

Both runs exited 0 and the `state.json` SHA-256 was identical before and after
the second run (`f081a5f2…ebd27a`), i.e. the default path seeds exactly once and
a restart does not re-seed. Full output: `host-default-path-smoke.txt`.

## What the scripts exercise

| Rule | Commands run | Assertion | Result |
| --- | --- | --- | --- |
| 1. View / register / cancel / status | `sessions`, `register S2 erin`, `status erin`, `cancel S2 erin`, `status erin` | Three sessions listed; S1 flagged `[FULL]`; registration on a session with space reports `CONFIRMED`; `status` shows `CONFIRMED`; after cancelling, `status` reports no registrations. | **PASS** |
| 2. No duplicate registration | `register S2 dana`, `register S2 DANA`, `register S1 frank` twice | Duplicates exit `1` with `already registered` / `already on the waiting list`, including the case-insensitive `DANA` variant; the first `frank` registration succeeds at waiting-list position 1. | **PASS** |
| 3. FIFO waiting list + auto promotion | `register S1 grace`, `register S1 heidi`, `participants S1`, `cancel S1 alice`, `participants S1`; plus a second run on S3 | Waiting list reads `1. frank`, `2. grace`, `3. heidi`; cancelling confirmed member `alice` prints `PROMOTED: frank`; afterwards `frank` is confirmed, `grace` is waiting-list position 1, `heidi` position 2, `alice` is gone, and the count is back to `3/3`. S3 independently promotes `kim` when `ivan` cancels. | **PASS** |
| 4. Organizer list + check-in | `participants S1`, `checkin S1 ben`, `participants S1`, `checkin S1 ben`, `checkin S1 grace`, `checkin S1 nobody` | List has `Confirmed:` and `Waiting list:` sections; check-in succeeds and shows `ben  [checked in]`; repeat check-in is idempotent (exit 0); a waiting-list member and an unregistered member are both refused with exit `1`. | **PASS** |
| Persistence | every command above runs in a **separate process**; then the JSON file is read directly and `status frank` / `participants S1` are run again | On disk: `confirmed == ["ben","chloe","frank"]`, `waitlist == ["grace","heidi"]`, `checked_in == ["ben"]`; a new process still reports `frank` as `CONFIRMED` and still shows the `[checked in]` mark. | **PASS** |
| Offline / stdlib only | static scan of `workshop_app.py` imports and network tokens | Imports are a subset of `{argparse, json, os, sys, tempfile}`; no `socket`/`urllib`/`http`/`requests`/`ssl`/`subprocess`/`pip install`/URLs. | **PASS** |

## Captured transcript

The complete transcripts are in `host-qa-verify.txt` (41/41 PASS),
`host-selfcheck.txt` (22/22 PASS) and `host-default-path-smoke.txt` (clean-start
run of the README command). Key excerpts:

```
$ python3 workshop_app.py --state <scratch>/state.json sessions
Sessions (member view):
  S1  Python Basics (mock)         3/3 confirmed, 0 waiting  [FULL]
  S2  Public Speaking (mock)       1/4 confirmed, 0 waiting
  S3  Resume Writing (mock)        0/2 confirmed, 0 waiting

$ python3 workshop_app.py --state <scratch>/state.json register S1 frank
OK: frank registered for S1 - session FULL, added to WAITING LIST at position 1.

$ python3 workshop_app.py --state <scratch>/state.json register S1 frank
ERROR: frank is already on the waiting list for S1 (position 1).      [exit 1]

$ python3 workshop_app.py --state <scratch>/state.json cancel S1 alice
OK: alice cancelled their confirmed place in S1.
PROMOTED: frank moved from the waiting list to a CONFIRMED place in S1 (3/3).

$ python3 workshop_app.py --state <scratch>/state.json participants S1
Participants for S1 - Python Basics (mock) [3/3 confirmed, 2 waiting]
Confirmed:
  1. ben  [checked in]
  2. chloe
  3. frank
Waiting list:
  1. grace
  2. heidi

$ python3 workshop_app.py --state <scratch>/state.json checkin S1 grace
ERROR: grace is on the waiting list for S1 (position 1), not confirmed; cannot check in.   [exit 1]

Checks run: 41, passed: 41, failed: 0
RESULT: PASS - all checks passed.
```

## Manual spot-check (optional, human-readable)

```bash
python3 workshop_app.py --state /tmp/demo.json sessions
python3 workshop_app.py --state /tmp/demo.json register S1 frank
python3 workshop_app.py --state /tmp/demo.json register S1 grace
python3 workshop_app.py --state /tmp/demo.json participants S1
python3 workshop_app.py --state /tmp/demo.json cancel S1 alice
python3 workshop_app.py --state /tmp/demo.json participants S1
python3 workshop_app.py --state /tmp/demo.json checkin S1 ben
```
