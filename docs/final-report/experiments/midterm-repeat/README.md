# Independent repeat of the frozen midterm candidate

File names refer to this directory. Paths that include other directories start at the root of the submission ZIP.

This experiment asks whether the same fusion implementation can again deliver the six instructor tasks from empty workspaces. The original observation was the 24 November school run. The repeat uses the 116-file frozen manifest (`1e605707f3ed2f3efc29fafd6195f447e6be8fcc6860c5f0eec13ec7204647f7`), the same nine instructor input files, four role definitions per scenario, shared Pi runtime, school model, temperature, context and output limits, browser and research tools, checks, and 600-second worker deadlines. The live launcher verifies the source manifest before importing the original scenario runner. Only the project’s agents operate the tools and produce submissions. November launch record (`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/experiment.json`) · Repeat launcher (`repeat.mjs`)

Each of the three processes runs its two stages sequentially, without inheriting files or memory from November. The scenarios run concurrently with each other in December. The original launcher ran them sequentially. The task wrapper reports the current calendar date to agents, and external pages and service load can change. No human clarification was scripted for the midterm. The local transport counts every school request before sending it, including SDK retries. The ceiling is 300 requests per scenario and 900 for the experiment. A quota stop or sustained transport failure is retained as an interruption. The old runtime used its original record-only policy within this outer guard. The external cap and concurrency matter when interpreting the time comparison.

The denominator remains the six assigned tasks even if a stage never opens. The primary outcomes are a successful top-level terminal event and a formal delivery whose versioned files match the receipt. Elapsed time to a delivery starts at that task's planning event. A missing delivery has no time to receipt. When all scenario runners close, both the sum of the three scenario times and the clock span of the concurrent run can be reported. Project QA findings and their repairs are evidence for the checks actually attempted. Retrospective audit of the original run (`docs/final-report/experiments/run-audit/README.md`)

## Results

On 7 December the system submitted four of six top-level tasks, versus six on 24 November. It completed 15/20 planned subtasks and 29/31 role executions. The 500 logical model calls correspond to 500 HTTP attempts, all with status 200. The agents made 735 tool calls. Total scenario time was 2,609.222 s. The three partly overlapping intervals spanned 1,129.737 s from the first start to the last close.

| Task | Successful planned steps | Receipt | Seconds to receipt | Model / tools |
| --- | ---: | ---: | ---: | ---: |
| Room booking | 2/2 | #2211 | 572.386 | 138 / 172 |
| Usage dashboard | 0/2 | None | — | 30 / 53 |
| Campus AI news | 1/4 | None | — | 32 / 43 |
| Detector fact-check | 4/4 | #2362 | 567.705 | 92 / 190 |
| Investment proposal | 4/4 | #1412 | 350.090 | 90 / 116 |
| Semiconductor outlook | 4/4 | #3349 | 744.676 | 118 / 161 |

At software event #2786 the developer stopped after repeated actions failed to produce new evidence. At newsroom event #527 the fact-checker hit its output limit twice without visible work. The two unfinished goals appear as `skipped` in their terminal root reports because prerequisite work had failed. Both had opened, consumed resources and published a plan. The finance team's second task includes an issue at #2697, its author's repair at #2856 and the original reviewer's recheck at #3006. The generic evaluation reports still have zero graded tasks. All stage results and output hashes (`results.json`) · Raw v1 events, reports, transport ledgers and delivered bytes (`evidence.zip`)

## Reproduction

From the repository root, run `python docs/final-report/reproduce.py`. It verifies every file in `frozen-candidate.zip` and extracts the exact candidate to `.cache/course-review/frozen-midterm/workspace` next to its original manifest. Set `FROZEN_FUSION_WORKSPACE` to that directory and run `node docs/final-report/experiments/midterm-repeat/repeat.mjs` for an independent source-only check without network access.

A live replication first installs the pinned dependencies inside that frozen workspace with `npm ci --ignore-scripts`. From the repository root, append `--live N` to `repeat.mjs`, where N is 1, 2 or 3. This requires the course `UST_API_KEY`, `UST_BASE_URL`, and `UST_MODEL` in the ignored `.cache/midtest-20261122.env`. The experiment writes local results under `.cache/report-midterm-repeat-20261207/scenario-N/`. A subsequent launch in that directory shares its existing transport quota. Each original recorded repeat used exactly one process per scenario.

The result audit (`summarize.py`) checks input and runtime settings against the original run, recomputes event counts, verifies every delivered file hash and size, and checks scenario transport ceilings. It consumes no school requests. An extracted evidence directory can be selected with `--raw`.
