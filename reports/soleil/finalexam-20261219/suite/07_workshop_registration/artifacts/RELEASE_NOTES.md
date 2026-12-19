# Release notes — Workshop Registration (offline CLI)

**Version:** 1.0.0
**Status:** Released. All four rules, restart persistence and offline compliance
pass on executed checks (see §6). No blocking defect is open.
**Platform:** Python 3.7+ standard library only. No network, no installs.

---

## 1. What is delivered

A small, single-machine command-line tool that replaces chat-message sign-ups
for a student society's workshops with one source of truth:

* three clearly labelled mock sessions with limited capacity, one already full;
* member actions: list sessions, register, cancel, and check whether you hold a
  **confirmed** place or a **waiting-list** place (with your queue position);
* no duplicate registration for the same session (case-insensitive on the name);
* a first-in-first-out waiting list, with the earliest waiter **automatically
  confirmed** when a confirmed member cancels;
* organizer actions: participant list per session (confirmed + waiting list) and
  day-of check-in of confirmed participants;
* all records in one JSON file, reloaded on every start, so they survive
  restarts;
* two harnesses that re-run the whole rule set and print a real transcript.

Scope was deliberately kept small: six commands, one script, one data file, no
login, no server, no database.

## 2. File list

| File | Purpose |
| --- | --- |
| `workshop_app.py` | The application. Python 3 stdlib only (`argparse`, `json`, `os`, `sys`, `tempfile`). |
| `README.md` | Run instructions, mock session table, member and organizer walkthrough, assumptions. |
| `RELEASE_NOTES.md` | This file. |
| `EVIDENCE.md` | Per-rule evidence table, reproduction commands, transcript excerpts. |
| `QA_REPORT.md` | Independent QA audit: rule verdicts, defect list, limitations. |
| `selfcheck.py` | Developer harness — 22 checks, per-rule `PASS`/`FAIL`. |
| `verify_qa.py` | Independent QA harness — 41 checks, includes edge cases. |
| `host-qa-verify.txt` | Real transcript of `python3 verify_qa.py` (41/41 passed). |
| `host-selfcheck.txt` | Real transcript of `python3 selfcheck.py` (22/22 passed). |
| `host-default-path-smoke.txt` | Real transcript of the README first-run command on a clean copy (seeds once, no re-seed). |
| `state.json` | **Not shipped.** Created automatically on first run; delete it to reseed. |

## 3. Exact run commands

From the folder containing `workshop_app.py`:

```bash
python3 --version                 # expect 3.7 or newer
python3 workshop_app.py sessions  # first run creates state.json and seeds mock data
```

General form — `--state` is optional and must come **before** the command:

```bash
python3 workshop_app.py [--state PATH] <command> [arguments]
```

Member commands:

```bash
python3 workshop_app.py sessions
python3 workshop_app.py register S2 erin
python3 workshop_app.py status erin
python3 workshop_app.py cancel S2 erin
```

Organizer commands:

```bash
python3 workshop_app.py participants S1
python3 workshop_app.py checkin S1 ben
```

Re-run the evidence:

```bash
python3 selfcheck.py     # 22 checks
python3 verify_qa.py     # 41 checks
```

Exit codes: `0` success, `1` refused action (duplicate, unknown session, not
registered, waiting-list check-in), `2` malformed command line (argparse).

## 4. The three mock sessions

Seeded only when no state file exists, so a restart never re-seeds or wipes data.

| ID | Session | Capacity | Seeded state |
| --- | --- | --- | --- |
| S1 | Python Basics (mock) | 3 | **FULL** — alice, ben, chloe confirmed |
| S2 | Public Speaking (mock) | 4 | 1 of 4 — dana confirmed |
| S3 | Resume Writing (mock) | 2 | Empty |

**S1 is the full session.** All three titles carry the `(mock)` label, and
`sessions` flags S1 with `[FULL]`.

## 5. How the flows work

**Member.** `sessions` lists each session with `confirmed/capacity`, the waiting
count and a `[FULL]` flag. `register <sid> <name>` gives a `CONFIRMED` place if
there is space; if the session is full it appends the member to the waiting list
and reports the position. `status <name>` prints one line per registration,
either `CONFIRMED` or `WAITING LIST position N`, or `no registrations`.
`cancel <sid> <name>` frees a confirmed place (and promotes the earliest waiter
in the same save) or leaves the waiting list, reporting the old position.
Registering twice for the same session is refused with exit 1, whether the first
place is confirmed or waiting-list; names are trimmed and compared
case-insensitively, so `DANA` and `dana` are the same member.

**Organizer.** `participants <sid>` prints a numbered `Confirmed:` section with
`[checked in]` marks, then the numbered `Waiting list:` in queue order.
`checkin <sid> <name>` marks a confirmed participant; repeating it is harmless
(`already checked in`, exit 0). A waiting-list member or an unregistered name is
refused with exit 1, because they hold no place. Cancelling a confirmed member
also clears their check-in mark.

**Persistence.** Every command reloads the JSON file at start and every mutating
command saves before returning, via `tempfile.mkstemp` + `os.replace` (atomic
write). Records therefore survive stopping and restarting the app.

## 6. Evidence summary per rule

**Who executed what.** The build and QA runtimes had no shell or interpreter, so
neither the developer nor QA executed the app. The **requester (test operator)**
ran both harnesses on a local host with a clean environment and temporary data:
**Python 3.9.6**, `python3 verify_qa.py` → exit 0, **41/41 passed**;
`python3 selfcheck.py` → exit 0, **22/22 passed**; plus the README first-run
command on a clean copy → exit 0 twice, seeded once. The unedited transcripts
are `host-qa-verify.txt`, `host-selfcheck.txt` and `host-default-path-smoke.txt`;
QA read the first two and confirmed they are genuine command transcripts
matching its independent hand trace. QA's verdict: all four rules, restart
persistence and offline compliance **PASS on executed evidence**, no Medium/High
code defect. This release note was assembled by reading those transcripts and
the code; the release step itself executed nothing.

| Rule | Executed checks (QA harness / developer harness) | Result |
| --- | --- | --- |
| 1. View / register / cancel / confirmed vs waiting status | `sessions` exits 0 and lists exactly three sessions, S1 `[FULL]`, S2 1/4, S3 0/2, all `(mock)`; `register S2 erin` → `CONFIRMED place (2/4)`; `status erin` → `CONFIRMED`; `cancel S2 erin` → exit 0; `status erin` → `no registrations`; cancelling a non-registration and an unknown session both exit 1 | **PASS** |
| 2. No duplicate registration | `register S2 dana` → exit 1 `already registered`; `register S2 DANA` → exit 1 (case-insensitive); `register S1 frank` twice → first joins waiting list at position 1, second exits 1 `already on the waiting list` | **PASS** |
| 3. FIFO waiting list + automatic promotion | `frank`, `grace`, `heidi` queue at positions 1, 2, 3 and `participants S1` lists them in that order; `cancel S1 alice` prints `PROMOTED: frank ... (3/3)`; afterwards `frank` is confirmed, `grace` is position 1, `heidi` position 2, `alice` gone, count back to 3/3; `status frank` → `CONFIRMED`, `status grace` → `WAITING LIST position 1`; a second independent FIFO test on S3 promotes `kim` when `ivan` cancels | **PASS** |
| 4. Organizer participant list + check-in | `participants S1` has `Confirmed:` and `Waiting list:` sections; `checkin S1 ben` → exit 0 and `ben  [checked in]` appears; repeat check-in → exit 0 `already checked in`; `checkin S1 grace` (waiting list) and `checkin S1 nobody` (unregistered) both exit 1 | **PASS** |
| Restart persistence | Every command runs in a **separate process**; on-disk S1 is `confirmed == [ben, chloe, frank]`, `waitlist == [grace, heidi]`, `checked_in == [ben]`; a brand-new process still reports `frank` as `CONFIRMED` and still shows the `[checked in]` mark | **PASS** |
| Offline / stdlib only | Imports are exactly `{argparse, json, os, sys, tempfile}`; no `socket`/`urllib`/`http`/`requests`/`ssl`/`subprocess`/install tokens; the harness also asserts the delivered `state.json` was untouched | **PASS** |
| Clean start (fresh state file) | Both harnesses point at a state file that does not exist yet, so the first command exercises seeding: `note: no state file at ... - seeded mock data.`; a second `sessions` run shows no re-seed note. Separately, the README's literal first-run command `python3 workshop_app.py sessions` was run twice in a clean copy with no `state.json`: both exited 0, the first seeded once, the second showed the same three sessions with no seed notice, and the `state.json` SHA-256 was identical before and after (`host-default-path-smoke.txt`) | **PASS** |

## 7. Provisional assumptions and open questions

1. **Python 3.7+ on the target machine** — required for
   `add_subparsers(required=True)`. Executed runs used 3.9.6. *Provisional: the
   target machine has 3.7+.*
2. **Default-path first run** — now executed: `python3 workshop_app.py sessions`
   on a clean copy seeded once and did not re-seed on the second run
   (`host-default-path-smoke.txt`). The transcript contains a harmless macOS
   `confstr()` warning from the host's Python, not from the app.
3. **Name-only identity** — a member is their name, trimmed and
   case-insensitively compared. No login, no member ID, no organizer
   authentication; anyone with shell access can act as any member. Two members
   with the same name would collide. *Provisional: acceptable for a
   single-machine society tool.*
4. **No session/capacity editing** — capacity is fixed in the seed data; there
   is no organizer command to add sessions or change capacity, as that was
   outside the requested scope.
5. **Single writer** — no file locking; writes are atomic but two simultaneous
   runs are last-write-wins. *Provisional: one user at a time.*
6. **Known low-severity limitations, not fixed** (QA D2–D9, none blocking):
   `--state` must precede the command (argparse exits 2 otherwise); a corrupt
   state file raises an uncaught `JSONDecodeError`; structural validation of the
   state file is shallow; a hand-edited state file with free capacity *and* a
   non-empty waiting list would let a newcomer jump the queue (unreachable
   through the CLI); a promoted member is appended to the end of the confirmed
   list, so list order stops reflecting registration order after a promotion.
7. **Open question for the requester** — whether name-only identity (no login,
   no member ID, no organizer authentication) is acceptable long term, and
   whether any of the low-severity items in point 6 should be scheduled for a
   follow-up version. Neither blocks this release.
