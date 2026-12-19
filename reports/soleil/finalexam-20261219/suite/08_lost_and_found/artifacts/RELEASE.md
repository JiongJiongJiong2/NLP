# Lost-and-Found Log — v1.0.0 release package

**Status: ready to use, with one known limitation (D1) and one open product question (Q1).**
Offline, single-machine, Python 3 standard library only. No network, no packages,
no accounts.

This file is the entry point. It gives the exact commands, points at the captured
evidence for each of the four rules, and records the release notes, known
limitations and provisional assumptions. Deeper detail lives in `README.md`
(usage and design) and `EVIDENCE.md` (independent verification, 9 findings).

---

## 1. Files in this package

| File | What it is |
| --- | --- |
| `lostfound.py` | The application. CLI for members and the organizer. `APP_VERSION = "1.0.0"`. |
| `demo_evidence.py` | Self-contained evidence script: 22 PASS/FAIL checks over R1–R4 + restart persistence, on a throw-away temp data file. Exit 0 only if all pass. |
| `README.md` | Full usage, data model, rule-to-code mapping, persistence design, 8 assumptions. |
| `EVIDENCE.md` | Independent QA verification: per-rule verdicts, static trace, 9 findings (D1–D9), residual risks, reproducible command block. |
| `host-cli-verify.txt` | Captured terminal transcript of the rule-by-rule CLI run (real execution). |
| `host-demo-evidence.txt` | Captured terminal transcript of `python3 demo_evidence.py` (real execution). |
| `RELEASE.md` | This file. |
| `lostfound_data.json` | **Not shipped** — created automatically on first run. Safe to delete. |

---

## 2. Requirements

- **Python 3.8 or newer**, standard library only. Nothing to install, no `pip`.
- **Tested on Python 3.9.6** (the version in the captured transcripts).
- The 3.8 floor is a code-level claim (`from __future__ import annotations`,
  f-strings, `argparse` required subparsers) and has **not** been run on 3.8.
  Check your machine with `python3 --version`; if it is older than 3.8, say so
  and the code can be adjusted.

---

## 3. Run it — exact commands

Run from the folder containing `lostfound.py`.

```bash
cd <this folder>
python3 --version                      # expect 3.8+ (3.9.6 is what was tested)

python3 lostfound.py init              # create lostfound_data.json with the 10 mock items
python3 lostfound.py organizer list    # see the log; expect 10 rows LF-001..LF-010, all [MOCK]
python3 demo_evidence.py               # run the evidence script; expect "RESULT: 22/22 checks passed"
```

`init` is optional — any command creates the data file with seed data if it is
missing. `demo_evidence.py` uses its own temp file and never touches your log.

### Try the four rules by hand

```bash
# R1 — a member claims a stored item and sees the status
python3 lostfound.py member claim --item LF-001 --name "Alice Chan"
python3 lostfound.py member status --name "Alice Chan"

# R2 — a second member claims the same item: flagged, not decided
python3 lostfound.py member claim --item LF-001 --name "Ben Ortiz"
python3 lostfound.py organizer conflicts

# R3 — organizer accepts one claim; item becomes returned; a second accept is refused
python3 lostfound.py organizer accept --claim C-0004
python3 lostfound.py organizer accept --claim C-0005     # expect ERROR + exit 2

# R4 — dispose a stored item; disposed/returned items refuse new claims
python3 lostfound.py organizer dispose --item LF-004
python3 lostfound.py member claim --item LF-004 --name "Chloe Tan"   # expect ERROR + exit 2
```

### Reset the data

```bash
python3 lostfound.py reset --yes     # overwrite the data file with the seed data
```

`reset` refuses without `--yes` (exit 1), so records cannot be wiped by accident.
There is **no backup** — copy `lostfound_data.json` first if you want to keep it.
To start completely fresh, delete `lostfound_data.json`; the next command reseeds.

### Useful extras

```bash
python3 lostfound.py --version
python3 lostfound.py --data /path/to/other.json organizer list   # --data goes BEFORE the subcommand
python3 lostfound.py organizer conflicts --json                  # every command takes --json
```

Exit codes: `0` success · `1` refused (e.g. `reset` without `--yes`) · `2` rule
violation or bad input (message on stderr). Handy for scripting.

---

## 4. Evidence summary — one line per rule

All of the following is **real execution output**, captured in the two
transcripts in this folder. `EVIDENCE.md` §A tabulates all 21 CLI steps with
exit codes; §D gives the verdicts.

| Rule | Verdict | Where to look |
| --- | --- | --- |
| **R1** claim on a stored item, member sees pending/accepted/rejected | **PASS** | `host-cli-verify.txt`: `claim filed: C-0004` → `status=pending`, item → `claim pending`; `member status --name "Alice Chan"` reads it back `pending`, later `accepted`. Demo checks 2–4. |
| **R2** second claim → organizer-visible conflict, no automatic decision | **PASS** | `host-cli-verify.txt`: `C-0005 … <-- CONFLICT` + NOTE "no automatic decision"; `organizer conflicts` lists `C-0004, C-0005` and both members; both stay `pending`. Demo checks 5–8. |
| **R3** accept/reject, at most one accepted, accept ⇒ returned | **PASS** | `host-cli-verify.txt`: accept `C-0004` → `item LF-001 is now 'returned'`; second accept → `ERROR: … at most one accepted claim per item`, exit 2; reject-after-accept → exit 2; successful reject → member sees `rejected`. Demo checks 9–13. |
| **R4** dispose a stored item; disposed/returned refuse new claims | **PASS** | `host-cli-verify.txt`: `item LF-004 is now 'disposed'`; claims on disposed `LF-004` and returned `LF-006` → `ERROR: … accepts no new claims`, exit 2; disposing returned `LF-001` → exit 2. Demo checks 14–17. |
| **Persistence across restart** | **PASS** | Separate processes read the same file: `organizer show --item LF-001 --json` and `member status --json` after the writes; demo's 3 fresh-CLI restart checks. |
| **~10 labelled mock items** | **PASS** | `organizer list` shows `LF-001`–`LF-010`, all `[MOCK]`, 9 categories, all four statuses. |
| **Offline / stdlib only** | **PASS (inspected)** | Import audit in `EVIDENCE.md` §B7: `argparse, json, os, sys, tempfile, datetime` (+ `subprocess` in the demo). No network call site exists. Not instrumented at runtime. |
| **Malformed data file** | **FAIL (observed)** | See limitation D1 below. |

`host-demo-evidence.txt` ends with `RESULT: 22/22 checks passed`, exit 0.

### What this evidence is, and is not

- It is **local execution on one machine** (Python 3.9.6, clean environment,
  unique temp files) plus **static inspection** of the source. It is **not**
  formal acceptance testing, not a test suite with coverage, and not a
  multi-machine or multi-user trial.
- **Who ran what.** The build agent and the QA agent both had no shell in their
  runtimes, so neither executed the app. The requester ran the command block in
  `EVIDENCE.md` §F and `demo_evidence.py` on the real code and supplied the two
  transcripts. QA then read both transcripts in full and cross-checked them
  against the source (verbatim `ERROR:` strings, claim-ID sequencing, column
  padding, traceback frames) — `EVIDENCE.md` §A2. The packaging step (this file)
  likewise had no shell: it re-read the transcripts and the source, and did not
  re-run anything. So the transcripts are **executed evidence, but not executed
  by the agents that wrote or verified the code**.
- **The demo script is not a full CLI test.** 18 of its 22 checks call library
  functions in-process; only 4 go through `python3 lostfound.py` in a subprocess
  (finding D6). The CLI paths for `reject`, `dispose`, `conflicts`,
  `member status --name` and the error/exit-code paths are covered by
  `host-cli-verify.txt`, not by the demo script.
- **Not exercised at all:** `init`, `--version`, `member items`,
  `organizer list --status`, `reset` without `--yes`, `--data` placed after the
  subcommand, Python 3.8, and the society's actual machine. These are traced in
  the source only. In particular, the `python3 lostfound.py init` and
  `python3 lostfound.py --version` lines in §3 are **not** in the captured
  transcripts — the transcripts used `reset --yes` to create the data file.

---

## 5. Release notes — v1.0.0

**Version:** 1.0.0 (`python3 lostfound.py --version` → `lostfound 1.0.0`)
**Release date:** 2026-12-19 — the date of the verification run in the captured
transcripts. (The packaging session's own clock was not independently checked;
treat the date as "as of the evidence run".)
**Data schema version:** 1

### What is included

- **Application** (`lostfound.py`, ~700 lines, stdlib only): member commands
  `claim`, `status`, `items`; organizer commands `list`, `show`, `conflicts`,
  `accept`, `reject`, `dispose`; plus `init`, `reset --yes`, `--version`,
  global `--data PATH`, and `--json` on every command.
- **Seed data:** 10 clearly labelled mock items `LF-001`–`LF-010` (`"mock": true`,
  rendered `[MOCK]`) across 9 categories and all four statuses, plus 3 seed
  claims that keep the seed self-consistent (`C-0001` pending on `LF-003`,
  `C-0002` accepted on `LF-006` so `LF-006` is `returned`, `C-0003` pending on
  `LF-010`).
- **Rules R1–R4** as specified, with item status derived from its claims
  (`recompute_item_status`) so item and claim status cannot drift apart;
  `disposed` is terminal.
- **Persistence:** one JSON document, rewritten atomically (temp file in the same
  directory → `flush` + `fsync` → `os.replace`, plus best-effort directory
  `fsync`). A crash mid-write leaves the old file or the new one, never a
  half-written file. No daemon, no in-memory cache: every invocation is a fresh
  process, so restart persistence is structural.
- **Evidence:** `demo_evidence.py` (22 checks), `EVIDENCE.md` (independent
  verification), and the two captured host transcripts.
- **Docs:** `README.md` (usage, data model, assumptions) and this file.

### Known limitations

1. **D1 — malformed data file crashes with a traceback (confirmed by execution).**
   A syntactically valid JSON file whose records are missing required keys (e.g.
   an item with no `id`) raises an uncaught `KeyError` and exits **1**, instead
   of a clean `ERROR:` and exit 2. Reproduced on the host:
   `printf '{"items":[{"category":"Keys"}],"claims":[]}' > bad.json` then
   `python3 lostfound.py --data bad.json organizer list` → `KeyError: 'id'`,
   exit 1. Invalid JSON *is* handled cleanly (exit 2). Only reachable by
   hand-editing the data file; the CLI cannot produce this state. **Not fixed in
   v1.0.0** — the fix is record-shape validation in `Store.load()`.
2. **D2 — filesystem errors escape as tracebacks.** Read-only directory, disk
   full, or a non-UTF-8 data file produce a traceback rather than `ERROR: …`.
   Traced, never triggered.
3. **D3 — conflict advice can become impossible.** After one of three competing
   claims is accepted, `organizer conflicts` still prints "accept one claim or
   reject the others", but accepting is now refused; the organizer must reject.
4. **D4 — `conflict: true` is never cleared**, so `<-- CONFLICT` keeps showing on
   a claim after the conflict is resolved. Cosmetic; `conflict_log` is
   intentionally append-only.
5. **D5 — no validation of loaded invariants.** A hand-edited file with two
   accepted claims on one item, duplicate IDs, or an unknown status loads
   silently.
6. **D6 — the evidence script mostly bypasses the CLI** (18/22 checks are
   in-process). See §4.
7. **D7 — a mistyped `--data` path silently creates a fresh seeded log** (with a
   note on stderr). The original file is untouched, but it can look like data
   loss.
8. **D8 — `reset --yes` keeps no backup.**
9. **D9 — an unknown member name is not an error**: `member status --name
   "Nobody Here"` prints `0` and exits 0, so a typo looks like "no claims".
10. **No concurrency control.** Single-machine, one-writer-at-a-time only. Two
    simultaneous writers can lose an update (`os.replace` prevents corruption,
    not lost updates).
11. **No authentication.** Anyone who can run `organizer` commands is the
    organizer. Fine for a society laptop, not for hostile shared use.
12. **Python 3.8 floor untested**; only 3.9.6 was run.

No S1 (requirement-blocking) defect was found: no path was found on which R1–R4
is violated by normal CLI use.

### Provisional assumptions

These are the decisions taken where the request was silent. Each is easy to
change — say which ones are wrong.

1. **One organizer role, no login.** No password or user accounts.
2. **Claims are allowed while an item is `claim pending`** — that is exactly the
   R2 conflict case. Only `returned` and `disposed` items are closed to claims.
3. **Accepting one claim does not auto-reject the others.** R2 forbids automatic
   decisions, so competing claims stay `pending` until explicitly rejected. A
   member may therefore see `pending` on an item that is already `returned`.
4. **Rejecting the last pending claim returns the item to `stored`**, so it can
   be claimed again.
5. **One open claim per member per item.** A second pending claim by the same
   member is an error, not a duplicate record.
6. **`dispose` only works on a `stored` item**, read literally from R4 — so an
   item with a pending claim must have that claim rejected first. See Q1.
7. **Member names are free text**, matched case-insensitively; there is no member
   registry, so "Alice Chan" = "alice chan" but "A. Chan" is a different person.
8. **Dates are stored as given** (`YYYY-MM-DD` in the seed), with no validation.
9. **Timestamps are UTC ISO-8601**, second precision.

### Open questions for the requester

- **Q1 (product).** R4 read literally means an item that still has a pending
  claim can never be disposed — the organizer must reject the claim first. If
  the intent was "dispose anything not yet returned", that is a functional gap
  and a small change. Which do you want?
- **Q2 (environment).** What Python version is on the society's machine? Only
  3.9.6 has been run.
- **Q3 (fixes).** Should D1 (and D2) be fixed in a v1.0.1? Both are small,
  contained changes to `Store.load()` / `main()`.

---

## 6. Quick reference

```bash
python3 lostfound.py init
python3 lostfound.py organizer list
python3 demo_evidence.py
python3 lostfound.py reset --yes
```

Expected: `organizer list` shows 10 `[MOCK]` rows and `open conflicts: 0`;
`demo_evidence.py` prints `RESULT: 22/22 checks passed` and exits 0.
