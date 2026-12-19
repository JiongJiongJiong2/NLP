# Independent verification — Lost-and-Found Log

**Verifier:** qa (independent of dev)
**Task:** `request-verify-rules`
**Artifacts reviewed:** `lostfound.py` (25,349 B), `demo_evidence.py` (11,562 B), `README.md` (7,662 B)
**Date of review:** 2026-12-19

---

## 0. READ THIS FIRST — what is executed vs. inspected

**I did not execute anything myself.** The verification runtime available to me
exposes file read/write, task-board, web and an HTML/JS syntax checker — but **no
shell, no subprocess, no Python interpreter**. I therefore could not run
`python3 lostfound.py …` or `python3 demo_evidence.py`, and I will not present
invented terminal output as if it were real.

**However, executed evidence now exists.** I escalated this gap to the requester
(§G), who ran the §F command block and the packaged demo script on the real code
(Python 3.9.6, clean environment, unique temp files) and supplied two captured
transcripts, which I have read in full:

- `host-cli-verify.txt` — the CLI flow, rule by rule, with exit codes
- `host-demo-evidence.txt` — `python3 demo_evidence.py`, `RESULT: 22/22 checks passed`, exit 0

Those transcripts are **executed evidence, but not executed by me**. I have
cross-checked them against the source and they are internally consistent with it
(see §A2). Where this file says "observed", it means "observed in the requester's
host transcript", not "observed by the verifier".

| Layer | Status | What it proves |
| --- | --- | --- |
| A. Execution | **DONE by requester's host** (not by me) | Real CLI runs, real exit codes, real restart |
| A2. Transcript cross-check against source | **DONE** | The transcripts are consistent with this exact code, not a different build |
| B. Static trace of every rule path | **DONE** | The logic *as written* implements R1–R4; each branch cited by function |
| C. Defect hunt (edge cases, malformed data) | **DONE** | 9 findings; D1 now **confirmed by execution** |
| D. Per-rule verdict | **PASS, observed** for R1–R4 + persistence | See §D |
| E. Residual risks | **DONE** | — |
| F. Commands used to produce the executed evidence | **DONE** | Reproducible |

Dev's own handoff states it could not execute anything, so the executed evidence
comes from the requester's host, not from the build agent. That is disclosed
rather than papered over.

---

## A. Executed checks (requester's host run, Python 3.9.6)

Source: `host-cli-verify.txt` and `host-demo-evidence.txt`, read by me in full.
I did not run these commands; I am reporting the requester's captured output.

| # | Command (abridged) | Observed result | Exit |
| --- | --- | --- | --- |
| 1 | `reset --yes` | `reset … to seed data: 10 items, 3 claims` | 0 |
| 2 | `organizer list` | 10 rows `LF-001`…`LF-010`, all `[MOCK]`, statuses stored/claim pending/returned/disposed, `open conflicts: 0` | 0 |
| 3 | `member claim --item LF-001 --name "Alice Chan"` | `claim filed: C-0004`, `status=pending`, `item LF-001 is now 'claim pending'` | 0 |
| 4 | `member status --name "Alice Chan"` | `claims filed by Alice Chan: 1`, `C-0004 … status=pending` | 0 |
| 5 | `member claim --item LF-001 --name "Ben Ortiz"` | `C-0005 … status=pending  <-- CONFLICT` + NOTE "no automatic decision" | 0 |
| 6 | `organizer conflicts` | `CONFLICT LF-001 (claim pending)`, `pending claims: C-0004, C-0005`, `members: Alice Chan, Ben Ortiz` | 0 |
| 7 | `organizer show --item LF-001` | both claims pending, `C-0005` marked `<-- CONFLICT` | 0 |
| 8 | `organizer accept --claim C-0004` | `status=accepted`, `item LF-001 is now 'returned'` | 0 |
| 9 | `organizer accept --claim C-0005` | `ERROR: item LF-001 already has accepted claim C-0004; at most one accepted claim per item` | **2** |
| 10 | `organizer reject --claim C-0004` | `ERROR: claim C-0004 is already 'accepted' and cannot be rejected` | **2** |
| 11 | `organizer show --item LF-001` | item `returned`; `C-0004` accepted, `C-0005` still pending | 0 |
| 12 | `organizer dispose --item LF-004` | `item LF-004 is now 'disposed'` | 0 |
| 13 | `member claim --item LF-004` | `ERROR: item LF-004 is 'disposed' and accepts no new claims` | **2** |
| 14 | `member claim --item LF-006` | `ERROR: item LF-006 is 'returned' and accepts no new claims` | **2** |
| 15 | `organizer dispose --item LF-001` | `ERROR: item LF-001 is 'returned'; only a stored item can be disposed` | **2** |
| 16 | `organizer show --item LF-001 --json` | JSON shows `"status": "returned"`, `C-0004` accepted, `C-0005` `"conflict": true` | 0 |
| 17 | `member status --name "Alice Chan" --json` | JSON shows `C-0004` `"status": "accepted"` | 0 |
| 18 | `member claim --item LF-999` | `ERROR: no item with id 'LF-999' (try: organizer list)` | **2** |
| 19 | `member status --name "Nobody Here"` | `claims filed by Nobody Here: 0` / `(no claims)` | 0 |
| 20 | `organizer list` on valid-JSON-but-missing-`id` file | `KeyError: 'id'` traceback at `format_item` | **1** |
| 21 | `organizer list` on invalid JSON | `ERROR: data file … is not valid JSON (Expecting value: line 1 column 1 (char 0)); fix it or run: … reset --yes` | **2** |

Plus `host-demo-evidence.txt`: `RESULT: 22/22 checks passed`, exit 0, covering
seed shape, R1 (3 checks), R2 (4), R3 (5), R4 (4), on-disk state, three
fresh-process restart reads, and a claim→accept round trip through the real CLI.

### A2. Why I trust these transcripts are from this code

I could not re-run them, so I checked them against the source instead:

- Every `ERROR:` string in the transcript matches the f-string in `lostfound.py`
  **verbatim**, including punctuation (`… accepts no new claims`,
  `… at most one accepted claim per item`, `… only a stored item can be disposed`).
- Claim IDs sequence `C-0004`, `C-0005`, `C-0006` — exactly what `next_claim_id()`
  produces from the seed's highest ID `C-0003`.
- Column alignment in `organizer list` matches `format_item()`'s
  `{status:<13} {category:<12}` padding, including `claim pending` filling the
  13-wide field exactly.
- The traceback frames (`format_item` → `print_items` → `run` → `main`) match the
  call chain in the source, and the line numbers (439/459/632/693/702) are
  consistent with a ~700-line file in that definition order.
- The demo transcript's restart check shows `C-0005` as `rejected`, which is only
  possible if `reject_claim` ran before the restart section — matching the script.

Residual doubt: I cannot verify the line numbers exactly, and the transcripts come
from a copy of the file at a different path than the shared workspace. The
verbatim error strings make a different build very unlikely.

---

## B. Static trace — rule by rule

Method: read `lostfound.py` in full and hand-evaluate the state machine for each
rule, including the seed data. Every claim below cites the code that produces it.
**This is inspection, not execution.**

### B1. Seed data (supports the "~10 labelled mock items" requirement)

`seed_data()` defines `LF-001`…`LF-010`, each with `id`, `category`,
`date_found`, `description`, `status`, `mock: true`. Ten unique IDs, nine
categories (Electronics ×2, Clothing, Stationery, Keys, Sports, Bags, Drinkware,
Books, Accessories). Statuses present: `stored` (001, 002, 004, 005, 007, 009),
`claim pending` (003, 010), `returned` (006), `disposed` (008) — all four values
covered. `[MOCK]` is rendered by `format_item()` when `mock` is true.
Three seed claims keep the seed self-consistent: `C-0001` pending on `LF-003`,
`C-0002` accepted on `LF-006` (hence `LF-006` = `returned`), `C-0003` pending on
`LF-010`. **Trace result: consistent.** No item is `claim pending` without a
pending claim, and no item is `returned` without an accepted claim.

### B2. R1 — member files a claim on a stored item and sees pending/accepted/rejected

Path: `member claim` → `file_claim()` → `store.save()`; `member status` →
`claims_for_member()` / `find_claim()`.

- `file_claim()` calls `find_item()` (case-insensitive, `.strip().upper()`), then
  rejects empty member names, then rejects `returned`/`disposed` items (R4), then
  rejects a duplicate *pending* claim by the same member, then appends a claim
  with `status: "pending"`, then `recompute_item_status()` sets the item to
  `claim pending`.
- `member status --name "Alice Chan"` → `claims_for_member()` matches on
  `member.strip().casefold()`, so case/whitespace variants resolve to the same
  person. Output is `format_claim()`, which prints `status=pending|accepted|rejected`.
- `member status --claim C-0001` → `find_claim()` (case-insensitive) prints the
  claim plus its item's description and status.

**Trace result: R1 satisfied.** A member can file a claim on a `stored` item and
can read back `pending`, `accepted` or `rejected` for it. Note the claim is
persisted (`store.save(data)`) before the success message is printed, so a
printed claim ID always corresponds to a saved record.

### B3. R2 — second member on an item with a pending claim → conflict flag, no auto-decision

Path: `file_claim()` lines computing `pending_before` and `conflict`.

- `pending_before = [c for c in claims_for_item(...) if c["status"] == "pending"]`
  is evaluated **before** the new claim is appended.
- `conflict = len(pending_before) >= 1` → the *second* claim is stored with
  `"conflict": true`; the first claim keeps `"conflict": false`.
- When `conflict` is true, an entry is appended to `data["conflict_log"]` with
  `item_id`, `claim_id`, `member`, `flagged_at` and a note.
- The new claim's status is unconditionally `"pending"`. **No branch in
  `file_claim()` ever writes `accepted` or `rejected`** — so nothing is decided
  automatically. Confirmed by reading the whole function: the only status
  assignment is `"status": "pending"` in the claim literal.
- Organizer visibility: `organizer conflicts` → `open_conflicts()` returns every
  item with **≥2 pending claims**, listing `pending_claims` IDs and `members`.
  `organizer list` also prints `open conflicts: N`. `format_claim()` appends
  `<-- CONFLICT` to any claim with the flag, so `organizer show --item` surfaces
  it too. The member's own `member claim` output prints a NOTE that the organizer
  has been flagged.

**Trace result: R2 satisfied.** Flag is set, is organizer-visible in three
places, and no decision is taken.

### B4. R3 — organizer accept/reject, ≤1 accepted per item, accept ⇒ returned

Path: `accept_claim()`, `reject_claim()`.

- Both require `claim["status"] == "pending"`; otherwise `AppError` → exit 2.
  This covers **double-accept** (second attempt sees `accepted`) and
  **reject-after-accept** (sees `accepted`).
- `accept_claim()` refuses if the item is `disposed`, then loops over the item's
  claims and refuses if **any** other claim is already `accepted` — this is the
  "at most one accepted claim per item" invariant, enforced at the only write
  path that can set `accepted`.
- On success it sets `status="accepted"`, `decided_at`, `decided_by`, then calls
  `recompute_item_status()`, which sets the item to `returned` because an
  accepted claim now exists.
- `reject_claim()` sets `rejected` + `decided_at`/`decided_by`, then recomputes:
  with no pending and no accepted claims left the item returns to `stored`
  (documented assumption 4), otherwise it stays `claim pending`/`returned`.
- Both are followed by `store.save(data)` in `run()`.

**Trace result: R3 satisfied.** The ≤1-accepted invariant is enforced
procedurally. It is *not* enforced declaratively — a hand-edited data file
containing two accepted claims on one item would load without complaint (see
defect D5).

### B5. R4 — dispose a stored item; disposed/returned accept no new claims

Path: `dispose_item()`, plus the guard at the top of `file_claim()`.

- `dispose_item()` requires `item["status"] == "stored"` exactly, else `AppError`.
  It sets `disposed`, `disposed_at`, `disposed_by`, and `store.save()` persists it.
- `file_claim()` raises `AppError` for `returned` and `disposed` items before any
  mutation, so no claim record is created and nothing is written.
- `recompute_item_status()` returns early for `disposed`, making disposal
  terminal — a later claim decision cannot resurrect the item.
- `accept_claim()` additionally refuses claims on a disposed item.

**Trace result: R4 satisfied**, with the caveat that an item holding a pending
claim is `claim pending`, not `stored`, so it cannot be disposed until that claim
is rejected (documented assumption 6; see residual risk E3).

### B6. Persistence across restart

- `Store.load()` reads the whole JSON document; `Store.save()` writes to
  `tempfile.mkstemp(dir=<same dir>)`, `flush` + `os.fsync`, then `os.replace()`
  onto the real path, then best-effort `fsync` of the directory. `os.replace` is
  atomic on POSIX and Windows, so a crash leaves either the old or the new file.
- There is **no in-memory cache and no daemon**: every CLI invocation is a fresh
  process that loads from disk and saves to disk. "Restart" is therefore
  structurally guaranteed to preserve data — there is no state to lose. This is
  the strongest part of the design and the reason I rate persistence low-risk
  even without a run.
- `DEFAULT_DATA_PATH` is `lostfound_data.json` next to `lostfound.py`, so the
  data file does not depend on the current working directory.

**Trace result: persistence satisfied by construction.** Not executed.

### B7. Offline / stdlib-only

Imports in `lostfound.py`: `argparse`, `json`, `os`, `sys`, `tempfile`,
`datetime` — all standard library. `demo_evidence.py` adds `subprocess`,
`tempfile`, `json`, `os`, `sys`. **No `socket`, `urllib`, `http`, `requests`,
`ssl`, or any third-party import appears in either file.** No subprocess call
targets anything but `sys.executable` running the local app. **Trace result:
offline and package-free, satisfied.** (Verified by reading the import blocks and
every `subprocess.run` call site; not executed.)

### B8. `demo_evidence.py` self-consistency

I counted the `check(...)` call sites: 1 seed + 3 R1 + 4 R2 + 5 R3 + 4 R4 +
1 on-disk + 3 restart + 1 CLI round trip = **22**, matching the README's claimed
`RESULT: 22/22 checks passed`. The script uses a `tempfile.mkdtemp()` data file,
so it cannot damage the user's real log. It exits 1 if any check fails.

**Limitation of that script (finding D6):** 18 of the 22 checks call library
functions (`lf.file_claim`, `lf.accept_claim`, …) in-process. Only 4 checks go
through the real CLI in a subprocess. So the script proves the *rule logic*, but
it does **not** prove the CLI wiring for `reject`, `dispose`, `conflicts`,
`member status --name` or the error/exit-code paths. Those are exactly the paths
a user touches.

---

## C. Defects and findings

Severity: **S1** blocks a stated requirement · **S2** wrong/unsafe behaviour in a
plausible user action · **S3** cosmetic or documented trade-off.

### D1 — S2 — **CONFIRMED BY EXECUTION** — Malformed-but-valid JSON data file crashes with a traceback instead of a clean error
`Store.load()` validates only that the file parses as JSON and that `items` and
`claims` are lists. It does not validate the *shape of the records*. Any missing
key then raises an uncaught `KeyError`/`TypeError`, because `main()` catches only
`AppError` and `BrokenPipeError`.

Reproduction (run on the requester's host, §A row 20):
```bash
printf '{"items":[{"category":"Keys"}],"claims":[]}' > bad.json
python3 lostfound.py --data bad.json organizer list
```
**Observed:** the header line prints, then
`KeyError: 'id'` with a full traceback from `format_item()` (line 439) via
`print_items()` (459) → `run()` (632) → `main()` (693), **exit code 1**.
**Expected** per the README's error-handling story: a clean `ERROR: …` on stderr
and exit 2. Same class of failure for a claim missing `member`
(`claims_for_member`), `status` (`recompute_item_status`), or `item_id` — those
variants were not run, only traced.
**Impact:** the user sees a stack trace instead of an instruction, and exit 1
collides with the documented "1 = refused" meaning, so a wrapper script cannot
tell "bad data file" from "reset refused".
**Suggested fix (for dev, not applied by me):** validate each item/claim record
in `Store.load()` (required keys, status in the allowed set) and raise `AppError`;
optionally catch `KeyError`/`TypeError`/`OSError` in `main()` as a last resort.
Note the invalid-JSON case is already handled correctly (clean `ERROR:`, exit 2),
so this is a gap in record-shape validation only.

### D2 — S2 — Filesystem errors also escape as tracebacks
`Store.save()` can raise `OSError` (read-only directory, disk full, permission
denied on the temp file) and `Store.load()` can raise `OSError`/`UnicodeDecodeError`
(non-UTF-8 file). None are caught. Reproduction: `chmod a-w` the directory holding
the data file, then run any write command. **Impact:** traceback instead of
`ERROR: cannot write …`.

### D3 — S3 — Conflict entry can advertise an impossible action
`open_conflicts()` lists any item with ≥2 pending claims regardless of item
status, and the printed action line is always
`"organizer must accept one claim or reject the others"`. If three members claim
one item and the organizer accepts one, the item becomes `returned` while two
claims stay pending; `organizer conflicts` then shows the item with the
"accept one claim" advice, but `accept_claim()` will refuse (an accepted claim
already exists). Reproduction: claim `LF-001` as A, B, C; `organizer accept` A's
claim; `organizer conflicts`. **Impact:** misleading instruction; the organizer
must reject, not accept.

### D4 — S3 — `conflict: true` is never cleared
The flag is set on the second claim and stays set forever, including after the
organizer resolves the conflict. `conflict_log` is documented as append-only, so
the log is fine, but `format_claim()` keeps printing `<-- CONFLICT` on a claim
that is no longer in conflict. **Impact:** cosmetic; an organizer reading
`organizer show` may think a resolved item is still contested.

### D5 — S3 — No validation of loaded invariants
A hand-edited file with two accepted claims on one item, duplicate item IDs, or
an unknown status string loads silently. `recompute_item_status()` would then
report `returned` and the ≤1-accepted invariant would be violated in the data
while `accept_claim()` still refuses new accepts. **Impact:** only reachable by
editing the JSON by hand; the CLI cannot produce this state.

### D6 — S2 (evidence quality) — The evidence script mostly bypasses the CLI
See B8. 18/22 checks are in-process library calls. The user asked for evidence
that the *application* works; the script evidences the *module*. `reject`,
`dispose`, `conflicts`, `member status --name` and all error/exit-code paths are
never exercised through `python3 lostfound.py`.

### D7 — S3 — A mistyped `--data` path silently creates a fresh seeded log
`Store.load()` seeds whenever the file is missing, for read commands too. A typo
(`--data lostfound_data.josn`) creates a new file full of mock items and prints
`note: created new data file …` to **stderr**. The note mitigates it, but a user
who misses stderr may believe their records were wiped. **Impact:** confusion,
not data loss (the original file is untouched).

### D8 — S3 — `reset --yes` has no backup
It overwrites the data file with seed data and keeps no copy. Documented, but
there is no `--backup` and no confirmation prompt beyond the flag.

### D9 — S3 — Unknown member is not an error
`member status --name "Nobody Here"` prints `claims filed by Nobody Here: 0` and
exits 0. Defensible (there is no member registry), but it gives no signal that
the name was never seen, so a typo looks like "no claims".

**No S1 defect found.** I could not find any path on which R1–R4 is violated by
normal CLI use.

---

## D. Verdict per rule

"PASS (observed)" = the behaviour was seen in the requester's host transcript
(§A) **and** matches my static trace (§B). "PASS (inspected)" = traced only.

| Rule | Verdict | Evidence |
| --- | --- | --- |
| **R1** claim on stored item + visible pending/accepted/rejected | **PASS (observed)** | §A rows 3–4, 17: `C-0004` pending on `LF-001`, item → `claim pending`, member reads it back as `pending` then `accepted`; demo checks 2–4 |
| **R2** second claim → organizer-visible conflict, no auto-decision | **PASS (observed)** | §A rows 5–7: `C-0005` flagged `<-- CONFLICT`, `organizer conflicts` lists both claims and both members, both remain `pending`; demo checks 5–8 |
| **R3** accept/reject, ≤1 accepted, accept ⇒ returned | **PASS (observed)** | §A rows 8–11: accept → `returned`; second accept refused exit 2; reject-after-accept refused exit 2; demo checks 9–13 incl. successful reject → `rejected` seen by the member |
| **R4** dispose stored; disposed/returned refuse claims | **PASS (observed)** | §A rows 12–15: dispose `LF-004`; claims on disposed `LF-004` and returned `LF-006` refused exit 2; disposing returned `LF-001` refused exit 2; demo checks 14–17 |
| Persistence across restart | **PASS (observed)** | §A rows 11, 16–17 are separate processes reading the same file; demo's three fresh-CLI restart checks + on-disk JSON check |
| Offline / stdlib only | **PASS (inspected)** | B7 import audit; no network call site exists. Not separately instrumented at runtime |
| Malformed data file handling | **FAIL (observed)** | D1 confirmed: valid JSON missing `item.id` → `KeyError: 'id'` traceback, exit 1 (§A row 20). Invalid JSON *is* handled cleanly, exit 2 (row 21) |
| Evidence comes from real runs | **PASS (observed, third-party)** | §A — executed on the requester's host, not by the verifier |

**Overall: the four business rules and restart persistence are verified by real
execution.** The one observed failure is malformed-data robustness (D1), which is
outside the four rules but inside the "malformed data file handling" probe I was
asked to run.

---

## E. Residual risks

- **E1 (reduced, not closed).** The code has now been run once, on Python 3.9.6,
  on the requester's host — so syntax, argparse wiring and the four rules are
  confirmed on that interpreter. What remains open: the README claims Python 3.8+
  and that floor is untested; the society's actual machine was never checked; and
  the run happened on a copy of the file at a different path, so I am relying on
  verbatim error-string matching (§A2) rather than a hash comparison to be sure
  the transcripts describe this exact build.
- **E2.** No concurrency control (documented). Two organizers writing at once can
  lose one update; `os.replace` prevents corruption but not lost updates.
- **E3.** R4 read literally means an item with an unresolved claim can never be
  disposed — the organizer must reject the claim first. If the society's intent
  was "dispose anything not yet returned", this is a functional gap. **This is a
  question for the requester, not a defect.**
- **E4.** Accepting one claim leaves competing claims `pending` forever unless
  explicitly rejected (documented assumption 3, and consistent with R2's "no
  automatic decision"). Members may see `pending` on an item that is already
  `returned`.
- **E5.** No authentication on `organizer` commands (documented assumption 1).
  Fine for a society laptop; not for shared hostile use.
- **E6.** Dates are stored as free text with no validation (assumption 8).

---

## F. Commands used to produce the executed evidence

This is the block the requester ran to produce `host-cli-verify.txt` and
`host-demo-evidence.txt` (§A). It is kept here so the evidence is reproducible.
Each block maps to a rule. Run from the workspace root.

```bash
# 0. environment
python3 --version
python3 -c "import lostfound, sys; print('import ok', lostfound.APP_VERSION)"

# 1. seed + R1
python3 lostfound.py --data /tmp/lf.json reset --yes
python3 lostfound.py --data /tmp/lf.json organizer list
python3 lostfound.py --data /tmp/lf.json member claim --item LF-001 --name "Alice Chan"
python3 lostfound.py --data /tmp/lf.json member status --name "Alice Chan"

# 2. R2 conflict
python3 lostfound.py --data /tmp/lf.json member claim --item LF-001 --name "Ben Ortiz"
python3 lostfound.py --data /tmp/lf.json organizer conflicts
python3 lostfound.py --data /tmp/lf.json organizer show --item LF-001

# 3. R3 accept / double-accept / reject-after-accept
python3 lostfound.py --data /tmp/lf.json organizer accept --claim C-0004
python3 lostfound.py --data /tmp/lf.json organizer accept --claim C-0005   # expect exit 2
python3 lostfound.py --data /tmp/lf.json organizer reject --claim C-0004   # expect exit 2
python3 lostfound.py --data /tmp/lf.json organizer show --item LF-001      # expect returned
echo "exit=$?"

# 4. R4 dispose + refusals
python3 lostfound.py --data /tmp/lf.json organizer dispose --item LF-004
python3 lostfound.py --data /tmp/lf.json member claim --item LF-004 --name "Chloe Tan"  # expect exit 2
python3 lostfound.py --data /tmp/lf.json member claim --item LF-006 --name "Chloe Tan"  # expect exit 2
python3 lostfound.py --data /tmp/lf.json organizer dispose --item LF-001                # expect exit 2

# 5. persistence across restart (separate processes, same file)
python3 lostfound.py --data /tmp/lf.json organizer show --item LF-001 --json
python3 lostfound.py --data /tmp/lf.json member status --name "Alice Chan" --json
md5sum /tmp/lf.json

# 6. edge cases
python3 lostfound.py --data /tmp/lf.json member claim --item LF-999 --name "X"   # unknown item, exit 2
python3 lostfound.py --data /tmp/lf.json member status --name "Nobody Here"      # D9
printf '{"items":[{"category":"Keys"}],"claims":[]}' > /tmp/bad.json
python3 lostfound.py --data /tmp/bad.json organizer list                         # D1
printf 'not json' > /tmp/bad2.json
python3 lostfound.py --data /tmp/bad2.json organizer list                        # expect clean ERROR, exit 2

# 7. the packaged evidence script
python3 demo_evidence.py; echo "exit=$?"
```

**Now observed** (§A): step 7 printed `RESULT: 22/22 checks passed` and exited 0;
steps 3–4 and 6 printed `ERROR: …` on stderr with exit 2; step 6's `bad.json` case
printed a `KeyError: 'id'` traceback and exited 1, confirming D1. The one
prediction that did not hold was my expectation that the invalid-JSON case
(`bad2.json`) might also be rough — it was handled cleanly with exit 2.

---

## G. Escalation and its resolution

**Raised:** this runtime has no shell, so I could not produce executed evidence
myself, and dev's handoff said the same. I asked the requester to either run §F
and paste the output, or accept static-trace evidence.

**Resolved:** the requester ran the §F flow and `demo_evidence.py` on the real
code (Python 3.9.6, clean environment, unique temp files) and supplied
`host-cli-verify.txt` and `host-demo-evidence.txt`. I read both in full and
cross-checked them against the source (§A2). `demo_evidence.py` exited 0 with
22/22 checks passed; the ordinary R1–R4 CLI flows and fresh-process persistence
worked; invalid statuses and unknown items exited 2; the malformed-but-valid
state reproduced D1 exactly as predicted.

**Still open / not covered by any run so far:**

1. **D1 fix** — needs a dev change plus a re-run of §A row 20.
2. **D2** (filesystem errors → traceback) — traced only, never triggered.
3. **D3** (conflict entry advertising an impossible accept) — needs 3 claims on
   one item; not exercised.
4. **D7** (mistyped `--data` path silently seeds a new file) — not exercised.
5. `member items`, `organizer list --status`, `reset` without `--yes`, and
   `--data` placed after the subcommand — not exercised.
6. **Python version floor** — 3.9.6 confirmed working; the README's 3.8 claim is
   untested, and the society's actual machine was never checked.
7. **E3** — whether R4 should allow disposing an item that still has a pending
   claim. This is a product question for the requester, not a defect.

**Release guidance:** the four rules and persistence may be described as
"verified by execution on Python 3.9.6". Malformed-data robustness must **not**
be described as working; D1 should be listed as a known limitation until fixed.
