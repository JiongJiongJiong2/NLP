# Delivery summary — Student Society Reimbursement App v1.0.0

Final handoff for the request. Everything below is a pointer to a file in this
folder; nothing here replaces `README.md` (how to run) or `RELEASE_NOTES.md`
(version, assumptions, limitations).

## Run it (3 lines)

```bash
cd <folder containing reimbursement.py>
python3 reimbursement.py        # log in as M1, M2, M3 or TREASURER
python3 selfcheck.py            # optional: 55 checks on a throw-away data file
```

Python 3.8+ standard library only; no installs, no network. Records live in
`reimbursement_data.json` next to `reimbursement.py` and are reloaded on every
start. Reset with `python3 reimbursement.py reset --yes`.

## Goal status

| Goal | Status | Where it is implemented | Evidence |
| --- | --- | --- | --- |
| G1 submit claim + own-claims status view | Completed (code review) | `submit_claim()`, `parse_*()`, `member_claims()` in `reimbursement.py` | `G1.1`–`G1.5` (13 checks) in `SELFCHECK_TRANSCRIPT.txt` |
| G2 max three waiting claims, 4th refused | Completed (code review) | `submit_claim()` + `waiting_claims()`, `MAX_WAITING_CLAIMS = 3` | `G2.1`–`G2.9` |
| G3 approve / reject / mark paid, paid terminal | Completed (code review) | `approve_claim()`, `reject_claim()`, `pay_claim()` | `G3.1`–`G3.10` |
| G4 budget guard at HKD 5,000 (approved + paid) | Completed (code review) | `committed_cents()` + guard in `approve_claim()`; `print_budget()` | `G4.1`–`G4.11` (incl. exact-5,000 boundary, one cent over) |
| G5 persistence + offline / stdlib only | Completed (code review) | `Store.load()`/`Store.save()` (atomic `os.replace`); imports are stdlib only | `G5.1`–`G5.8` |
| G6 app + instructions + per-rule evidence | Completed, with one gap | `reimbursement.py`, `README.md`, `EVIDENCE.md`, `RELEASE_NOTES.md` | Operator-run self-check transcript (55 passed, 0 failed, exit 0) |

## Evidence provenance (read before quoting)

* **Executed, not by an agent:** `python3 selfcheck.py` → `RESULT: 55 passed,
  0 failed, 55 checks total`, exit 0. Run by the requester/test operator in a
  clean local environment and supplied in reply to the QA agent's question
  (`human-answer:c9936f55-…`). Verbatim transcript: `SELFCHECK_TRANSCRIPT.txt`;
  also `QA_REPORT.md` §2.1. Second-hand: no agent in this workspace saw it run.
* **Executed by agents:** file reads only (full static review of all sources and
  a hand-trace of all 55 expectations). That is code review, not a test.
* **Not executed:** `qa_verify.py` (CLI-level, one fresh process per step) and
  the interactive walkthrough on a real terminal. No agent here has a shell, so
  no agent claims to have run the app, and no transcript was fabricated.

## Remaining work (one command)

```bash
python3 qa_verify.py            # exit 0 = all CLI-level checks passed
```

Paste the output into `QA_REPORT.md` §2.2 and update the "not executed" notes in
`README.md`, `RELEASE_NOTES.md` and `EVIDENCE.md`. Until then, treat the
CLI-level and cross-process evidence as unverified.

## Provisional assumptions

No requester clarification was received, so the 12 interpretation choices in
`README.md` / `RELEASE_NOTES.md` are provisional — notably: rejected claims do
not count toward the three-waiting limit, exactly HKD 5,000.00 is allowed, and
`paid` is terminal for approve, pay and reject.
