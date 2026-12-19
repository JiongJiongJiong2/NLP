# Delivery note — Lost-and-Found Log

**Package:** `lost_and_found/` (Python 3.8+, standard library only, offline)
**Prepared by:** release (release manager), from the developer's build (`request-build`)
and the independent QA report `lost_and_found/VERIFICATION.md` (`request-verify`).
**Status:** code complete and statically reviewed; **execution evidence still outstanding** — see §6.

---

## 1. What was built

A small local lost-and-found log for a student society, run from the command line.
It replaces the chat-message workflow with a single log of items, claims and
organizer decisions:

* **10 clearly labelled mock items** (`LF-001` … `LF-010`), each with a unique ID,
  a category, a date found, a short description and a status from
  `stored` / `claim_pending` / `returned` / `disposed`. Every description ends in
  `(MOCK ITEM)` so demo data can never be mistaken for real records.
* **Members** file claims on stored items and can look up whether a claim is
  `pending`, `accepted` or `rejected`.
* **Conflicts are flagged, not decided.** When a second member claims an item that
  already has a pending claim, the system records a conflict and leaves every claim
  pending for the organizer.
* **Organizer** actions: accept a claim (item becomes `returned`, other claims on
  that item are voided), reject a claim, and dispose of a stored item.
* **Persistence** in one SQLite file, so records survive restarts.
* **No network, no packages.** Standard library only.

## 2. File layout

```
lost_and_found/
├── __init__.py            package marker
├── __main__.py            entry point for `python3 -m lost_and_found`
├── cli.py                 argparse subcommands + interactive menu
├── service.py             the four business rules
├── store.py               SQLite schema, transactions, seed/reset, queries
├── seed_data.py           the 10 deterministic mock items
├── tests/
│   ├── __init__.py
│   └── test_rules.py      33 unittest methods (evidence suite)
├── data/                  NOT in the package; created on first run
│   └── lost_and_found.db  the live database (default location)
├── README.md              run/reset/evidence commands, rule→code map
├── VERIFICATION.md        independent QA report (static review)
└── DELIVERY.md            this note
```

`data/` does not exist in the delivered tree — it is created automatically the
first time the app runs. That is expected, and it is also the reason we can say
with confidence that the app has not yet been run in this workspace (§6).

## 3. How to run

Run everything **from the directory that contains the `lost_and_found/` folder**
(the workspace root). No installation step, no virtualenv, no `pip`.

```bash
# Interactive menu (easiest way to look around)
python3 -m lost_and_found

# One-shot commands
python3 -m lost_and_found list
python3 -m lost_and_found list --status stored
python3 -m lost_and_found show LF-001
```

Member flow (Rule 1):

```bash
python3 -m lost_and_found claim LF-001 --member alice
python3 -m lost_and_found my-claims --member alice
python3 -m lost_and_found claim-status 1
```

Organizer flow (Rules 2–4):

```bash
python3 -m lost_and_found organizer                       # pending claims + flagged conflicts
python3 -m lost_and_found accept 1
python3 -m lost_and_found reject 2 --reason "no proof of ownership"
python3 -m lost_and_found dispose LF-003
```

Use a throwaway database for demos so the real one is untouched:

```bash
python3 -m lost_and_found --db /tmp/lf-demo.db list
# or
LOST_AND_FOUND_DB=/tmp/lf-demo.db python3 -m lost_and_found list
```

Note the option order: `--db` is a **top-level** option, so it goes *before* the
subcommand (`--db X list`, not `list --db X`).

## 4. How to reset the mock data

```bash
# Wipe all items, claims and conflicts, then reload the 10 mock items
python3 -m lost_and_found reset --yes

# Load the mock items only if the database is empty (safe to re-run)
python3 -m lost_and_found seed
```

`reset` is deterministic: it always produces the same ten items with the same IDs,
dates, descriptions and statuses (8 `stored`, 1 `returned`, 1 `disposed`), so a
demo can be repeated exactly. It also clears all claims and conflicts. Without
`--yes` it asks for confirmation first.

## 5. The four rules and where each is demonstrated

| Rule | Behaviour | Implementation | Evidence suite (assertions) | Manual demo |
|---|---|---|---|---|
| **1** — claim + visible status | Claim on a `stored` item becomes `pending`; the item becomes `claim_pending`; the member can see `pending` / `accepted` / `rejected`. | `service.py` `file_claim`, `member_claims`, `claim_status`; rendered by `cli.py` `cmd_my_claims` / `cmd_claim_status` | `TestRule1ClaimOnStoredItem` (5 tests) | `claim LF-001 --member alice` → `my-claims --member alice` |
| **2** — conflict flagged, not decided | A second member's claim on an item with a pending claim writes a `conflicts` row. Nothing is accepted or rejected; both claims stay `pending`, the item stays `claim_pending`, and the conflict appears in the organizer view. | `service.py` `file_claim` (conflict loop) + `organizer_view`; `store.py` `add_conflict`, `list_conflicts` | `TestRule2ConflictFlagged` (3 tests) | `claim LF-004 --member alice`; `claim LF-004 --member bob` → `CONFLICT FLAGGED`; `organizer` → `open conflicts: 1` |
| **3** — organizer decides; at most one accepted | Accept ⇒ claim `accepted`, item `returned`, every other pending claim on that item `rejected` with a "voided" note. Reject ⇒ claim `rejected`, item back to `stored` if no pending claim remains. A second accept is refused. "At most one accepted per item" is also a **database** guarantee via a partial unique index. | `service.py` `accept_claim`, `reject_claim`, `_pending_claim`; `store.py` `SCHEMA` (`idx_one_accepted_claim_per_item`) | `TestRule3OrganizerDecisions` (6 tests) | `accept 1` → item returned, other claim voided; `accept 2` → refused |
| **4** — dispose; closed items refuse claims | Organizer can mark a `stored` item `disposed`. `returned` and `disposed` items refuse new claims with `Item <id> is <status> and accepts no new claims.` | `service.py` `dispose_item`, `file_claim` (closed-item guard, checked twice) | `TestRule4DisposeAndClosedItems` (7 tests) | `dispose LF-003`; `claim LF-003 --member dave` → error, exit 1; `claim LF-010 --member alice` → error, exit 1 |

Two behaviours go slightly beyond the literal request and are deliberate:

* An item with a **pending claim cannot be disposed** — the organizer must accept or
  reject first, so a claim is never silently lost.
* One member cannot hold **two pending claims on the same item** (case-insensitive
  match, so `Alice` and `alice` are the same person).

## 6. Evidence summary — read this before trusting anything below

**Nothing in this package has been executed.** Not by the developer, not by QA, and
not by me. This environment provides file, browser and calculation tools only — there
is no shell and no Python interpreter. So there is **no observed test output** to
quote, and I will not invent any.

What I can state, and how I know it:

| Claim | Basis | Confidence |
|---|---|---|
| The evidence suite contains 31 test methods covering all four rules, persistence and the CLI | I read `tests/test_rules.py` and counted the `test_*` methods (4 + 5 + 3 + 6 + 7 + 2 + 2 + 2 = 31) | Inspected |
| Each rule is implemented where the table in §5 says | I read `service.py`, `store.py`, `cli.py` in full | Inspected |
| The app has never run in this workspace | `lost_and_found/data/` is absent, and `store.py` creates that directory on first use. Independently noted by QA (`VERIFICATION.md` §0) and confirmed by me with a directory listing | Inspected |
| The four rules are logically correct | QA's static review: all eight checks **PASS (static)**, no rule-breaking logic error found (`VERIFICATION.md` §1, §12) | Static review, not a run |
| The suite would pass | **Unknown.** Static review says "should pass"; only a real run can say "does pass" | Not established |

QA's per-check verdicts, all explicitly labelled *static* in `VERIFICATION.md`:

| Check | QA verdict | Basis |
|---|---|---|
| 1. Offline, stdlib only, no network | PASS (static) | import scan of all 8 `.py` files |
| 2. Ten mock items, unique IDs, all fields, valid statuses | PASS (static) | `seed_data.py` |
| 3. Rule 1 | PASS (static) | `service.py` `file_claim` / `member_claims` / `claim_status` |
| 4. Rule 2 | PASS (static) | `service.py` conflict loop + `organizer_view` |
| 5. Rule 3 | PASS (static) | `service.py` `accept_claim` / `reject_claim`; `store.py` partial unique index |
| 6. Rule 4 | PASS (static) | `service.py` `dispose_item` + closed-item guard |
| 7. Persistence | PASS (static) | `store.py` explicit transactions, `seed_if_empty` |
| 8. Edge cases | PASS (static), one display defect (D1) | `VERIFICATION.md` §9–§10 |
| Developer's evidence script | **NOT EXECUTED** | 31 test methods present, none run |

### To turn this into real evidence

From the directory that contains `lost_and_found/`:

```bash
python3 -m unittest discover -s lost_and_found/tests -t . -v
```

Expected (derived from reading the tests, **not observed**): 31 tests, each `ok`,
final line `OK`. The suite uses a temporary database per test, so it never touches
`lost_and_found/data/`.

Then a manual pass on a throwaway database, which is the demo script for the
requester:

```bash
python3 -m lost_and_found --db /tmp/lf.db reset --yes
python3 -m lost_and_found --db /tmp/lf.db claim LF-004 --member alice
python3 -m lost_and_found --db /tmp/lf.db claim LF-004 --member bob      # expect CONFLICT FLAGGED
python3 -m lost_and_found --db /tmp/lf.db organizer                      # expect open conflicts: 1
python3 -m lost_and_found --db /tmp/lf.db accept 1                       # expect item returned, #2 voided
python3 -m lost_and_found --db /tmp/lf.db claim LF-004 --member carol    # expect refusal, exit 1
python3 -m lost_and_found --db /tmp/lf.db dispose LF-003
python3 -m lost_and_found --db /tmp/lf.db claim LF-003 --member dave     # expect refusal, exit 1
python3 -m lost_and_found --db /tmp/lf.db list                           # fresh process: state persisted
```

Paste the output of those two blocks into this file (or into `VERIFICATION.md` §11)
and the "evidence that each rule works" requirement is met. Until then it is not.

## 7. Persistence mechanism

* One SQLite database file: `lost_and_found/data/lost_and_found.db` by default,
  overridable with `--db PATH` or the `LOST_AND_FOUND_DB` environment variable.
* Three tables — `items`, `claims`, `conflicts` — with `CHECK` constraints limiting
  item status to the four legal values and claim status to
  `pending` / `accepted` / `rejected`.
* Writes run inside explicit `BEGIN IMMEDIATE` … `commit` blocks with rollback on
  error (`store.py` `Store.transaction`), and the connection is opened with
  `isolation_level=None` so nothing is left half-committed.
* A partial unique index, `ON claims(item_id) WHERE status = 'accepted'`, makes
  "at most one accepted claim per item" a database-level guarantee rather than only
  an application check.
* On startup the app seeds the ten mock items **only if the items table is empty**,
  so restarting neither wipes nor duplicates data. Records therefore survive
  restarts; the evidence suite asserts this by closing the store and reopening the
  same file (`TestPersistence`).

## 8. Offline / standard-library-only guarantee

* Imports across the whole package: `__future__`, `argparse`, `sys`, `contextlib`,
  `datetime`, `os`, `sqlite3`, `pathlib`, plus `unittest`, `subprocess`, `tempfile`
  in the test file. All standard library.
* No `socket`, `urllib`, `http`, `requests`, `ftplib`, `smtplib`, `ssl`; no `pip`,
  no downloads, no external services, no telemetry.
* The only `subprocess` use is the test suite invoking the local Python interpreter
  to exercise the real CLI entry point.
* The suite enforces this itself: `TestStdlibOnly` scans the package source for
  non-stdlib imports and for banned network modules.
* Runtime assumption: `sqlite3` is stdlib but needs the `_sqlite3` C extension.
  Standard CPython builds on Windows, macOS and Linux distributions include it; a
  Python built without it would fail at startup. Not verifiable in this environment.

## 9. Known limitations and open questions

**Limitations (by design, matching "a simple local application is sufficient"):**

1. **No authentication.** A member types a name or ID; anyone can type anyone's name.
   The organizer role is not protected either — anyone with the CLI can run
   `accept`, `reject` and `dispose`. This is a single-user local tool, not a
   multi-user service.
2. **Single-user, single machine.** No concurrency control beyond SQLite's own
   locking; two people cannot use it at the same time from different machines.
3. **CLI only.** No web or graphical interface.
4. **No audit trail of who decided what.** Claims record a member name and
   timestamps, but organizer actions are not attributed to a person.
5. **No search or fuzzy matching.** Items are looked up by exact ID; the original
   complaint about inconsistent descriptions is addressed only by having one
   canonical record per item, not by matching free text.
6. **Disposing requires resolving pending claims first** (stricter than the request,
   deliberately, so a claim is never silently lost).
7. **One pending claim per member per item** (case-insensitive), to prevent
   accidental duplicates.

**Defect D1 — fixed after review** (was: stale conflict display in a
three-claimant edge case):

* **D1 (fixed).** `reject_claim` used to clear an item's conflict rows only when
  fewer than two pending claims remained, so with three claims on one item the
  rows naming the rejected claim stayed open; the organizer view then overstated
  `open conflicts` and printed a hardcoded `both claims pending` line. The fix
  (applied in `request:repair`, rechecked by QA in `request:recheck`):
  `store.resolve_conflicts_for_claim(claim_id)` closes every open row naming the
  rejected claim; `organizer_view` skips any row whose two claims are not both
  pending (a safety net for databases written by the pre-fix build); `cli.py`
  prints the real `claim_status` / `other_claim_status`. Regression tests:
  `test_reject_one_of_three_clears_only_its_own_conflicts` and
  `test_cli_organizer_reports_real_claim_statuses`. **Status: fixed and
  statically rechecked; the new tests have not been executed** (no Python
  interpreter in this environment). The original report is `VERIFICATION.md` §10.

**Cosmetic issues, not fixed:**

* `seed_data.py` has a self-contradictory comment ("Nine are `stored`" followed by
  the correct "8 stored + 1 returned + 1 disposed"). The data is correct.
* The developer's handoff said "30 unittest cases"; the file held 31 before the
  D1 regressions and holds 33 now (counted by class in this pass).

**Open questions for the requester:**

1. **Who is allowed to be the organizer?** Right now anyone is. Should organizer
   commands require a shared password or a separate organizer name?
2. **Should a member be able to withdraw their own claim?** Not implemented; only
   the organizer can reject.
3. **What should happen to a disposed item's history?** Disposal is a status change;
   the item row stays in the log forever. Is that the retention you want, or should
   disposed items be archived out of the default list?
4. **Do you need a per-item "found by" / "stored at" field?** The current schema has
   category, date found and description only.
5. **Is a plain-text export (CSV) needed** for posting a weekly summary in the
   society chat? Not implemented.
6. **Acceptance:** is a green `unittest` run plus the manual demo in §6 sufficient
   evidence, or do you want a signed-off walkthrough on your own machine?

## 10. What changed in this packaging step

* Added this file (`DELIVERY.md`).
* Corrected `README.md`: removed a quotation attributed to the requester that does
  not appear in the original request, added `VERIFICATION.md` / `DELIVERY.md` to the
  file layout, and added a pointer to the known defect D1.
* **No application code was modified.** `service.py`, `store.py`, `cli.py`,
  `seed_data.py`, `__main__.py`, `__init__.py` and `tests/` are exactly as the
  developer delivered them.

## 11. Post-review repair (after this note was first written)

* `request:repair` changed `store.py`, `service.py`, `cli.py` and
  `tests/test_rules.py` to fix D1 (see §9), plus the D1 bullet in `README.md`.
* `request:recheck` (QA) re-read the changed files and passed the fix as a
  code-path check. **Still no execution:** `lost_and_found/data/` does not exist
  and no test output has been produced anywhere in this workspace.
* Current file hashes are listed in the addendum at the top of
  `VERIFICATION.md`; the hashes in its header table are the pre-fix versions.
