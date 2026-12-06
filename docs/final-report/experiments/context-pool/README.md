# Controlled school-model context-pool experiment

File names refer to this directory. Paths that include other directories start at the root of the submission ZIP.

The five-pair results and evidence archive (`results.md`) document the completed school-model campaign. The independent auditor (`audit.py`) can reproduce the acceptance, transfer counts and elapsed-time summaries offline from the archive.

The optional context pool indexes observations such as requester replies for later roles in the same run. Both arms retain the collaboration engine’s usual shared memory, files and blackboard. The experiment measures the additional value of the index on a short, controlled handoff. These synthetic cases are independent of the course midterm and final test sets.

## Design and scoring

Each pair starts two clean workspaces. The case, role prompts, ticket code and cutoff are identical within each pair. Different pairs have new code and cutoff values and different campus service descriptions. All five descriptions use the same underlying two-field ticket protocol. The dispatcher plans, the intake role may obtain the two values from a scripted requester, and the reviewer must check the file and answer. Each arm uses the same frozen software, school model and execution limits. The first pair runs off then on, the next on then off, alternating through the series. Preserve that order when resuming a campaign.

The independent check requires a successful execution, a requester reply to intake, the exact two values in `ticket.json`, both values in the reviewer’s final answer, and a reviewer delivery receipt for the root task with the SHA-256 of the file being scored. A framework-declared success can therefore fail this stricter check. Every completed arm is recorded, including model, transport, tool and acceptance failures. Elapsed time measures the complete collaboration call, including the scripted requester. The summary retains matched per-pair outcomes, calls, elapsed times and reviewer lookup IDs. Differing prompts and scenario data between pairs are recorded in their individual traces.

## Reproduction

Use Node 24 with the repository's pinned `tsx` installed. The driver verifies all 116 source hashes against the frozen school candidate manifest and checks the installed Pi, Playwright and tsx versions against that candidate's lockfile. The default candidate directory is `~/.codex/worktrees/cxq-capability-fusion/NLP/runs/cxq-claim-first-acceptance-20261124/workspace`. Pass `--workspace PATH` for a byte-identical copy containing the matching installed dependencies. Run commands from the repository root.

```powershell
node --import tsx docs/final-report/experiments/context-pool/run.mjs
node --import tsx docs/final-report/experiments/context-pool/run.mjs --self-test
```

These commands make zero real model calls. The self-test runs one bounded mock model call through the pinned runtime, injects a fake transport to verify endpoint and HTTP-attempt limits, and exercises the independent acceptance and redaction checks.

For a live run the driver uses the dedicated ignored school environment file `.cache/midtest-20261122.env` and validates the exact school API root and model. Personal credentials and ambient endpoint overrides are excluded. All model requests originate from the pinned Pi runtime. The transport wrapper admits only POST requests to the school chat endpoint and counts every outgoing attempt before dispatch, including failed HTTP requests and SDK retries. Both arms have independent caps of 40 logical model calls, 40 HTTP attempts, 16 calls per role execution, 180 seconds per execution and seven minutes per arm. A startup with no response, a transport interruption before the first successful response, a credential/credit/rate-limit response or a hard-stop signal pauses the campaign.

```powershell
node --import tsx docs/final-report/experiments/context-pool/run.mjs --live --all --series hkgai-20261207 --pairs 5 --arm-cap 40 --budget 400
node --import tsx docs/final-report/experiments/context-pool/run.mjs --summarize --series hkgai-20261207
```

A five-pair campaign reserves at most 400 logical calls and 400 HTTP attempts across all ten arms. `--budget` is a cumulative ceiling, not a per-invocation allowance. The admission check conservatively reserves the entire per-arm cap for every started arm, even when it stops early. For one arm, replace `--all` with `--arm 1-off` or the next scheduled slot ID. Restarting an invocation uses independently saved terminal outcomes without rerunning previous arms. After examining a stopped arm and correcting the external condition, `--resume-after-stop` permits the next arm. A reserved arm lacking a terminal outcome is kept for manual audit and prevents automatic relaunches. Choose a distinct `--series` only for a separately authorized experiment.

The submission includes the frozen records for all five pairs in `evidence-hkgai-20261207.zip`. The runner also writes a private directory for each new series. It contains the frozen protocol, each paired input, arm reservation, redacted configuration, v1 events, original artifacts, run report and controller outcome. The trace recorder redacts credentials and the requester contract never shares keys. The summary for this run is `summary-hkgai-20261207.json`. A transfer count is not a model fee; any monetary estimate requires the actual billing record.
