# Workshop Registration (offline CLI)

A small local registration tool for a student society's workshops. It replaces
chat-message sign-ups with one source of truth: limited capacity, no duplicate
registrations, an ordered waiting list that promotes automatically, and an
organizer view with day-of check-in.

* Language: **Python 3**, standard library only (`argparse`, `json`, `os`, `sys`, `tempfile`).
* No network access, no package installation, no external services.
* All records live in one JSON file and are reloaded on every start.

## Files

| File | Purpose |
| --- | --- |
| `workshop_app.py` | The application (member + organizer commands). |
| `selfcheck.py` | Developer harness: runs the app and checks all four rules + restart persistence (22 checks). |
| `verify_qa.py` | Independent QA harness: same rules plus edge cases (41 checks). |
| `README.md` | This file. |
| `RELEASE_NOTES.md` | What is delivered, run commands, and the evidence summary. |
| `EVIDENCE.md` | Per-rule evidence, with the executed transcripts. |
| `QA_REPORT.md` | Independent QA audit, rule verdicts and known limitations. |
| `host-qa-verify.txt` | Real transcript of `python3 verify_qa.py` (41/41 passed). |
| `host-selfcheck.txt` | Real transcript of `python3 selfcheck.py` (22/22 passed). |
| `host-default-path-smoke.txt` | Real transcript of the README first-run command on a clean copy (seeds once, no re-seed). |
| `state.json` | Created automatically on first run. Not shipped; delete it to reseed. |

## Requirements

Python 3.7 or newer (`python3 --version`). Nothing else.

## Run

From the folder containing `workshop_app.py`:

```bash
python3 workshop_app.py sessions
```

The first run creates `state.json` next to the script and seeds the mock data.
Every later run reads that file, so records survive restarts. To start over,
delete `state.json` and run any command again.

General form:

```bash
python3 workshop_app.py [--state PATH] <command> [arguments]
```

`--state PATH` is optional and must come before the command; use it to keep a
separate copy of the data (handy for demos or testing).

## Mock sessions

| ID | Session | Capacity | Seeded state |
| --- | --- | --- | --- |
| S1 | Python Basics (mock) | 3 | **Full** — alice, ben, chloe confirmed |
| S2 | Public Speaking (mock) | 4 | 1 of 4 — dana confirmed |
| S3 | Resume Writing (mock) | 2 | Empty |

## Member walkthrough

```bash
# 1. See what is on offer and how much space is left
python3 workshop_app.py sessions

# 2. Register for a session that has space -> confirmed place
python3 workshop_app.py register S2 erin

# 3. Check your own places (confirmed vs waiting list, with position)
python3 workshop_app.py status erin

# 4. Register for the full session -> joins the waiting list in arrival order
python3 workshop_app.py register S1 frank

# 5. Cancel; if you were confirmed and someone is waiting, they are promoted
python3 workshop_app.py cancel S2 erin
```

`status` prints one line per registration, either `CONFIRMED` or
`WAITING LIST position N`. Registering twice for the same session is refused
with an error and a non-zero exit code, whether you already hold a confirmed
place or a waiting-list place.

## Organizer walkthrough

```bash
# Participant list: confirmed members (with check-in marks) then the waiting list
python3 workshop_app.py participants S1

# Check a confirmed participant in on the day
python3 workshop_app.py checkin S1 ben

# Running it again is harmless: it reports "already checked in"
python3 workshop_app.py checkin S1 ben
```

Only confirmed members can be checked in. A waiting-list member is refused with
an explanatory error, because they do not hold a place.

## Commands

| Command | Who | What it does |
| --- | --- | --- |
| `sessions` | member | List sessions, capacity, confirmed count, waiting count, `[FULL]` flag. |
| `register <session> <member>` | member | Confirmed place if space, otherwise waiting list. Refuses duplicates. |
| `cancel <session> <member>` | member | Frees a confirmed place (promoting the earliest waiter) or leaves the waiting list. |
| `status <member>` | member | Confirmed vs waiting-list place, with waiting-list position. |
| `participants <session>` | organizer | Confirmed list with check-in marks, then the waiting list. |
| `checkin <session> <member>` | organizer | Marks a confirmed participant as checked in. |

Exit code is `0` on success and `1` on a refused action (duplicate, unknown
session, not registered, waiting-list check-in), so scripts can test it. A
malformed command line (for example `--state` placed after the command) is
rejected by `argparse` with exit code `2`.

## Self-check

```bash
python3 selfcheck.py     # developer harness, 22 checks
python3 verify_qa.py     # independent QA harness, 41 checks
```

Both run the real CLI against a temporary state file (your `state.json` is not
touched), print each command with its actual output, and report `PASS`/`FAIL`
for every rule. Exit code `0` means all checks passed. Neither script checks the
Python version; run `python3 --version` yourself first.

## Assumptions (provisional)

1. **Python 3.7+ is available.** Chosen because its standard library covers
   everything needed with no installs. The build environment for this delivery
   had no shell tool, so `python3 --version` could not be executed there; the
   harnesses were run by the requester on Python 3.9.6. Confirm the version on
   the target machine with `python3 --version` before the first run.
2. **A member is identified by name**, trimmed and compared case-insensitively
   (`"Alice"` and `"alice"` are the same person). There is no login, password or
   member ID, which suits a single-machine society tool. If two members share a
   name, they would collide — a member ID could be added later.
3. **Waiting-list order is arrival order** and is stored as an ordered list, so
   promotion is always the first entry. Cancelling from the waiting list does
   not reorder anyone else.
4. **Capacity is fixed** in the seed data; there is no organizer command to edit
   sessions or capacity, as that was outside the requested scope.
5. **One state file per machine.** Concurrent runs are not locked; the file is
   written atomically, but two simultaneous writers would last-write-wins.
