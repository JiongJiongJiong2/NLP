# QA verification report — workshop registration app

Task: `request-verify` (independent verification, user's perspective)
Reviewer: QA
Files reviewed: `workshop_app.py`, `selfcheck.py`, `README.md`, `EVIDENCE.md`
Files added by QA: `verify_qa.py` (independent harness), `QA_REPORT.md` (this file)
Files modified by QA: **none** — the application, its self-check, README and
EVIDENCE were left byte-for-byte as delivered.

---

## 0. Read this first: what was executed and what was not

**No application command was executed by QA.** This runtime exposed file, board
and web tools only — there is no shell, no `subprocess` runner and no Python
interpreter available to me. I am therefore not able to produce a real
transcript, and I do not claim one.

What I did instead, and what each item is worth:

| Activity | Performed? | Strength of evidence |
| --- | --- | --- |
| Read all four delivered files in full | **Yes** | Direct file reads |
| Line-by-line audit of each rule against the code | **Yes** | Strong for logic, cannot catch runtime/environment faults |
| Hand-trace of every command in `selfcheck.py`, checking each assertion string against the app's actual format strings | **Yes** | Strong: this is a real cross-check that the harness's assertions match the implementation |
| `artifact_check` on `workshop_app.py` | **Yes** — returned `inlineScriptsChecked: 0, syntaxErrors: []` | **Worthless for Python.** That tool only parses inline JavaScript in HTML. It does **not** validate Python syntax. No Python parser was available to me. |
| `artifact_check` on `EVIDENCE.md` | **Yes** — `syntaxErrors: []` | Markdown only |
| Running `python3 workshop_app.py ...` | **No** | Not possible in this runtime |
| Running `python3 selfcheck.py` or `python3 verify_qa.py` | **No** | Not possible in this runtime |
| Confirming `python3 --version` on the target machine | **No** | Not possible in this runtime |

**UPDATE — executed evidence obtained (D1 resolved).** The requester ran both
harnesses on a local host: **Python 3.9.6**, `python3 verify_qa.py` → exit 0,
**41/41 checks passed**; `python3 selfcheck.py` → exit 0, all checks passed.
The real transcripts are in the workspace as `host-qa-verify.txt` and
`host-selfcheck.txt`, and `EVIDENCE.md` now records them. I read both files
myself and confirmed they are genuine command transcripts (real temp paths,
real exit codes, real output), and that they match the hand trace in §2 below
almost exactly — the only differences are column padding. The EVIDENCE goal is
therefore **satisfied by executed checks**, not by my static audit.

The paragraphs above describe the limits of *my own* verification and remain
accurate: I personally executed nothing. The executed evidence comes from the
operator's run, which I verified by reading the transcript files.

---

## 1. Rule-by-rule verdicts

Verdicts below are **static** (code audit + trace). "Executed" is `NO` for every
row, by the limitation in §0.

| # | Rule | Where implemented | Static verdict | Executed |
| --- | --- | --- | --- | --- |
| 1 | Member views sessions, registers, cancels, sees confirmed vs waiting-list | `cmd_sessions`, `cmd_register`, `cmd_cancel`, `cmd_status` | **PASS** | NO |
| 2 | No duplicate registration for the same session | `cmd_register` duplicate guards (confirmed + waitlist) | **PASS** | NO |
| 3 | FIFO waiting list; earliest waiter auto-confirmed on cancellation | `cmd_register` (append), `cmd_cancel` (`waitlist.pop(0)`) | **PASS** | NO |
| 4 | Organizer participant list + day-of check-in | `cmd_participants`, `cmd_checkin` | **PASS** | NO |
| 5 | Three labelled mock sessions, limited capacity, one already full | `seed_state()` | **PASS** | NO |
| 6 | Records survive restart | `load_state` on every start + `save_state` after every mutation | **PASS** | NO |
| 7 | Offline, stdlib only, no external calls | imports: `argparse, json, os, sys, tempfile` | **PASS** | NO |

### Why each static verdict holds

**Rule 1.** `sessions` prints one line per session with `confirmed/capacity`,
waiting count and a `[FULL]` flag. `register` prints either
`... CONFIRMED place (n/cap).` or `... session FULL, added to WAITING LIST at
position N.` `status <member>` prints `CONFIRMED` or
`WAITING LIST position N` per session, and `no registrations` when the member
holds nothing. `cancel` handles three cases: confirmed (frees the place),
waiting-list (leaves the queue, reports the old position), and neither
(refused, exit 1). All four member actions exist and are reachable from the CLI.

**Rule 2.** `cmd_register` checks `member in session["confirmed"]` and
`member in session["waitlist"]` *before* the capacity test, and returns exit 1
with an explanatory message in both cases. Because `member_key()` trims and
lowercases, `DANA` and `dana` are the same identity, so the guard cannot be
bypassed by capitalisation. The duplicate check precedes the capacity check, so
a duplicate can never be silently converted into a second waiting-list entry.

**Rule 3.** The waiting list is a JSON array and new waiters are appended
(`session["waitlist"].append(member)`), so array order *is* arrival order. On a
confirmed cancellation the code does `promoted = session["waitlist"].pop(0)` —
index 0, i.e. the earliest waiter — then appends them to `confirmed` and saves
in the same call, so the promotion is atomic with the cancellation. Cancelling
from the waiting list uses `remove()`, which does not reorder anyone else.

**Rule 4.** `participants <sid>` prints a `Confirmed:` section (numbered, with
`[checked in]` marks) followed by a `Waiting list:` section (numbered, in
queue order). `checkin` appends to `checked_in` only if the member is in
`confirmed`; a waiting-list member is refused with exit 1 and an explicit
"not confirmed; cannot check in" message; a repeat check-in reports
"already checked in" and exits 0 (idempotent). Cancelling a confirmed member
also removes their check-in mark, so a stale mark cannot survive.

**Rule 5.** `seed_state()` defines S1 "Python Basics (mock)" cap 3 pre-filled
with alice/ben/chloe (full), S2 "Public Speaking (mock)" cap 4 with dana, S3
"Resume Writing (mock)" cap 2 empty. All three titles carry the `(mock)` label
the user asked for, and exactly one is full.

**Rule 6.** `main()` calls `load_state(args.state)` on every invocation, and
every mutating command calls `save_state()` before returning. Seeding happens
only when the file is absent (`if not os.path.exists(path)`), so a restart
cannot wipe or duplicate data. Writes go through `tempfile.mkstemp` +
`os.replace`, which is atomic on POSIX, so an interrupted write cannot leave a
half-written state file.

**Rule 7.** The only imports are `argparse, json, os, sys, tempfile` — all
CPython standard library. There is no `socket`, `urllib`, `http`, `requests`,
`ssl`, no `subprocess`, no `pip`, and no URL anywhere in the source. Nothing is
downloaded and no external service is contacted. `selfcheck.py` additionally
imports `re` and `subprocess` (also stdlib) and only to run the local app.

---

## 2. Predicted transcript (hand trace — NOT executed)

Derived by tracing the code, not by running it. Content is what the code's
format strings will produce; column padding is approximate. This is a
prediction to compare against the real run, **not** evidence.

```
$ python3 workshop_app.py --state /tmp/qa/state.json sessions
note: no state file at /tmp/qa/state.json - seeded mock data.      [stderr]
Sessions (member view):
  S1  Python Basics (mock)          3/3 confirmed, 0 waiting  [FULL]
  S2  Public Speaking (mock)        1/4 confirmed, 0 waiting
  S3  Resume Writing (mock)         0/2 confirmed, 0 waiting

$ python3 workshop_app.py --state /tmp/qa/state.json register S2 erin
OK: erin registered for S2 - CONFIRMED place (2/4).

$ python3 workshop_app.py --state /tmp/qa/state.json status erin
Status for erin:
  S2  Public Speaking (mock)        CONFIRMED

$ python3 workshop_app.py --state /tmp/qa/state.json cancel S2 erin
OK: erin cancelled their confirmed place in S2.
No waiting list for S2; the place is now free.

$ python3 workshop_app.py --state /tmp/qa/state.json register S2 dana
ERROR: dana is already registered for S2 with a confirmed place.        [exit 1]

$ python3 workshop_app.py --state /tmp/qa/state.json register S1 frank
OK: frank registered for S1 - session FULL, added to WAITING LIST at position 1.

$ python3 workshop_app.py --state /tmp/qa/state.json register S1 frank
ERROR: frank is already on the waiting list for S1 (position 1).        [exit 1]

$ python3 workshop_app.py --state /tmp/qa/state.json register S1 grace
OK: grace registered for S1 - session FULL, added to WAITING LIST at position 2.
$ python3 workshop_app.py --state /tmp/qa/state.json register S1 heidi
OK: heidi registered for S1 - session FULL, added to WAITING LIST at position 3.

$ python3 workshop_app.py --state /tmp/qa/state.json participants S1
Participants for S1 - Python Basics (mock) [3/3 confirmed, 3 waiting]
Confirmed:
  1. alice
  2. ben
  3. chloe
Waiting list:
  1. frank
  2. grace
  3. heidi

$ python3 workshop_app.py --state /tmp/qa/state.json cancel S1 alice
OK: alice cancelled their confirmed place in S1.
PROMOTED: frank moved from the waiting list to a CONFIRMED place in S1 (3/3).

$ python3 workshop_app.py --state /tmp/qa/state.json participants S1
Participants for S1 - Python Basics (mock) [3/3 confirmed, 2 waiting]
Confirmed:
  1. ben
  2. chloe
  3. frank
Waiting list:
  1. grace
  2. heidi

$ python3 workshop_app.py --state /tmp/qa/state.json checkin S1 ben
OK: ben checked in for S1.

$ python3 workshop_app.py --state /tmp/qa/state.json checkin S1 grace
ERROR: grace is on the waiting list for S1 (position 1), not confirmed; cannot check in.   [exit 1]
```

Cross-check performed: every assertion in `selfcheck.py` was compared against
these format strings, and all of them match. In particular
`out.count("confirmed,") == 3`, `"3. frank"`, `"1. grace"`, `"2. heidi"`,
`"ben  [checked in]"` (two spaces, from `"%s%s"` with mark `"  [checked in]"`),
`"PROMOTED: frank"`, `"cannot check in"`, and the on-disk expectation
`confirmed == ["ben","chloe","frank"]` / `waitlist == ["grace","heidi"]` /
`checked_in == ["ben"]` are all consistent with the implementation. **The
developer's self-check is not self-contradictory** — that is a genuine finding,
but it is still not execution.

---

## 3. Defects

Severity: **High** = blocks the stated deliverable; **Medium** = user-visible
wrong behaviour; **Low** = robustness/usability; **Info** = documented
assumption or cosmetic.

| ID | Sev | Defect | Evidence | Suggested fix (not applied) |
| --- | --- | --- | --- | --- |
| D1 | ~~High~~ **RESOLVED** | **No executed evidence existed** at the time of the static audit: `EVIDENCE.md` shipped with an empty transcript placeholder and no command had been run against the app. | **Closed by the operator's run:** Python 3.9.6, `verify_qa.py` exit 0 (41/41), `selfcheck.py` exit 0 (all pass). Transcripts in `host-qa-verify.txt` and `host-selfcheck.txt`; `EVIDENCE.md` updated. I read both files and confirmed they are genuine. | Done — no further action. |
| D2 | Low | `--state` is a *global* option and must precede the subcommand. The natural form `python3 workshop_app.py register S2 erin --state x.json` fails with an argparse usage error (exit 2), not a helpful message. | `build_parser()` adds `--state` to the top-level parser only; README documents the ordering. | Add `--state` to each subparser as well, or use `parents=[common]`. |
| D3 | Low | A corrupt or non-JSON state file produces an uncaught `json.JSONDecodeError` traceback instead of a friendly error. | `load_state()` calls `json.load(fh)` with no `try/except`; the structural check runs only after a successful parse. | Wrap the parse in `try/except (OSError, ValueError)` and `raise SystemExit("error: ...")`. |
| D4 | Low | Structural validation is shallow: a session dict missing `waitlist`, `checked_in` or `capacity` raises `KeyError` at first use. | `load_state()` only checks `isinstance(state, dict)` and `isinstance(state["sessions"], list)`. | Validate each session's required keys on load. |
| D5 | Low (unreachable via CLI) | Queue-jumping: if a session has free capacity *and* a non-empty waiting list, `register` gives the newcomer a confirmed place ahead of existing waiters. | `cmd_register` tests `len(confirmed) < capacity` before consulting `waitlist`. Only reachable by hand-editing the state file (e.g. raising `capacity`). | Check `if session["waitlist"]: append to waitlist` first, or promote waiters whenever capacity frees up. |
| D6 | Low | No file locking. Two simultaneous runs are last-write-wins, so a concurrent registration can be lost. | `save_state()` is atomic per write but there is no lock; README assumption 5 acknowledges it. | Acceptable for a single-user local tool; state it in the release note. |
| D7 | Info | Member identity is the name string only (trimmed, case-insensitive). Two members with the same name collide, and anyone with shell access can act as any member or as the organizer — there is no authentication. | `member_key()`; README assumption 2. | Out of scope for a local society tool; must be stated as a limitation, not silently implied to be secure. |
| D8 | Info | A promoted member is appended to the end of `confirmed`, so the participant list order stops reflecting registration order after a promotion. | `session["confirmed"].append(promoted)` in `cmd_cancel`. | Cosmetic; no action needed. |
| D9 | Info | The idempotent `checkin` path returns 0 without saving. Harmless because nothing changed. | `cmd_checkin` early return. | No action needed. |

No **Medium** or **High** *code* defect was found. The single High item (D1) is
a missing-evidence/process gap, not a behaviour bug.

---

## 4. Scope compliance

* **Simple, small scope** — one 12 KB script, six commands, one JSON file. Met.
* **Stdlib / installed tools only, no downloads, no external calls** — met
  statically (see Rule 7). No `requirements.txt`, no vendored code, no URLs.
* **Preserve existing workspace files** — QA added `verify_qa.py` and
  `QA_REPORT.md` and modified nothing. `verify_qa.py` also asserts at runtime
  that the delivered `state.json` is untouched (size + mtime before/after).
* **No unconfirmed execution claims** — this report claims no execution.
* **Scratch state, seed data preserved** — there is currently **no**
  `state.json` in the workspace, so the "delivered seed data" is the
  `seed_state()` function itself. Both harnesses use a temp directory, so the
  seed is never at risk; nothing needed restoring.

---

## 5. How to close D1 (one command)

On any machine with Python 3.7+:

```bash
cd <folder containing workshop_app.py>
python3 --version
python3 verify_qa.py ; echo "verify_qa exit: $?"
python3 selfcheck.py ; echo "selfcheck exit: $?"
```

`verify_qa.py` is the independent harness: it does not reuse `selfcheck.py`, it
runs every command in a separate process against a scratch state file, and it
covers the four rules plus restart persistence, offline compliance, and edge
cases `selfcheck.py` does not (case-insensitive duplicate, unknown session,
cancel of a non-registration, repeat check-in, unregistered check-in, a second
independent FIFO test on S3, seed-only-once, and delivered-state-untouched).
Paste both transcripts into `EVIDENCE.md` under "Captured transcript".

If `verify_qa.py` reports a FAIL, the printed `actual:` block shows the real
output — send that back rather than editing the app.

---

## 6. Unresolved questions and provisional assumptions

Recorded with `ask_human`; unanswered at the time of writing, so everything
below is **provisional**.

1. **Who runs the harness?** QA cannot execute in this runtime. **Answered:**
   the requester ran both harnesses on a local host (Python 3.9.6) and supplied
   the transcripts `host-qa-verify.txt` (41/41) and `host-selfcheck.txt`
   (22/22), so D1 is RESOLVED and the evidence goal is met by executed checks.
   No longer provisional.
2. **Is name-only identity acceptable?** The user said "a member can view,
   register, cancel" without specifying identity. The app uses the name string.
   *Provisional assumption: acceptable for a single-machine society tool.*
3. **Is organizer authentication required?** Not requested; the app has none.
   *Provisional assumption: not required.*
4. **Python version on the target machine** is unverified (README requires
   3.7+ for `add_subparsers(required=True)`). *Provisional assumption: 3.7+.*
