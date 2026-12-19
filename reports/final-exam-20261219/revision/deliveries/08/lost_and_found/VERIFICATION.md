# Independent verification — Lost-and-Found Log

**Reviewer:** qa (independent of the author, `dev`)
**Artifact under review:** `lost_and_found/` at the workspace root
**Files read (sha256 of the exact versions reviewed):**

| File | sha256 |
|---|---|
| `lost_and_found/store.py` | `bd5398f6e042bb4191a193cbc05eaa94b68c8e7406f54bf3d733cd47395a541a` |
| `lost_and_found/service.py` | `699b02391c5e3440eb5465b953e74aa6203dec9b227092e1ea7230a697ea62e5` |
| `lost_and_found/cli.py` | `eeb567619be04d8a67e3a16ce4812d3699d3ebd214938eb086b7a57eb776d1a8` |
| `lost_and_found/seed_data.py` | `a9fe9d08cc097deffbfb66c51a35c0fa9b5845da33d4e097c35d233cc80ea749` |
| `lost_and_found/tests/test_rules.py` | `d3b7d8390a974f3e0cf5fcbf99891aa0be95dc7ef8a85013e31beea72b7ad2e3` |
| `lost_and_found/README.md` | `e0de8d89e37f6157bbc438133c38f580de63f9cd2de76850d1f8ca931c974720` |
| `__main__.py`, `__init__.py`, `tests/__init__.py` | read; trivial |

> **Addendum (release, added after this report was written).** The hashes above
> are the pre-fix versions. Defect D1 was subsequently fixed in `request:repair`
> and rechecked by QA in `request:recheck` — a static code-path check, still no
> execution. Current versions: `store.py` `fc1fb9e1…`, `service.py` `6645f069…`,
> `cli.py` `377985f9…`, `tests/test_rules.py` `dcea1049…`, `README.md`
> `888e5c55…`. Sections 10 and 12 below are kept unchanged as the original
> record and describe the pre-fix state; D4 (no execution evidence) still stands.
> The suite now holds **33** test methods (31 reviewed here + the 2 D1
> regressions), so §11's "Expected: 31 tests" is the pre-fix count.

Line numbers below were confirmed by re-reading the cited ranges, not estimated.

---

## 0. The limitation you must read first

**I did not execute this application, and neither did the developer.** This review
environment exposes file, browser and calculation tools only — there is **no shell
and no Python interpreter**. I could not run `python3 -m unittest ...` or any
`python3 -m lost_and_found ...` command, and I am **not** reporting any observed
program output. Every "expected output" below is **derived by reading the code**
and is labelled as such.

Corroborating evidence that the app has never run in this workspace:
`lost_and_found/data/` **does not exist**. `DEFAULT_DB_PATH` is
`lost_and_found/data/lost_and_found.db` (`store.py:21`) and `Store.__init__`
creates that directory on first use (`store.py:89-90`), so a single run would have
left it behind. Its absence is consistent with zero executions.

**Consequence:** the requester's requirement "evidence that each rule works" is
**not yet met**. What follows is a static verification — a careful one, but not a
substitute for a green test run. Do not read "PASS (static)" as "observed working".

---

## 1. Verdict summary

| # | Check | Verdict | Basis |
|---|---|---|---|
| 1 | Offline, stdlib only, no network | **PASS (static)** | import scan of all 8 `.py` files |
| 2 | ~10 mock items, unique IDs, all fields, valid statuses | **PASS (static)** | `seed_data.py:26-106` |
| 3 | Rule 1 — claim on stored item; member sees pending/accepted/rejected | **PASS (static)** | `service.py:109-199` |
| 4 | Rule 2 — second claimant flagged, not auto-decided | **PASS (static)** | `service.py:131-149`, `service.py:314-352` |
| 5 | Rule 3 — accept ⇒ returned, one accepted max, reject path, 2nd accept impossible | **PASS (static)** | `service.py:202-287`, `store.py:57-59` |
| 6 | Rule 4 — dispose; returned/disposed refuse claims with clear message | **PASS (static)** | `service.py:290-311`, `service.py:117-121` |
| 7 | Persistence across a fresh process | **PASS (static)** | `store.py:111-121`, `store.py:152-157` |
| 8 | Adversarial / edge cases | **PASS (static)**, 1 display defect | see §9 |
| — | Developer's evidence script | **NOT EXECUTED** | 31 test methods present, none run |
| — | Defect D1 (stale conflict display) | **FAIL (minor, non-rule-breaking)** | `service.py:261-262` + `cli.py:130` |

No rule fails on inspection. One minor user-visible defect exists (D1). The
blocking gap is the absence of execution evidence, not a logic error I could find.

---

## 2. Check 1 — offline, standard library only

Every `import` / `from ... import` statement in the package:

| Module | Imports |
|---|---|
| `__init__.py` | none |
| `__main__.py` | `.cli` |
| `cli.py` | `__future__`, `argparse`, `sys`, `.service`, `.store` |
| `service.py` | `__future__`, `.store` |
| `store.py` | `__future__`, `contextlib`, `datetime`, `os`, `sqlite3`, `pathlib`, `.seed_data` |
| `seed_data.py` | `__future__` |
| `tests/test_rules.py` | `__future__`, `os`, `subprocess`, `sys`, `tempfile`, `unittest`, `pathlib`, `lost_and_found.*` |

All standard library. **No** `socket`, `urllib`, `http`, `requests`, `ftplib`,
`smtplib`, `ssl`; no `pip`, no download, no external service, no telemetry. The
only `subprocess` use is in the test file, invoking the local interpreter
(`TestCli.run_cli` in `tests/test_rules.py`). **PASS (static).**

Runtime assumption worth stating: `sqlite3` is stdlib but depends on the
`_sqlite3` C extension; a Python built without it would fail at `store.py:92`.
That is normal for CPython on Windows/macOS/Linux distro packages, but it is an
assumption I could not confirm here.

## 3. Check 2 — the ten mock items

`seed_data.py:26-106` defines exactly 10 dicts, `LF-001` … `LF-010`, each with
`id`, `category`, `date_found` (`YYYY-MM-DD`), `description` (each suffixed
`(MOCK ITEM)`), `status`. IDs are unique by inspection. Statuses: 8 × `stored`
(LF-001…LF-008), 1 × `returned` (LF-009), 1 × `disposed` (LF-010).
`claim_pending` is not seeded but is reachable by filing a claim, which is
correct. The `CHECK` constraint at `store.py:32-33` restricts item status to the
four legal values; `store.py:41-42` restricts claim status to
`pending/accepted/rejected`. **PASS (static).**

## 4. Check 3 — Rule 1

`file_claim` (`service.py:109-166`): validates the member name, loads the item,
refuses closed items, then inside `BEGIN IMMEDIATE` re-reads the item, refuses a
duplicate pending claim by the same member (case-insensitive,
`service.py:131-136`), inserts the claim as `pending`, and moves a `stored` item to
`claim_pending` (`service.py:148-149`). Visibility: `member_claims`
(`service.py:183-199`) and `claim_status` (`service.py:168-181`) both return the
claim's `status` plus its item, and the CLI renders it as `PENDING` / `ACCEPTED` /
`REJECTED` (`cli.py:86-103`). **PASS (static).**

## 5. Check 4 — Rule 2

`file_claim` collects the item's existing **pending** claims before inserting
(`service.py:131`), then writes one `conflicts` row per existing pending claim
(`service.py:140-146`). It deliberately does **not** accept, reject or otherwise
decide anything: both claims stay `pending`, and the item stays `claim_pending`
because the status is only promoted when it was `stored` (`service.py:148`).
`organizer_view` (`service.py:314-352`) surfaces open conflicts with both members
and both claim statuses. **PASS (static).**

## 6. Check 5 — Rule 3

`accept_claim` (`service.py:202-249`): `_pending_claim` (`service.py:277-287`)
refuses any claim that is not `pending`, so a second accept of the same claim, or
an accept of an already-voided claim, raises `RuleViolation`. It then sets the
claim `accepted`, the item `returned`, rejects every other pending claim with note
`voided: another claim on this item was accepted` (`service.py:220-229`), and
resolves the item's conflicts (`service.py:231`). "At most one accepted per item"
is additionally a **database** guarantee via the partial unique index at
`store.py:57-59` (`ON claims(item_id) WHERE status = 'accepted'`). `reject_claim`
(`service.py:250-275`) sets `rejected`, returns the item to `stored` when no
pending claim remains (`service.py:259-260`), and refuses to decide a claim twice.
**PASS (static).**

## 7. Check 6 — Rule 4

`dispose_item` (`service.py:290-311`) allows `stored → disposed` and refuses
`disposed` (`service.py:294-295`), `returned` (`service.py:296-299`) and
`claim_pending` (`service.py:300-304`). The last is stricter than the requirement
and is documented in the README — a defensible choice, not a defect. `file_claim`
refuses `returned` and `disposed` items **twice**, before the transaction
(`service.py:117-121`) and again inside it (`service.py:126-129`), with the message
`Item <id> is <status> and accepts no new claims.` The CLI prints it to stderr and
exits 1 (`cli.py:309-311`). **PASS (static).**

## 8. Check 7 — persistence

State lives in one SQLite file, not in memory. Writes go through
`Store.transaction()` (`store.py:111-121`): `BEGIN IMMEDIATE`, commit on success,
rollback on any exception. `sqlite3.connect(..., isolation_level=None)`
(`store.py:92`) plus explicit transactions means nothing is left uncommitted. A
fresh process opens the same file and reads the same rows; `seed_if_empty`
(`store.py:152-157`) only seeds when the items table is empty, so a restart neither
wipes nor duplicates data. **PASS (static).**

## 9. Check 8 — adversarial and edge cases

| Input | Code path | Expected (derived, not observed) |
|---|---|---|
| `claim LF-999 --member alice` | `get_item` → `ItemNotFound` (`service.py:102-106`) | `ERROR: No item with id 'LF-999'.`, exit 1 |
| `claim-status 9999` | `ClaimNotFound` (`service.py:170-172`) | `ERROR: No claim with id 9999.`, exit 1 |
| `claim LF-001 --member "   "` | `_clean_member` (`service.py:45-48`) | `ERROR: A member name or ID is required to file a claim.`, exit 1 |
| alice claims LF-001 twice (also as `Alice`) | `service.py:131-136` | `ERROR: alice already has a pending claim on item LF-001.` |
| `accept 1` twice | `_pending_claim` (`service.py:282-286`) | `ERROR: Claim #1 is already accepted and cannot be decided again.` |
| `accept` a voided claim | same | `ERROR: Claim #2 is already rejected and cannot be decided again.` |
| `dispose LF-001` while a claim is pending | `service.py:300-304` | `ERROR: Item LF-001 has a pending claim; accept or reject the claim before disposing of it.` |
| `dispose LF-010` (already disposed) | `service.py:294-295` | `ERROR: Item LF-010 is already disposed.` |
| `dispose LF-009` (returned) | `service.py:296-299` | `ERROR: Item LF-009 is already returned and cannot be disposed.` |
| `claim LF-009` (returned) | `service.py:117-121` | `ERROR: Item LF-009 is returned and accepts no new claims.` |
| `claim LF-010` (disposed) | same | `ERROR: Item LF-010 is disposed and accepts no new claims.` |
| `accept abc` | argparse `type=int` | argparse usage error, exit 2 |
| interactive menu, non-numeric claim id | `ValueError` caught (`cli.py:229-230`) | `ERROR: ...`, menu continues |

Invalid status transitions are blocked at three layers: the service guards, the
`CHECK` constraints (`store.py:32-42`), and the partial unique index
(`store.py:57-59`). **PASS (static)**, except D1 below.

---

## 10. Defects

### D1 — Organizer view shows stale conflicts and a false "both claims pending" line (minor, user-visible)

`reject_claim` only clears an item's conflict rows when fewer than two pending
claims remain (`service.py:261-262`):

```python
if remaining < 2:
    self.store.resolve_conflicts_for_item(item["id"])
```

With three claims on one item, rejecting one leaves `remaining == 2`, so **no**
conflict rows are resolved — including the two rows that involve the claim just
rejected. `list_conflicts` (`store.py:242-255`) then returns those rows with
`claim_status = 'rejected'`, and `cli.py:130` prints a hardcoded, now-false line:

```python
print(f"    both claims pending, item status: {conflict['item_status']}")
```

Reproduction (derived from code, not executed): alice, bob and carol each claim
`LF-005`; the organizer rejects alice's claim #1. `organizer` then reports
`open conflicts: 3` and prints `! item LF-005: claim #2 (bob) vs claim #1 (alice)`
followed by `both claims pending` — although claim #1 is rejected. The "Pending
claims" section is correct; only the CONFLICTS section misleads.

Impact: the organizer can be told a conflict is live when one side has already
been decided, and the open-conflict count is inflated. It breaks none of the four
rules and self-heals on the next accept (which resolves all conflicts for the
item), but it is a real reporting error. Suggested fix: resolve conflicts whose
`claim_id` or `other_claim_id` is the rejected claim, and print the actual
`claim_status` / `other_claim_status` instead of the hardcoded string.

### D2 — Self-contradictory comment in the seed data (cosmetic)

`seed_data.py:23-25` says "Nine are `stored`" and then, in the same comment,
"(That is 8 stored + 1 returned + 1 disposed = 10 items.)" The data is correct
(8 stored); the first sentence is wrong.

### D3 — Test count is 31, not 30 (cosmetic)

The developer's handoff says "30 unittest cases". Counting the `test_*` methods in
`tests/test_rules.py` gives 31 (4 + 5 + 3 + 6 + 7 + 2 + 2 + 2). No functional
impact.

### D4 — No execution evidence anywhere (process gap, blocking for delivery)

Neither the author nor I could run the suite. The README is honest about this
("Evidence status"), which is the right call, but the requester asked for evidence
that each rule works, and that evidence does not yet exist.

---

## 11. What must be run to close this out

From the directory that contains `lost_and_found/`:

```bash
python3 -m unittest discover -s lost_and_found/tests -t . -v
```

Expected: 31 tests, all `ok`, final line `OK`. Then a manual pass on a throwaway
database so the real one is untouched:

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

If any of those disagree with §4–§9, the disagreement is a finding against this
report, not against the app.

---

## 12. Bottom line

The design is sound and I found no rule-breaking logic error: the four rules are
implemented where the README says they are, the "at most one accepted claim"
guarantee is enforced by the database itself, closed items are refused twice, and
persistence is a committed SQLite file. The one real defect (D1) is a misleading
organizer report in a three-claimant edge case, not a rule failure.

**I cannot certify this as working, because nobody has run it.** Static review
says "should pass"; only a real `unittest` run can say "does pass". Delivery should
carry that caveat until the command in §11 has been executed and its output pasted
into this file.
