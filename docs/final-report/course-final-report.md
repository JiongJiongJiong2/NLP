# A Fusion Framework for Multi-Agent Collaboration and Versioned Review

He Jiongle (21321732) · Chen Xiangqi (21316440) · Huang Zirui (21313436) · Li Yuanjian (21324552)

Natural Language Processing · Course Project

Test Results and Performance Report

Source code · <https://github.com/JiongJiongJiong2/NLP>

## Abstract

Our fusion framework assigns work to specialist agents and ties review, repair and retesting to specific file versions. For our assigned question, Package 10, the team clarified the audience and delivered a clinic briefing, fee table and social post in 262.326 s. On the December evaluation set, the framework delivered six of ten tasks on the first attempt and the other four after we raised the call limits. The original deliveries met 93 of 100 internal criteria. A later human revision addressed the seven remaining items. Earlier six-task trials produced six deliveries and then four on repeat. The traces show how agents reused earlier files and why a booking defect survived review. Instructor grades were unavailable.

## 1. Project and evaluation questions

In the software midterm, the same four roles built a booking application and then added a dashboard for its records. The second task required the agents to recover the first delivery and its data conventions. When the dashboard reported a peak on a day with only cancellations, the team also had to identify who should repair the file and who should verify the revised version. These questions shaped the fusion framework’s task board, persistent workspace and version-specific review procedure. The newsroom and simulated fund test the same handoff problem through source claims and numerical assumptions. We ask whether the selected team delivers, whether its checks catch defects on the delivered version, and whether information retained during one step helps on the next.

Two precedents inform our evaluation. SWE-bench credits a patch when the issue-specific and designated regression tests pass [1]. τ-bench checks the final database state and required information conveyed to the user, and measures reliability across repeated trials [2]. Our records support similarly concrete checks for particular behaviors. The course tasks span software, writing, and research, and have no supplied common correctness rubric. We therefore report the scope and author of each check alongside execution counts. Appendix B reports the routing experiment on synthetic tasks and the proposed extension to a cluster of specialist teams.

## 2. The team fusion framework

He Jiongle initiated the project, designed the overall collaboration mechanism, built the shared execution platform and led integration of the framework used in the final demonstration. Chen Xiangqi developed its blackboard and dispatcher for assigning dependent tasks and recording handoffs. The fusion implementation adapted Huang Zirui’s numerical verification and issue–retest procedures and Li Yuanjian’s approach to browser-based testing. Figure 1 follows a task from dispatch to delivery.

The shared TypeScript platform pins the Pi Agent and Pi AI packages at version `0.57.1`. It provides the model runtime, task and result interfaces, budget and time accounting, and versioned events. A task start, tool invocation, artifact write, and final delivery can be traced to the same run. The common runner includes single-agent and round-robin baselines. A separate scenario runner releases prompts in order, retains the team’s visible history and workspace between stages, and snapshots each stage’s files. The four member systems share this foundation and make different decisions about delegation and review.

![Figure 1. The fusion system’s execution and review pipeline, reproduced from slides 2 and 3 of the team presentation.](figures/course-pipeline.png)

The framework gives each task an owner, publishes the artifacts needed by the next role, and records what each tool actually observed. Browser checks retain the page and loaded resources. The calculation tool accepts named inputs and sources, so a reviewer can distinguish an arithmetic error from a questionable assumption. Section 2.2 follows one published file through review, repair and delivery.

### 2.1 Member contributions and integration

He Jiongle built the shared runtime and work-order system. In his work-order implementation, each role worked in a private Docker workspace. The classroom fusion system instead used a shared project directory, role-specific tool permissions and private notes. An author published a version, a reviewer tested that version, and a work order identified who could repair or approve the result. In the controlled `repair-v3` exercise, the QA agent found seven failures in 14 checks on version A. After the developer repaired it, the same QA agent passed all 14 checks on version B. The Git delivery request reached the local pending queue. In the earlier work-order midterm run, none of the 24 work orders received peer acceptance. The three scenarios ran in parallel for 832.394 seconds.

Chen Xiangqi developed the shared task board and dispatcher. The board records dependencies, claims, requests for human input and file handoffs. The native blackboard run completed five of six stages on 22 November, with all six awaiting quality review. On 25 November, revision `aabf566` completed three of six stages in 34 min 51 s, including 8 min 05 s waiting for human replies. The team adopted the board and dispatcher as the coordination layer of the fusion framework.

Huang Zirui designed and implemented the Bounty subagent workflow. The task owner delegated production and requested an independent review before freezing a manifest of accepted files. Six midterm products passed the project's review after task-specific revisions and resumed runs. The semiconductor presentation also received a correction outside the team run. These records establish the status of six end products, each with its own revision history. They do not give a single elapsed time for completing the six tasks. For FinalExam 2, Huang compared the native blackboard and fusion outputs on ten matched tasks, verified the deliverables against a common checklist, and prepared the final fusion revision and its regression checks. He wrote the comparison in Section 4.4 and consolidated the test evidence for submission.

Li Yuanjian developed the Mediator workflow and browser-based checks. Agents proceeded directly when they agreed and could refer disagreements to the responsible role. Using fixed sources and previously supplied clarifications, the `suite-GiGPP5` run submitted six products and passed six project reviews in 43 model calls. All eight decisions were unanimous, so this run did not exercise mediation. A later run submitted four of six products. Li also ran the team’s fusion system on the December evaluation set and archived its receipts and retry records.

The member runs used different review rules and tools. We use them to trace the origins of the integrated design. Sections 3–6 evaluate the fusion framework on the instructor's assignments. Appendix A gives each member's branch and commit history.

Figure 2 shows the classroom team’s division of work. One worker assembled the evidence from the four mock sources, another drafted the products, and a third checked them before delivery.

![Figure 2. Read-only replay of the 25 November Campus Clinic run in the fusion workspace. The left panel lists the agents. The center shows the dispatcher assigning work at events 82–85. The right panel lists the three requested products and the supporting fact sheet recorded in delivery receipt 949.](figures/fusion-interface.png)

### 2.2 Traceability and reproducible verification

The fusion framework links the task, the agent and tool invocation, the resulting observation and the exact bytes reviewed. A finding carries its own identifier and points to the original file and check. The author records a repair against that finding. The original reviewer can then repeat the interaction on the revised file. At delivery, the release agent records the file path, size and SHA-256 digest. A reader can work backwards from that receipt to establish which check ran on the submitted version.

![Figure 3. Trace of finding `review-1` on `index.html` during the 25 November software retest. Numbers are event sequence IDs within one run. The lower brackets show which events refer to the original and repaired file, identified by SHA-256 prefixes.](figures/versioned-review-trace.png)

In Figure 3 the reviewer cleared the date and entered 2 December. The page still displayed “Please choose a date.” The developer changed the condition that controlled the refresh. The same reviewer repeated the action and checked for “5 of 5 rooms free” in the 09:00–10:00 slot. To verify the chain offline, locate `submitted/task-1/1168/index.html` in the archive manifest, calculate its SHA-256, and compare it with the browser receipt at #981 and the delivery at #1168 in the software event stream ending in `ec4375`. All three identify the same file. This check covers the date refresh. A separate two-browser test on the same delivery still reproduced double booking.

## 3. Evaluation protocol and metrics

**Test material.** Each midterm scenario has four instructor-specified roles and two sequential tasks. A fresh workspace starts each scenario. The software pair explicitly depends on the first application and its records. The newsroom and fund pairs retain their teams and context. We treat the six prompts as six assigned tasks nested in three scenarios. Our assigned in-class final was *Task Package 10: Campus Clinic Cost Briefing*. The instructor ZIP contains one task, four supplied mock sources within the task materials, and three requested written deliverables. Concatenating its README, role instructions and task in order reproduces the exact classroom input (SHA-256 prefix `95317f44`). We count this assigned question once. The task text inside `02_task.md` matches Package 10 in the December set by SHA-256 (prefix `14b9ae36`). The other nine questions are optional.

**Candidate and conditions.** The primary midterm result is the 24 November school HKGAI run of the team’s frozen fusion framework with its claim-first scheduling rule. Its manifest covers 116 source files (manifest SHA-256 prefix `1e605707`). All three scenarios requested model `t2_hkgai-v3_fp8_1m_e7`, temperature 0, a configured local context window of 32,768, a maximum output of 16,384 tokens and a 600 s limit per worker execution. The shared context pool, checkpoints, progress guard and reasoning-output guard were enabled. The runner recorded logical model calls without a count quota. Seven midterm clarification requests remained pending. The classroom run used the same requested school model and received two actual replies.

**Completion.** We count a top-level execution when the runtime records a successful terminal task. We separately count a submission when the designated role emits a delivery receipt for archived files. For subtasks, the denominator is the set of steps assigned on the board for that run. A broader diagnostic counts *all* started role executions, including planning, finalization, and dynamically scheduled repairs or rechecks. A platform-generated plan can be incomplete even when all its steps finish. For product quality, we report the particular requirements tested, the artifact version, and whether the evidence came from a system agent or a subsequent independent audit. The generic evaluator graded zero items in the primary runs. The headline rates therefore describe task delivery. We identify the source and scope of each quality check.

**Execution time.** For an assigned task, we use its first board planning event as the recorded start and its delivery receipt as the endpoint. A task without a receipt has no time to delivery. For a test run, we report both the sum of the scenario durations and the wall-clock span from the first start to the last close. These durations include waiting and final bookkeeping. Model and tool counts cover logical calls and agent tool starts during production. Later audits are accounted for separately.

The 7 December follow-up experiments used **1,099 school-model HTTP attempts** out of 2,000, including failures. The midterm repeat used 500, clinic production and review 299, paired memory tests 176, and routed execution 124. The 36-case selector diagnostic and archive audits made no model calls.

**December evaluation (FinalExam 2).** On 19 December, we compared the native CXQ blackboard (`feature/soleil/blackboard`) and the fusion framework on ten task packages. The task-body hashes matched for all ten packages, and both configurations requested `t2_deepseek-v4-1-flash-1017_fp8_1m` at temperature 0. Call budgets, context windows, concurrency and stream-idle settings differed. We report task coverage from the archived deliverables and assess each artifact set against ten internal criteria per task.

**Archived materials.** The submission includes the Week 13 slides, classroom outputs, event traces and an SHA-256 manifest. Under `evidence/docs/final-report/experiments/`, `final-package/verification.json` matches the released package to the classroom input and files. The later reviews are in `final-retest/results.json`. For the paired memory experiment, `context-pool/summary-hkgai-20261207.json` gives the result for each condition and the adjacent evidence archive contains the reviewer’s tool calls.

## 4. Test results and performance

### 4.1 Midterm delivery and checked behavior

**The frozen candidate completed and submitted all six assigned tasks.** Across three scenarios, every step in the agents’ published plans finished. One additional dashboard recheck failed, and the release role still submitted the file. We matched all 27 file entries in the six receipts to the archived bytes and hashes. Individual files can occur in more than one receipt.

The booking application allowed two independent clients to reserve the same room and time. On the dashboard, QA reported a spurious peak on a day with only cancellations. The developer registered a repair, but the original QA’s recheck failed an assertion match and later exhausted its output allowance. Release submitted the file without a successful QA recheck. A separate test of those delivered bytes found the peak had cleared. For the two newsroom tasks, checks covered the campus announcement’s signatories and internship arrangements, and selected numerical claims in the detector article.

Table 1. Original midterm deliveries. Time runs from the start of planning to the delivery receipt for each task. The last row reports aggregate scenario time and counts repeated file entries across receipts.

| Task | Time (s) | Model calls | Tool calls | Files |
| --- | ---: | ---: | ---: | ---: |
| Room booking | 257.6 | 75 | 91 | 3 |
| Usage dashboard | 701.3 | 174 | 211 | 4 |
| Campus AI news | 280.8 | 97 | 140 | 5 |
| AI detector fact-check | 364.0 | 77 | 161 | 3 |
| Simulated investment proposal | 491.9 | 95 | 132 | 4 |
| Semiconductor outlook | 599.9 | 98 | 163 | 8 |
| **Total** | **2,695.5** | **616** | **898** | **27** |

On the fund proposal, independent recalculation reconciled the amounts and confirmed that the weights summed to 100%. The 95% equity allocation exceeded the provisional preference recorded in review. For the semiconductor outlook, the risk agent ran ten browser assertions, research revised the citations and retested the final HTML, and an independent check confirmed 14 slides with working navigation. Four files from the preceding task also appeared in this receipt.

Software took 958.935 s, news 644.801 s and finance 1,091.785 s. The dashboard accounted for the largest number of model calls and the longest time to receipt (Table 1).

An earlier school candidate delivered 4/6 tasks in 28.90 minutes using 554 calls. The frozen candidate also delivered the detector article and semiconductor slides. Because the versions and generated plans differed, the same-version repeat below is the closer comparison.

### 4.2 Independent midterm repeat

We reran the same 116-file candidate on the original six tasks, starting each scenario in an empty workspace. Both stages within a scenario ran in order. We ran the three scenarios concurrently, and the task wrapper supplied the current date. We preserved the original runtime settings and added an external ceiling of 300 physical school requests per scenario. All 500 requests received HTTP 200, and no ceiling was reached. Test dates, changing web content and service load limit timing comparisons. The submission’s `evidence/docs/final-report/experiments/` directory contains the original audit in `run-audit/results.json` and repeat results and raw traces in `midterm-repeat/`.

Table 2. Midterm completion and runtime for the same frozen candidate. A scenario is complete when both assigned tasks reach delivery. The original scenarios ran in sequence and the repeat scenarios ran concurrently.

| Metric | 24 November original | Same-version repeat |
| --- | ---: | ---: |
| Successful top-level tasks with a delivery receipt | 6/6 (100%) | 4/6 (66.7%) |
| Scenarios with both assigned tasks delivered | 3/3 (100%) | 1/3 (33.3%) |
| Completed steps in each run's own plans | 20/20 (100%) | 15/20 (75.0%) |
| Successful role executions, including repairs and rechecks | 33/34 (97.1%) | 29/31 (93.5%) |
| Model calls / agent tool calls | 616 / 898 | 500 / 735 |
| Aggregate elapsed time across three scenarios | 44 min 55.52 s | 43 min 29.22 s |
| Wall-clock span, first start to last close | 44 min 55.58 s | 18 min 49.74 s |

The delivery rate fell by 33.3 percentage points. The repeat used 116 fewer model calls (18.8%) and 86.30 s less aggregate time (3.2%), with two fewer completed tasks. Both unsuccessful tasks started. Repeated actions by the developer triggered the progress guard on the dashboard (#2786). On the campus article the fact-checker twice reached the output limit without producing a usable result (#527). In each case a prerequisite failed and the root task ended as skipped. The newsroom delivered the later detector fact-check. The fund team delivered both tasks, including an author repair and original-reviewer recheck. Figure 4 shows the four comparable delivery times.

![Figure 4. Time to a formal delivery receipt for each assigned midterm task. A missing receipt has no delivery time.](experiments/midterm-repeat/time-to-receipt.png)

### 4.3 Assigned question · Package 10, Campus Clinic Cost Briefing

On 25 November, we used the team’s fusion framework for the assigned classroom task. The team had to produce a 400–500-word briefing, a fee table and an 80–120-word social post from four mock sources. A 2023 FAQ called visits free, while the 2026–27 fee list specified consultation charges. The dispatcher used `ask_human` twice and confirmed that the intended audience was all new students. Worker A prepared the fact sheet, worker C drafted the products, and worker B checked the sources and called `text_stats`. Recounting the submitted files gives 447 words for the briefing and 98 for the post. The later review entry (#708) cites a calculation that reused these counts.

Using `board_deliver`, worker C submitted the three requested products and a supporting fact sheet (receipt #949). Task delivery was **1/1 (100%)**, with **3/3 planned steps completed (100%)** and required-file coverage **3/3**. All five role executions finished. Planning to receipt took **262.326 s**. The full run lasted **262.405 s**, including human replies and final bookkeeping. The workspace remained `awaiting_review`. The receipt identifies the archived briefing by hash and reconciles the team’s downloads, which included two copies of the same post. The event log and submitted files are under `evidence/output/final-report-sources/campus-clinic/`.

Table 3. Three production runs on the same clinic assignment. Time is the full runner duration. The last column gives a separate retrospective project review of the original delivery from each run. The instructor’s quality grade is unavailable.

| Production condition | Time (s) | Calls, model / tool | Words, brief / post | Delivery format | Reviewed criteria |
| --- | ---: | ---: | ---: | --- | --- |
| Classroom, 25 Nov | 262.405 | 58 / 84 | 447 / 98 | 3 required files + fact sheet | 10 passed |
| Whole-package repeat | 200.658 | 43 / 59 | 419 / 97 | 3 products in 1 file | 9 passed, 1 partial |
| Separate-role repeat | 271.354 | 58 / 91 | 494 / 105 | 3 required files + 2 supporting files | 10 passed |

**Retrospective checks.** We froze ten project criteria covering the products, word ranges, source restrictions, fees, insurance, conflicting advice and unresolved costs. A fresh reviewer used `text_stats` and `artifact_check` on the unchanged onsite files and passed all ten at #345 (117.566 s, 19 model and 37 tool calls). The reviewer used the same system and model as the classroom team, so the two judgments can share errors.

The classroom dispatcher assigned work from the whole package. To follow the instructor’s separate-role protocol, a later run gave each role its own prompt and released only the task body. The chief editor could subsequently see the other role descriptions through the board. No agent requested human input. The fact-checker flagged an unsupported access date and a briefing that depended on the disclaimer to meet its word minimum. The editor revised the files, the fact-checker retested them, and the editor submitted three requested products and two supporting files. A fresh reviewer counted the final texts and passed all ten criteria at #455.

The whole-package reproduction used a different format, placing all three products in separately usable sections of one file as allowed by the rubric. An initial review passed all ten criteria. On comparing the products, we found that the briefing left part-time insurance status open, but the post excluded both part-time and exchange students. The source explicitly excluded only exchange students. A fresh reviewer session, prompted to compare those passages, rated C06 partial at #366 and left the other nine criteria as passes.

In a fresh repair workspace, the original writer role (`worker-c`) changed one line. The post grew to 115 words and the briefing stayed at 419. After a recheck, the new receipt (#494) identified `cb30d9f5…`, replacing the originally delivered `febe465f…`. A separate audit passed those revised bytes on all ten criteria (#324). The whole-package row in Table 3 retains the verdict on its first delivery.

### 4.4 December evaluation · Assigned question and nine optional tasks

**Assigned question revisited.** The fusion team delivered Package 10 on its first December attempt in 129 s (#693). It met nine of ten internal criteria. Counting full headed sections, including in-section notes, gave 502 words for the briefing and 114 for the post. The briefing exceeded the limit by two words. The native blackboard produced 514 and 130 words under the same rule. The two runs used the same task text as the classroom demonstration, with different role instructions and model settings.

**Optional questions.** The fusion team delivered five of the other nine tasks on its first attempt. On 01 and 08 a role reached its call limit. Tasks 06 and 07 exhausted the total budget. We reran only these four in fresh workspaces, raising the limits from 100 to 200 calls per task and from 24 to 48 per role stage. All four then delivered. The original outputs for the nine optional tasks met **84/90** criteria.

Table 4. December runs on all ten tasks, including Package 10 once. Times sum the individual run durations, including failed attempts. Internal reviewers checked one successful delivery per task before any human revision.

| Outcome | Team fusion | Native blackboard |
| --- | ---: | ---: |
| Successful initial runs | **6/10** | 9/10 |
| Successful targeted reruns | 4/4 | 1/1 |
| Tasks with archived deliveries | 10/10 | 10/10 |
| Initial runs, summed time | 3,882 s | 6,844.547 s |
| Reruns, summed time | 3,426 s | 1,162.483 s |
| Internal criteria fully met | **93/100** | 87/100 |
| Partially met / unmet | 5 / 2 | 11 / 2 |

**Iteration comparison.** We used the native blackboard as a comparison for the team’s final fusion system. On Package 05 the native run ended in failure with partial outputs despite a root task completion event (#599). A fresh run succeeded (#898) and its outputs met seven of ten criteria. Differences in budgets and concurrency prevent us from isolating the effect of fusion.

**Evidence and revision.** All 49 original fusion files matched their delivery receipts. Huang Zirui subsequently edited nine files. The team rechecked the seven open criteria and retained the 93 earlier passes. The **100/100** result applies only to the human-revised files. For Package 10, the revised briefing and post contained 465 and 101 words. All checklist results are internal.

**Package 05, portfolio adjustment.** Both proposals passed the tuition-funding check. Option B in the native proposal retained HKD 199,600 after fees, requiring a sale to cover the HKD 100,400 shortfall. The fusion proposal retained HKD 300,501 and could cover tuition in cash. The human revision clarified uncertainty about overlapping holdings and left these allocations unchanged.

`Test-Results.log` lists each attempt and criterion. The original receipts, paired checks and revision manifest are under `evidence/reports/final-exam-20261219/`.

## 5. How agent memory evolved during testing

Each role execution starts a fresh Pi agent. Workspace storage preserves inputs, task results and explicit notes. Shared notes are visible to the team, and private notes are visible to their owner in that workspace. A separate context pool indexes public handoffs within a run and limits retrieval to the task and its dependencies. Provider caching reuses prompt input and runtime compression shortens older context. Neither changes model weights.

The three closing midterm snapshots held **35 entries**. Six were task inputs, 26 were results and three were shared notes. Agents called `memory_search` 13 times and `memory_write` three times. Software agents wrote two notes and finance wrote one. Newsroom agents searched five times and exchanged source records through the context pool without writing a note.

In the booking task, the release agent recorded the application version and the separation of booking records across browsers (#988). The dashboard lead later called `memory_search` (#1179), but the trace omits the returned content. A direct read by the developer at #1327 matched the 19,649-byte first delivery by hash. A later note identified dashboard revision `9920076f…` (#2117). After repair, the final receipt identified `49c46851…` (#3854). Checking the earlier note alone would have tested an obsolete version.

Successful second-stage reads matched first-stage delivery hashes for **8/12 files** (software 3/3, news 1/5, finance 4/4), sometimes through a partial read. All four finance files carried over unchanged into a submission for a different product. The midterm run had no matched condition with explicit memory disabled.

The classroom Final shows how new information moved between roles. The dispatcher published the requester’s language and audience replies to the run’s context pool (#41, #54). Worker A retrieved both entries (#114–115) before producing the fact sheet. The run recorded two durable-memory searches and no explicit memory writes. It demonstrates same-task reuse of human feedback. There was no later classroom task on which to measure learning.

Huang Zirui separately tested role procedures derived from six development results on a six-task memory subset with two repetitions. Static, learned and feedback conditions passed 7/12, 6/12 and 7/12 respectively, providing no observed gain from the learned procedure on that subset. In an initial synthetic handoff, both context-pool settings recovered the ticket and cutoff.

We ran five more matched pairs using the frozen engine and school model, alternating which setting ran first. Each pair started from clean workspaces with identical inputs and retained the board, files and durable memory. The intake agent obtained a ticket code and deadline from a scripted requester. Both values had to appear in the reviewer’s answer and file, whose hash was independently checked against the receipt.

Table 5. Five matched handoffs per condition. Model and tool calls are totals. Elapsed time is the mean per run.

| Context-pool setting | Exact handoffs | Logical model calls | Agent tool calls | Mean elapsed time per arm | Arms with a reviewer lookup |
| --- | ---: | ---: | ---: | ---: | ---: |
| Off | 5/5 | 89 | 89 | 30.88 s | 0/5 |
| On | 5/5 | 87 | 88 | 30.27 s | 1/5 |

In pair four, #92 and #121 indexed the requester’s reply and the handoff. The reviewer retrieved both at #202 and delivered the verified file at #231. This was the only reviewer lookup in the five enabled arms. In that pair, enabling the index reduced elapsed time by 0.81 s. Across all five pairs, the mean difference was −0.61 s and the median was +1.17 s (Figure 5). The large reduction on equipment pickup accounts for the difference in signs. The trials do not establish a speed benefit on longer handoffs.

![Figure 5. For each matched handoff, the bar gives elapsed time with the shared context index enabled minus elapsed time with it disabled. Negative values mean the indexed run finished sooner. Both conditions delivered the correct ticket and deadline in every pair.](figures/context-pool-paired-times.png)

## 6. Failure analysis and implications

Cemri et al. classify observed multi-agent failures into system design, inter-agent misalignment, and task verification [3]. The course runs illustrate three observable failure modes.

**A correct local test can miss a system requirement.** The booking agent checked overlapping reservations within a single browser. The implementation stored data in that browser’s local storage. An independent audit then booked the same room and hour from a second session. The release agent had even recorded the limitation in memory. Making the warning visible preserved an accurate account of the system, but satisfying the requirement would have required a shared source of booking state and a two-client acceptance check.

**Review coverage.** The 25 November software run illustrates how a successful repair can coexist with another defect. Figure 3 traces the verified date refresh. The dashboard produced in the same run still named a peak period on a cancellation-only day. QA asserted counts and hours but omitted the peak labels. An independent audit found the error after submission. The preceding day’s dashboard had passed this label check on its own delivered version.

**A valid trace can contain a faulty calculation.** In the classroom Final, the fee check divided 80 by the annual HKD 2,000 cap and labeled 0.04 a reimbursement fraction (#694). The reviewer cited that calculation as support for the fees (#710). Both delivered documents correctly stated the 80% rate. The receipt identifies the calculation a reviewer relied on, while checking the units against the supplied policy exposes the error.

The midterm tasks were available during development, and the two frozen-candidate runs produced different delivery rates. Two runs give little information about long-run reliability. The classroom final covered one assigned package. Member implementations differed in tool permissions, review rules, human availability and time limits, which prevents a ranking from their native runs. The December comparison reports the quality of the archived deliverables at the review stages shown in Table 4. Estimating the independent effect of fusion would require matched execution and review conditions.

## 7. Conclusion

The fusion framework delivered all three required clinic products and completed every planned classroom step. In December, four of ten tasks required a second attempt with higher call limits. Even after all ten had a delivery, seven internal checks remained open. The midterm repeat exposed two cases where a failed prerequisite prevented delivery. Versioned receipts let us establish which repairs the reviewer retested and inspect which requirements the delivered files still violated. Agents reused files and human feedback across handoffs. Whether this reuse improves completion on unseen tasks remains open.

## Appendix A. Individual contributions and Git history

Appendix C reproduces the full GitHub commit histories for the individual branches, additional project branches, and `main`. The branch records below point to the corresponding screenshots. Section C.1 indexes each member’s commits on `main`.

### A.1 He Jiongle · Team lead, fusion design and private QA

He Jiongle (Git author `RockyHo`) led the shared platform and fusion design. On `JiongleHe`, commits `49e0f60`, `f59ec5e` and `ea7a940` trace the work-order adapter, private QA and scoped peer review. He also created the Pi foundation (`918c369`), built the two-stage runner on `codex/mid-test-platform` (`9833d6d`), and integrated recovery and context evidence into the fusion branch (`369fbe8`).

[GitHub commit history for JiongleHe](https://github.com/JiongJiongJiong2/NLP/commits/JiongleHe). Full screenshots in Appendix C.2–C.4.

### A.2 Chen Xiangqi · Blackboard

Chen Xiangqi (Git author `Soleilc05`) developed the task board on `feature/soleil/blackboard`. The 7 November blackboard (`28a49bd`) was followed by the dispatcher (`c79b94b`), persistent memory and human feedback (`5a0b52b`), and workspace isolation with revised completion handling (`aabf566`). Chen ran the native blackboard on the December set and archived all eleven attempts at `5e3607f`.

[GitHub commit history for feature/soleil/blackboard](https://github.com/JiongJiongJiong2/NLP/commits/feature/soleil/blackboard). Full screenshots in Appendix C.5.

### A.3 Huang Zirui · Bounty and evaluation verification

Huang Zirui (Git author `Zirui Huang`) implemented isolated JavaScript execution and private workspaces on `ZiruiHuang` (`45e51a6`). Later commits tied review to artifact versions (`189c7a0`), introduced fixed-role workflows (`dbbe202`), and archived the course runner and six reviewed midterm products (`cdf9a8e`).

Huang matched the ten FinalExam 2 task inputs across the native blackboard and fusion runs, reconciled execution records and file hashes, and applied the same 100-item checklist to both sets of outputs. He prepared shared test scenarios for the four software tasks. He manually revised nine files to address the seven open criteria, bringing the internal review total from 93 to 100. He documented the analysis in Section 4.4 and consolidated the run, receipt and verification records in `Test-Results.log`. The comparison and the verified revision are archived on `ZiruiHuang` at `ab8a11f` and `4582087`.

[GitHub commit history for ZiruiHuang](https://github.com/JiongJiongJiong2/NLP/commits/ZiruiHuang). Full screenshots in Appendix C.6–C.8.

### A.4 Li Yuanjian · Mediator

Li Yuanjian used the Git names `db-467` and `YuanJian_LEE`. The `feature/db-467/mediator` branch records the mediation committee (`8383fa1`) and independent opening statements (`18e0255`). On `liyuanjian`, later commits refined role handoffs (`766f642`) and tested dispute-triggered repair against recorded disagreements (`11120d2`). Li ran the fusion evaluation, archived 14 attempts and 49 receipt files, and documented the original 100 checks on `liyuanjian-final-eval` (`68852fb`).

[GitHub commit history for liyuanjian](https://github.com/JiongJiongJiong2/NLP/commits/liyuanjian). Full screenshots in Appendix C.9–C.11.

## Appendix B. Cross-framework routing experiment

### B.1 Prototype and observed results

The prototype router chooses a collaboration system for a scenario. Its dispatcher then assigns agents. At the first stage, the router filters the catalog using the caller’s required tools. With no eligible team it abstains. With one it selects that team. With several it chooses the unique positive cue match with the highest count, using an eligible fallback or abstaining if there is no winner. The adapter retains that first decision, including a failed start, when the second prompt arrives.

The real-model pilot assigned an entire two-stage scenario to one owner. Delegating a single work item across frameworks was tested separately with deterministic handlers in one process. In that example, `ledger` either summed `[4, 0, 7]` itself or passed the calculation to `audit`, which returned 11 for the same input hash. The work order and reply totaled 132 bytes and made no model calls. The instructor tests used the preselected fusion framework.

**Can the router follow the current instruction?** We froze 36 synthetic requests before running the original selector, with 18 in each of Chinese and English. The prescribed actions were evenly split between ledger, audit and abstention. On the same cases, always selecting ledger matched 12/36 (33.3%), a capability filter with an eligible fallback matched 22/36 (61.1%), and the full rule matched 23/36 (63.9%). Adding text cues corrected two decisions and introduced one error. All eight hard-capability cases passed. A request saying “不用复算” (“do not recalculate”) still activated the audit cue. All six explicit deferrals were dispatched despite their intended abstention. The cases were constructed with knowledge of the rule and diagnose its behavior on these instructions. The frequencies reflect the deliberately balanced sample. The case-level decisions are archived in `experiments/routing/results.json` beside the report source.

**What happens after selection?** We connected the same scenario router to two executable systems, the platform's four-role reference team and He Jiongle’s V1 work-order team. We froze the first-stage route and exact JSON acceptance criteria before either system saw the outcomes. A museum catalog task selected the reference team. A parcel reconciliation task selected the work-order team. Each system ran each task from a clean workspace, with identical roles and a 45-call cap per session. Each second stage required the original file to survive unchanged. We recorded four real HKGAI sessions (124 model requests, 177 agent tool calls). In both routed sessions one owner was constructed and retained across both stages.

Table 6. Cross-framework selection on two synthetic tasks. All policies are evaluated from the same four recorded sessions.

| Policy evaluated on the same two tasks | Tasks with both artifacts accepted | Accepted stages |
| --- | ---: | ---: |
| Choose the framework using the first prompt | 1/2 | 2/4 |
| Always use the four-role reference team | 2/2 | 4/4 |
| Always use the V1 work-order team | 0/2 | 1/4 |

For the parcel task, the cue “reconcile” selected the work-order team. It reached the output limit before writing the first receipt. Its second-stage totals were correct, but the required first file was missing. The reference team satisfied both stages. Stage-level receipts for these two tasks are in `experiments/routed-adapters/results.json`.

### B.2 Related work

MasRouter learns how to compose a team for each request by selecting a collaboration pattern, assigning roles and choosing a model for each role [4]. Its evaluation scores the resulting answers and code. AgentNet instead lets individual agents execute, divide or forward a task based on local experience [5]. Its BBH scaling experiment reached nine agents. Our prototype selects an existing team as the scenario owner. For this choice, the relevant outcome is whether the selected team delivers a verified artifact within budget. A separate study of 180 configurations across four benchmarks found that coordination helped some parallel tasks but hurt sequential planning under a fixed budget [6]. This motivates testing both kinds of workload.

### B.3 Future work on large agent clusters

We propose routing requests among independently managed teams. In a larger cluster, teams could register their supported tools, review capabilities and available capacity. For example, the router could send a booking application to a team with browser access. That owner could delegate a calculation to another eligible team while retaining the workspace, the responsibility for review and the authority to submit. The specialist would return the result with the work-order identifier and input hash. After a timeout, the owner could retry outstanding work and reject a stale reply. Figure B1 shows the proposed design. Cluster operation and recovery remain untested.

![Figure B1. Proposed routing across a cluster of teams. In the proposal, the router would choose the owner. The owner’s dispatcher would assign its agents and verify a specialist team’s result before release.](figures/proposed-cluster-routing.png)

Our first experiment would test whether explicit deferral and clarification prevent the six unwanted dispatches observed in the pilot. We would freeze unseen sequential and parallel tasks, then compare a fixed fusion team, the existing selector and a capacity-aware selector under equal tool and model budgets. Increasing the number of registered teams and the number of simultaneous requests independently would separate discovery cost from queueing delay. We would record accepted deliveries, incorrect dispatches on requests to defer, 95th-percentile end-to-end latency, and model calls per accepted delivery. Interrupting a specialist after it receives a work order would test whether recovery preserves a single accepted output and a complete trace.

## References

1. Carlos E. Jimenez, John Yang, Alexander Wettig, Shunyu Yao, Kexin Pei, Ofir Press, and Karthik Narasimhan. *SWE-bench: Can Language Models Resolve Real-World GitHub Issues?* ICLR, 2024. arXiv 2310.06770.
2. Shunyu Yao, Noah Shinn, Pedram Razavi, and Karthik Narasimhan. *τ-bench: A Benchmark for Tool-Agent-User Interaction in Real-World Domains.* 2024. arXiv 2406.12045.
3. Mert Cemri et al. *Why Do Multi-Agent LLM Systems Fail?* NeurIPS, Datasets and Benchmarks Track, 2025.

4. Yanwei Yue, Guibin Zhang, Boyang Liu, Guancheng Wan, Kun Wang, Dawei Cheng, and Yiyan Qi. *MasRouter: Learning to Route LLMs for Multi-Agent Systems.* ACL, 2025, pp. 15549–15572. DOI 10.18653/v1/2025.acl-long.757.
5. Yingxuan Yang, Huacan Chai, Shuai Shao, Yuanyi Song, Siyuan Qi, Renting Rui, and Weinan Zhang. *AgentNet: Decentralized Evolutionary Coordination for LLM-based Multi-Agent Systems.* NeurIPS 38, 2025. DOI 10.52202/085713-3578.
6. Yubin Kim et al. *Towards a Science of Scaling Agent Systems.* arXiv 2512.08296, 2025.

## Appendix C. Complete GitHub commit histories

GitHub’s Commits view was captured on 19 December 2026 using All users and All time. The capture follows all 18 GitHub pages across the repository’s 14 remote branches at their recorded tips. The 63 screenshots cover 392 branch-history rows and 166 distinct commits. Shared ancestors appear wherever they are reachable. Row numbers restart for each branch.

The editable report’s `figures/git-history/full/` folder contains the screenshot crops extracted from the supplied PDF, their checksums, full commit IDs and branch links. Section C.1 indexes all `main` entries by their recorded GitHub authors.

Branch guide. **Main** C.1 · **He Jiongle** C.2–C.4 · **Chen Xiangqi** C.5 · **Huang Zirui** C.6–C.8 · **Li Yuanjian** C.9–C.11 · **Additional project branches** C.12–C.14.

### C.1 main · 30 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/main) · Tip `943199057c38` · 1 GitHub page.

Author index for `main` (including merge commits).

**He Jiongle** (`JiongJiongJiong2`) · 17 commits · rows 9–21 and 27–30.

**Chen Xiangqi** (`Soleilc05`) · 5 commits · rows 22–26.

**Huang Zirui** (`SomersBuchannan`) · 7 commits · rows 1–7.

**Li Yuanjian** (`db-467`) · 1 commit · row 8.

![Figure C1. main · GitHub page 1 · rows 1–7 (9431990 to 4fb6270).](figures/git-history/full/main-p01-1.jpg)

![Figure C2. main · GitHub page 1 · rows 8–14 (68852fb to 369fbe8).](figures/git-history/full/main-p01-2.jpg)

![Figure C3. main · GitHub page 1 · rows 15–21 (8892bbc to df979f9).](figures/git-history/full/main-p01-3.jpg)

![Figure C4. main · GitHub page 1 · rows 22–28 (8902f5e to 914a050).](figures/git-history/full/main-p01-4.jpg)

![Figure C5. main · GitHub page 1 · rows 29–30 (ce24fef to 918c369).](figures/git-history/full/main-p01-5.jpg)

### C.2 JiongleHe · 70 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/JiongleHe) · Tip `bcf899ca8c51` · 2 GitHub pages.

![Figure C6. JiongleHe · GitHub page 1 · rows 1–7 (bcf899c to b9174ce).](figures/git-history/full/JiongleHe-p01-1.jpg)

![Figure C7. JiongleHe · GitHub page 1 · rows 8–14 (bb935a8 to 5370a99).](figures/git-history/full/JiongleHe-p01-2.jpg)

![Figure C8. JiongleHe · GitHub page 1 · rows 15–21 (37f69db to 35d0a04).](figures/git-history/full/JiongleHe-p01-3.jpg)

![Figure C9. JiongleHe · GitHub page 1 · rows 22–28 (8d1a658 to 75c4c52).](figures/git-history/full/JiongleHe-p01-4.jpg)

![Figure C10. JiongleHe · GitHub page 1 · rows 29–35 (027ae01 to a867a6c).](figures/git-history/full/JiongleHe-p01-5.jpg)

![Figure C11. JiongleHe · GitHub page 2 · rows 36–42 (b47f9c2 to defbb4a).](figures/git-history/full/JiongleHe-p02-1.jpg)

![Figure C12. JiongleHe · GitHub page 2 · rows 43–49 (d8771ce to 71ee9a5).](figures/git-history/full/JiongleHe-p02-2.jpg)

![Figure C13. JiongleHe · GitHub page 2 · rows 50–56 (0d7214c to 6fdf934).](figures/git-history/full/JiongleHe-p02-3.jpg)

![Figure C14. JiongleHe · GitHub page 2 · rows 57–63 (7eb32f2 to 49e0f60).](figures/git-history/full/JiongleHe-p02-4.jpg)

![Figure C15. JiongleHe · GitHub page 2 · rows 64–70 (b14446c to 918c369).](figures/git-history/full/JiongleHe-p02-5.jpg)

### C.3 codex/mid-test-platform · 5 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/mid-test-platform) · Tip `9833d6de5a1c` · 1 GitHub page.

![Figure C16. codex/mid-test-platform · GitHub page 1 · rows 1–5 (9833d6d to 918c369).](figures/git-history/full/codex--mid-test-platform-p01-1.jpg)

### C.4 codex/cxq-capability-fusion · 17 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/cxq-capability-fusion) · Tip `369fbe88ae72` · 1 GitHub page.

![Figure C17. codex/cxq-capability-fusion · GitHub page 1 · rows 1–7 (369fbe8 to 043c9d4).](figures/git-history/full/codex--cxq-capability-fusion-p01-1.jpg)

![Figure C18. codex/cxq-capability-fusion · GitHub page 1 · rows 8–14 (df979f9 to 6f5b948).](figures/git-history/full/codex--cxq-capability-fusion-p01-2.jpg)

![Figure C19. codex/cxq-capability-fusion · GitHub page 1 · rows 15–17 (914a050 to 918c369).](figures/git-history/full/codex--cxq-capability-fusion-p01-3.jpg)

### C.5 feature/soleil/blackboard · 13 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/feature/soleil/blackboard) · Tip `5e3607fabcd5` · 1 GitHub page.

![Figure C20. feature/soleil/blackboard · GitHub page 1 · rows 1–7 (5e3607f to e6a08c2).](figures/git-history/full/feature--soleil--blackboard-p01-1.jpg)

![Figure C21. feature/soleil/blackboard · GitHub page 1 · rows 8–13 (c79b94b to 918c369).](figures/git-history/full/feature--soleil--blackboard-p01-2.jpg)

### C.6 ZiruiHuang · 57 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/ZiruiHuang) · Tip `4582087717b5` · 2 GitHub pages.

![Figure C22. ZiruiHuang · GitHub page 1 · rows 1–7 (4582087 to 6bcd440).](figures/git-history/full/ZiruiHuang-p01-1.jpg)

![Figure C23. ZiruiHuang · GitHub page 1 · rows 8–14 (cb3cf3d to 522458f).](figures/git-history/full/ZiruiHuang-p01-2.jpg)

![Figure C24. ZiruiHuang · GitHub page 1 · rows 15–21 (4c0a6c3 to b221a90).](figures/git-history/full/ZiruiHuang-p01-3.jpg)

![Figure C25. ZiruiHuang · GitHub page 1 · rows 22–28 (94103a3 to 0c0cb1c).](figures/git-history/full/ZiruiHuang-p01-4.jpg)

![Figure C26. ZiruiHuang · GitHub page 1 · rows 29–35 (086e836 to 98bf880).](figures/git-history/full/ZiruiHuang-p01-5.jpg)

![Figure C27. ZiruiHuang · GitHub page 2 · rows 36–42 (b36b4f5 to 22eeb18).](figures/git-history/full/ZiruiHuang-p02-1.jpg)

![Figure C28. ZiruiHuang · GitHub page 2 · rows 43–49 (8c05289 to 128e1aa).](figures/git-history/full/ZiruiHuang-p02-2.jpg)

![Figure C29. ZiruiHuang · GitHub page 2 · rows 50–56 (e53b6d7 to ce24fef).](figures/git-history/full/ZiruiHuang-p02-3.jpg)

![Figure C30. ZiruiHuang · GitHub page 2 · row 57 (918c369).](figures/git-history/full/ZiruiHuang-p02-4.jpg)

### C.7 codex/finalexam-2-comparison · 27 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/finalexam-2-comparison) · Tip `19d327642d6e` · 1 GitHub page.

![Figure C31. codex/finalexam-2-comparison · GitHub page 1 · rows 1–7 (19d3276 to 39098c7).](figures/git-history/full/codex--finalexam-2-comparison-p01-1.jpg)

![Figure C32. codex/finalexam-2-comparison · GitHub page 1 · rows 8–14 (930d50f to 0edea02).](figures/git-history/full/codex--finalexam-2-comparison-p01-2.jpg)

![Figure C33. codex/finalexam-2-comparison · GitHub page 1 · rows 15–21 (e932e7c to e6a08c2).](figures/git-history/full/codex--finalexam-2-comparison-p01-3.jpg)

![Figure C34. codex/finalexam-2-comparison · GitHub page 1 · rows 22–27 (c79b94b to 918c369).](figures/git-history/full/codex--finalexam-2-comparison-p01-4.jpg)

### C.8 codex/finalexam-fusion-revision · 29 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/finalexam-fusion-revision) · Tip `5c90072b1c75` · 1 GitHub page.

![Figure C35. codex/finalexam-fusion-revision · GitHub page 1 · rows 1–7 (5c90072 to 68852fb).](figures/git-history/full/codex--finalexam-fusion-revision-p01-1.jpg)

![Figure C36. codex/finalexam-fusion-revision · GitHub page 1 · rows 8–14 (a97d231 to 8892bbc).](figures/git-history/full/codex--finalexam-fusion-revision-p01-2.jpg)

![Figure C37. codex/finalexam-fusion-revision · GitHub page 1 · rows 15–21 (cbd4c49 to 8902f5e).](figures/git-history/full/codex--finalexam-fusion-revision-p01-3.jpg)

![Figure C38. codex/finalexam-fusion-revision · GitHub page 1 · rows 22–28 (5a0b52b to ce24fef).](figures/git-history/full/codex--finalexam-fusion-revision-p01-4.jpg)

![Figure C39. codex/finalexam-fusion-revision · GitHub page 1 · row 29 (918c369).](figures/git-history/full/codex--finalexam-fusion-revision-p01-5.jpg)

### C.9 liyuanjian · 9 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/liyuanjian) · Tip `11120d209316` · 1 GitHub page.

![Figure C40. liyuanjian · GitHub page 1 · rows 1–7 (11120d2 to 914a050).](figures/git-history/full/liyuanjian-p01-1.jpg)

![Figure C41. liyuanjian · GitHub page 1 · rows 8–9 (ce24fef to 918c369).](figures/git-history/full/liyuanjian-p01-2.jpg)

### C.10 feature/db-467/mediator · 12 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/feature/db-467/mediator) · Tip `6da131278b05` · 1 GitHub page.

![Figure C42. feature/db-467/mediator · GitHub page 1 · rows 1–7 (6da1312 to 18e0255).](figures/git-history/full/feature--db-467--mediator-p01-1.jpg)

![Figure C43. feature/db-467/mediator · GitHub page 1 · rows 8–12 (8383fa1 to 918c369).](figures/git-history/full/feature--db-467--mediator-p01-2.jpg)

### C.11 liyuanjian-final-eval · 23 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/liyuanjian-final-eval) · Tip `68852fbe98ea` · 1 GitHub page.

![Figure C44. liyuanjian-final-eval · GitHub page 1 · rows 1–7 (68852fb to 369fbe8).](figures/git-history/full/liyuanjian-final-eval-p01-1.jpg)

![Figure C45. liyuanjian-final-eval · GitHub page 1 · rows 8–14 (8892bbc to df979f9).](figures/git-history/full/liyuanjian-final-eval-p01-2.jpg)

![Figure C46. liyuanjian-final-eval · GitHub page 1 · rows 15–21 (8902f5e to 914a050).](figures/git-history/full/liyuanjian-final-eval-p01-3.jpg)

![Figure C47. liyuanjian-final-eval · GitHub page 1 · rows 22–23 (ce24fef to 918c369).](figures/git-history/full/liyuanjian-final-eval-p01-4.jpg)

### C.12 codex/mid-test-evaluation-20261122 · 71 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/mid-test-evaluation-20261122) · Tip `bea6c8e37f6f` · 3 GitHub pages.

![Figure C48. codex/mid-test-evaluation-20261122 · GitHub page 1 · rows 1–7 (bea6c8e to 5bbb9c9).](figures/git-history/full/codex--mid-test-evaluation-20261122-p01-1.jpg)

![Figure C49. codex/mid-test-evaluation-20261122 · GitHub page 1 · rows 8–14 (b9174ce to 59ccd20).](figures/git-history/full/codex--mid-test-evaluation-20261122-p01-2.jpg)

![Figure C50. codex/mid-test-evaluation-20261122 · GitHub page 1 · rows 15–21 (5370a99 to 87fd164).](figures/git-history/full/codex--mid-test-evaluation-20261122-p01-3.jpg)

![Figure C51. codex/mid-test-evaluation-20261122 · GitHub page 1 · rows 22–28 (35d0a04 to f59ec5e).](figures/git-history/full/codex--mid-test-evaluation-20261122-p01-4.jpg)

![Figure C52. codex/mid-test-evaluation-20261122 · GitHub page 1 · rows 29–35 (75c4c52 to f32845d).](figures/git-history/full/codex--mid-test-evaluation-20261122-p01-5.jpg)

![Figure C53. codex/mid-test-evaluation-20261122 · GitHub page 2 · rows 36–42 (a867a6c to 4b2c094).](figures/git-history/full/codex--mid-test-evaluation-20261122-p02-1.jpg)

![Figure C54. codex/mid-test-evaluation-20261122 · GitHub page 2 · rows 43–49 (defbb4a to 9ef740c).](figures/git-history/full/codex--mid-test-evaluation-20261122-p02-2.jpg)

![Figure C55. codex/mid-test-evaluation-20261122 · GitHub page 2 · rows 50–56 (71ee9a5 to c9d684d).](figures/git-history/full/codex--mid-test-evaluation-20261122-p02-3.jpg)

![Figure C56. codex/mid-test-evaluation-20261122 · GitHub page 2 · rows 57–63 (6fdf934 to e24f92d).](figures/git-history/full/codex--mid-test-evaluation-20261122-p02-4.jpg)

![Figure C57. codex/mid-test-evaluation-20261122 · GitHub page 2 · rows 64–70 (49e0f60 to ce24fef).](figures/git-history/full/codex--mid-test-evaluation-20261122-p02-5.jpg)

![Figure C58. codex/mid-test-evaluation-20261122 · GitHub page 3 · row 71 (918c369).](figures/git-history/full/codex--mid-test-evaluation-20261122-p03-1.jpg)

### C.13 codex/ubuntu-chromium-sandbox · 25 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/codex/ubuntu-chromium-sandbox) · Tip `d2a1395629a6` · 1 GitHub page.

![Figure C59. codex/ubuntu-chromium-sandbox · GitHub page 1 · rows 1–7 (d2a1395 to ca74888).](figures/git-history/full/codex--ubuntu-chromium-sandbox-p01-1.jpg)

![Figure C60. codex/ubuntu-chromium-sandbox · GitHub page 1 · rows 8–14 (3fc8fbb to ff7c351).](figures/git-history/full/codex--ubuntu-chromium-sandbox-p01-2.jpg)

![Figure C61. codex/ubuntu-chromium-sandbox · GitHub page 1 · rows 15–21 (043c9d4 to 28a49bd).](figures/git-history/full/codex--ubuntu-chromium-sandbox-p01-3.jpg)

![Figure C62. codex/ubuntu-chromium-sandbox · GitHub page 1 · rows 22–25 (6f5b948 to 918c369).](figures/git-history/full/codex--ubuntu-chromium-sandbox-p01-4.jpg)

### C.14 develop · 4 commits

[GitHub commit history](https://github.com/JiongJiongJiong2/NLP/commits/develop) · Tip `6f5b948ea2c9` · 1 GitHub page.

![Figure C63. develop · GitHub page 1 · rows 1–4 (6f5b948 to 918c369).](figures/git-history/full/develop-p01-1.jpg)
