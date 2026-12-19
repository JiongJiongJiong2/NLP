# QA verification — how to run (for the test operator)

QA (this agent) has **no shell/execution tool**, so the commands below must be
run by a human/operator. QA wrote the test script and inspected the source;
it did not execute anything. Results are recorded in `QA-REPORT.md`.

## 1. Independent black-box test (written by QA, does not import the app)

From the workspace root:

```
cd equipment-lending
python3 evidence/qa_verify.py; echo "EXIT=$?"
```

* Drives the real CLI with piped keystrokes, one fresh process per step, on a
  temporary data file (deleted at the end). The app's source is not modified.
* Prints every command, the keystrokes sent, the app's full output, then one
  `PASS`/`FAIL` line per check, and finally `RESULT: PASS` or `RESULT: FAIL`.
* Exit code 0 = all checks passed, 1 = at least one failed.
* Expected: 42 checks, 0 failed.

## 2. The author's own self-check (re-run to confirm the earlier report)

```
cd equipment-lending
python3 selfcheck.py; echo "EXIT=$?"
```

Expected: 32 `PASS` lines, `RESULT: all checks passed`, `EXIT=0`.

## 3. Manual smoke test (optional, 1 minute)

```
cd equipment-lending
python3 lending.py --data /tmp/manual-check.json
```

Then: `1` (Member) → name `Dana` → `1` list available (9 items, no `CAM-03`)
→ `2` borrow `CAM-01` (due date = today + 7) → `4` back → `2` (Manager) → `1`
list outstanding (shows `CAM-01`, `Dana`) → `6` back → `3` quit. Run the same
command again and confirm the loan is still listed (persistence).

## What to paste back

The full stdout of step 1 (and step 2 if convenient), plus the `EXIT=` line.
