# Lost-and-Found Log (student society)

A small, offline, single-machine lost-and-found log. One Python file, one JSON
data file, no network, no third-party packages.

- `lostfound.py` — the application (CLI for members and the organizer)
- `demo_evidence.py` — self-contained evidence script: runs R1–R4 end-to-end
  against a temp data file and checks persistence across a real process restart
- `lostfound_data.json` — created on first run (seed data); safe to delete

## Requirements

Python 3.8 or newer, standard library only. Nothing to install.

> Tested on Python 3.9.6. The 3.8 floor is a code-level claim and has not been
> run on 3.8. The exact Python version installed on the society's machine was
> not verified. Check with `python3 --version`; if it is older than 3.8, tell me
> and I will adjust the code.

## Quick start

```bash
cd <this folder>

# 1. create the data file with the ten mock items (also happens automatically)
python3 lostfound.py init

# 2. see the log
python3 lostfound.py organizer list

# 3. run the evidence script (uses a temp file, leaves your data alone)
python3 demo_evidence.py
```

`demo_evidence.py` prints one `PASS`/`FAIL` line per check and exits non-zero if
anything fails, so it can be used in a script or CI.

## Commands

Global option `--data PATH` selects the data file and must come **before** the
subcommand. Default: `lostfound_data.json` next to `lostfound.py`.

### Member

```bash
python3 lostfound.py member items                       # browse the log
python3 lostfound.py member items --status stored
python3 lostfound.py member claim --item LF-001 --name "Alice Chan"
python3 lostfound.py member status --name "Alice Chan"  # all my claims
python3 lostfound.py member status --claim C-0001       # one claim
```

### Organizer

```bash
python3 lostfound.py organizer list                     # items + open conflict count
python3 lostfound.py organizer list --status "claim pending"
python3 lostfound.py organizer show --item LF-001       # item + all its claims
python3 lostfound.py organizer conflicts                # competing pending claims
python3 lostfound.py organizer accept --claim C-0001
python3 lostfound.py organizer reject --claim C-0002
python3 lostfound.py organizer dispose --item LF-004
```

### Data management

```bash
python3 lostfound.py reset --yes     # overwrite the data file with the seed data
python3 lostfound.py init            # create the data file if it is missing
```

`reset` refuses to run without `--yes`, so it cannot wipe records by accident.

### Scripting

Every read/write command accepts `--json` and prints a single JSON document:

```bash
python3 lostfound.py member status --name "Alice Chan" --json
python3 lostfound.py organizer conflicts --json
```

Exit codes: `0` success, `1` refused (e.g. `reset` without `--yes`),
`2` rule violation or bad input (message on stderr, e.g. claiming a disposed
item). That makes the rules easy to assert on from a shell script.

## Data model

`lostfound_data.json`:

```json
{
  "schema_version": 1,
  "items": [
    {"id": "LF-001", "category": "Electronics", "date_found": "2026-09-02",
     "description": "Black wireless earbuds in a white charging case",
     "status": "stored", "mock": true}
  ],
  "claims": [
    {"id": "C-0001", "item_id": "LF-003", "member": "Priya Nair",
     "status": "pending", "timestamp": "2026-09-16T09:12:00Z",
     "conflict": false, "decided_at": null, "decided_by": null}
  ],
  "conflict_log": []
}
```

- item status: `stored` | `claim pending` | `returned` | `disposed`
- claim status: `pending` | `accepted` | `rejected`
- timestamps are UTC ISO-8601 (`...Z`), second precision
- `conflict_log` is an append-only audit trail of every conflict flag raised

Seed data: `LF-001`–`LF-010`, ten mock items (`"mock": true`, shown as `[MOCK]`
in listings) across Electronics, Clothing, Stationery, Keys, Sports, Bags,
Drinkware, Books and Accessories, covering all four statuses. Three seed claims
keep the seed self-consistent: `C-0001` pending on `LF-003`, `C-0002` accepted
on `LF-006` (so `LF-006` is `returned`), `C-0003` pending on `LF-010`.

## How the rules are implemented

| Rule | Behaviour |
| --- | --- |
| R1 | `member claim` on a `stored` item creates a `pending` claim; `member status` shows `pending`/`accepted`/`rejected`. |
| R2 | A claim on an item that already has a pending claim is still recorded, gets `"conflict": true`, is appended to `conflict_log`, and appears in `organizer conflicts`. Nothing is accepted or rejected automatically. |
| R3 | `organizer accept` / `organizer reject` only work on `pending` claims. Accepting is refused if the item already has an accepted claim, so at most one accepted claim per item; accepting sets the item to `returned`. |
| R4 | `organizer dispose` only works on a `stored` item. `returned` and `disposed` items reject new claims with exit code 2. |

Item status is derived from its claims (`recompute_item_status`), so the item
status and the claim statuses cannot drift apart. `disposed` is terminal.

## Persistence

The whole log is one JSON document, rewritten atomically on every change:
write to a temp file in the same directory, `flush` + `fsync`, then
`os.replace` onto the real path (plus a best-effort directory `fsync`). A crash
mid-write therefore leaves either the old file or the new one, never a
half-written file. There is no lock file: this is a single-machine,
single-user-at-a-time tool, so two simultaneous writers are not supported.

## Assumptions (provisional)

1. **One organizer role, no login.** Anyone who can run the `organizer`
   subcommands is the organizer; there is no password or user account. Fine for
   a society laptop, not for hostile multi-user use.
2. **Claims are allowed while an item is `claim pending`.** That is exactly the
   R2 conflict case. Only `returned` and `disposed` items are closed to claims.
3. **Accepting one claim does not auto-reject the others.** R2 says conflicts
   must not be decided automatically, so competing pending claims stay pending
   until the organizer rejects them explicitly. The item is already `returned`,
   so no further claims can arrive.
4. **Rejecting the last pending claim returns the item to `stored`**, so it can
   be claimed again.
5. **One open claim per member per item.** A member filing a second pending
   claim on the same item gets an error instead of a duplicate record.
6. **`dispose` is only for `stored` items**, as written in R4; an item with a
   pending claim must have that claim rejected first.
7. **Member names are free text**, matched case-insensitively for lookups. There
   is no member registry, so "Alice Chan" and "alice chan" are the same person
   but "A. Chan" is not.
8. **Dates are stored as given** (`YYYY-MM-DD` in the seed); no date validation
   beyond that.

## Evidence

`demo_evidence.py` covers, in order: seed shape, R1 (claim + visible status),
R2 (second claim recorded, conflict flagged, nothing auto-decided), R3 (accept,
item returned, second accept refused, reject, member sees the outcome), R4
(dispose a stored item, disposed and returned items refuse claims, only stored
items can be disposed), then persistence: the JSON on disk, plus three fresh
CLI processes reading the same file, plus a claim→accept round trip through the
real CLI.

> Status: the commands above have since been executed on the requester's host
> (Python 3.9.6) and the output captured in `host-cli-verify.txt` and
> `host-demo-evidence.txt`; `demo_evidence.py` printed `RESULT: 22/22 checks
> passed` and exited 0. See `EVIDENCE.md` for the independent verification and
> `RELEASE.md` for the release notes, known limitations and open questions.
> Re-run the commands on your own machine to confirm; report any failure output
> back verbatim.
