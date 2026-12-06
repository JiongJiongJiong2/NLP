# A Fusion Framework for Multi-Agent Collaboration and Versioned Review

He Jiongle (21321732) · Chen Xiangqi (________) · Huang Zirui (21313436) · Li Yuanjian (21324552)

Natural Language Processing · Course Project

Test Results and Performance Report · 7 December 2026

## Abstract

We built a fusion framework that assigns work to specialist agents and ties review, repair and retesting to a specific artifact version. On the midterm it delivered six of six assigned tasks in the original run and four of six in a fresh-workspace repeat. The three scenario durations totaled 44 min 56 s and 43 min 29 s, respectively. In the classroom final, the team clarified its audience with the requester and delivered all three required products for its one assigned task in 262.3 s from planning to receipt. Inspection of the delivered work exposed a double-booking defect across browser sessions. Event traces showed that agents read eight of twelve first-stage files during the next task. Five paired handoffs succeeded with the optional context index both enabled and disabled. The course results measure delivery and observed behavior. Instructor quality grades were unavailable.

## 1. Project and evaluation questions

In the software midterm, the same four roles built a booking application and then added a dashboard for its records. The second task required the agents to recover the first delivery and its data conventions. When the dashboard reported a peak on a day with only cancellations, the team also had to identify who should repair the file and who should verify the revised version. These questions shaped the fusion framework’s task board, persistent workspace and version-specific review procedure. The newsroom and simulated fund test the same handoff problem through source claims and numerical assumptions. We ask whether the selected team delivers, whether its checks catch defects on the delivered version, and whether information retained during one step helps on the next.

Two precedents inform our evaluation. SWE-bench credits a patch when the issue-specific and designated regression tests pass [1]. τ-bench checks the final database state and required information conveyed to the user, and measures reliability across repeated trials [2]. Our records support similarly concrete checks for particular behaviors. The course tasks span software, writing, and research, and have no supplied common correctness rubric. We therefore report the scope and author of each check alongside execution counts. Appendix B reports the routing experiment on synthetic tasks and the proposed extension to a cluster of specialist teams.

## 2. The team fusion framework

He Jiongle initiated the project, designed the overall collaboration mechanism, built the shared execution platform and led integration of the framework used in the final demonstration. Chen Xiangqi developed its blackboard and dispatcher for assigning dependent tasks and recording handoffs. The fusion implementation adapted Huang Zirui’s numerical verification and issue–retest procedures and Li Yuanjian’s approach to browser-based testing. Figure 1 follows a task from dispatch to delivery.

The shared TypeScript platform pins the Pi Agent and Pi AI packages at version `0.57.1`. It provides the model runtime, task and result interfaces, budget and time accounting, and versioned events. A task start, tool invocation, artifact write, and final delivery can be traced to the same run. The common runner includes single-agent and round-robin baselines. A separate scenario runner releases prompts in order, retains the team’s visible history and workspace between stages, and snapshots each stage’s files. The four member systems share this foundation and make different decisions about delegation and review.

![Figure 1. The fusion system’s execution and review pipeline, reproduced from slides 2 and 3 of the team presentation.](figures/course-pipeline.png)

The framework gives each task an owner, publishes the artifacts needed by the next role, and records what each tool actually observed. Browser checks retain the page and loaded resources. The calculation tool accepts named inputs and sources, so a reviewer can distinguish an arithmetic error from a questionable assumption. Section 2.2 follows one published file through review, repair and delivery.

### 2.1 Member contributions and integration

He Jiongle built the shared runtime and work-order system. Each role worked in a private Docker workspace. An author published a version, a reviewer tested that version, and a work order identified who could repair or approve the result. In the controlled `repair-v3` exercise, the QA agent found seven failures in 14 checks on version A. After the developer repaired it, the same QA agent passed all 14 checks on version B. The Git delivery request reached the local pending queue. In the earlier work-order midterm run, none of the 24 work orders received peer acceptance. The three scenarios ran in parallel for 832.394 seconds.

Chen Xiangqi developed the shared task board and dispatcher. The board records dependencies, claims, requests for human input and file handoffs. The native blackboard run completed five of six stages on 22 November, with all six awaiting quality review. On 25 November, revision `aabf566` completed three of six stages in 34 min 51 s, including 8 min 05 s waiting for human replies. The team adopted the board and dispatcher as the coordination layer of the fusion framework.

Huang Zirui developed the Bounty workflow. The task owner delegated production and requested an independent review before freezing a manifest of accepted files. Six midterm products passed the project's review after task-specific revisions and resumed runs. The semiconductor presentation also received a correction outside the team run. These records establish the status of six end products, each with its own revision history. They do not give a single elapsed time for completing the six tasks.

Li Yuanjian developed the Mediator workflow and browser-based checks. Agents proceeded directly when they agreed and could refer disagreements to the responsible role. Using fixed sources and previously supplied clarifications, the `suite-GiGPP5` run submitted six products and passed six project reviews in 43 model calls. All eight decisions were unanimous, so this run did not exercise mediation. A later run submitted four of six products.

The member runs used different review rules and tools. We use them to trace the origins of the integrated design. Sections 3–6 evaluate the fusion framework on the instructor's assignments. Appendix A gives each member's branch and commit history.

Figure 2 shows the classroom team’s division of work. One worker assembled the evidence from the four mock sources, another drafted the products, and a third checked them before delivery.

![Figure 2. Read-only replay of the 25 November Campus Clinic run, opened in the fusion workspace on 7 December. The left panel lists the agents. The center shows the dispatcher assigning work at events 82–85. The right panel lists the three requested products and the supporting fact sheet recorded in delivery receipt 949.](figures/fusion-interface.png)

### 2.2 Traceability and reproducible verification

The fusion framework links the task, the agent and tool invocation, the resulting observation and the exact bytes reviewed. A finding carries its own identifier and points to the original file and check. The author records a repair against that finding. The original reviewer can then repeat the interaction on the revised file. At delivery, the release agent records the file path, size and SHA-256 digest. A reader can work backwards from that receipt to establish which check ran on the submitted version.

![Figure 3. Trace of finding `review-1` on `index.html` during the 25 November software retest. Numbers are event sequence IDs within one run. The lower brackets show which events refer to the original and repaired file, identified by SHA-256 prefixes.](figures/versioned-review-trace.png)

In Figure 3 the reviewer cleared the date and entered 2 December. The page still displayed “Please choose a date.” The developer changed the condition that controlled the refresh. The same reviewer repeated the action and checked for “5 of 5 rooms free” in the 09:00–10:00 slot. To verify the chain offline, locate `submitted/task-1/1168/index.html` in the archive manifest, calculate its SHA-256, and compare it with the browser receipt at #981 and the delivery at #1168 in the software event stream ending in `ec4375`. All three identify the same file. This check covers the date refresh. A separate two-browser test on the same delivery still reproduced double booking.

## 3. Evaluation protocol and metrics

**Test material.** Each midterm scenario has four instructor-specified roles and two sequential tasks. A fresh workspace starts each scenario. The software pair explicitly depends on the first application and its records. The newsroom and fund pairs retain their teams and context. We treat the six prompts as six assigned tasks nested in three scenarios. Our assigned in-class final was *Task Package 10: Campus Clinic Cost Briefing*. The instructor ZIP contains one task, four supplied mock sources within the task materials, and three requested written deliverables. Concatenating its README, role instructions and task in order reproduces the exact classroom input (SHA-256 prefix `95317f44`). We count that classroom run once in the final-test denominator.

**Candidate and conditions.** The primary midterm result is the 24 November school HKGAI run of the team’s frozen fusion framework with its claim-first scheduling rule. Its manifest covers 116 source files (manifest SHA-256 prefix `1e605707`). All three scenarios requested model `t2_hkgai-v3_fp8_1m_e7`, temperature 0, a configured local context window of 32,768, a maximum output of 16,384 tokens and a 600 s limit per worker execution. The shared context pool, checkpoints, progress guard and reasoning-output guard were enabled. The runner recorded logical model calls without a count quota. Seven midterm clarification requests remained pending. The classroom run used the same requested school model and received two actual replies.

**Completion.** We count a top-level execution when the runtime records a successful terminal task. We separately count a submission when the designated role emits a delivery receipt for archived files. For subtasks, the denominator is the set of steps assigned on the board for that run. A broader diagnostic counts *all* started role executions, including planning, finalization, and dynamically scheduled repairs or rechecks. A platform-generated plan can be incomplete even when all its steps finish. For product quality, we report the particular requirements tested, the artifact version, and whether the evidence came from a system agent or a subsequent independent audit. The generic evaluator graded zero items in the primary runs. The headline rates therefore describe task delivery. We identify the source and scope of each quality check.

**Execution time.** For an assigned task, we use its first board planning event as the recorded start and its delivery receipt as the endpoint. A task without a receipt has no time to delivery. For a test run, we report both the sum of the scenario durations and the wall-clock span from the first start to the last close. These durations include waiting and final bookkeeping. Model and tool counts cover logical calls and agent tool starts during production. Later audits are accounted for separately.

The December experiments used **1,099 school-model HTTP attempts** out of 2,000, including failures. The midterm repeat used 500, clinic production and review 299, paired memory tests 176, and routed execution 124. The 36-case selector diagnostic and archive audits made no model calls.

**Archived materials.** The submission includes the Week 13 slides, classroom outputs, event traces and an SHA-256 manifest. Under `docs/final-report/experiments/`, `final-package/verification.json` matches the released package to the classroom input and files. The later reviews are in `final-retest/results.json`. For the paired memory experiment, `context-pool/summary-hkgai-20261207.json` gives the result for each condition and the adjacent evidence archive contains the reviewer’s tool calls.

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

On 7 December we ran the same 116-file candidate on the original six tasks, starting each scenario in an empty workspace. Both stages within a scenario ran in order. We ran the three scenarios concurrently, and the task wrapper supplied the current date. We preserved the original runtime settings and added an external ceiling of 300 physical school requests per scenario. All 500 requests received HTTP 200, and no ceiling was reached. Test dates, changing web content and service load limit timing comparisons. The submission’s `docs/final-report/experiments/` directory contains the original audit in `run-audit/results.json` and repeat results and raw traces in `midterm-repeat/`.

Table 2. Midterm completion and runtime for the same frozen candidate. A scenario is complete when both assigned tasks reach delivery. The original scenarios ran in sequence and the repeat scenarios ran concurrently.

| Metric | 24 November original | 7 December repeat |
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

### 4.3 In-class final · Campus Clinic Cost Briefing

We demonstrated the team’s integrated fusion framework on the Campus Clinic task. The team had to produce a 400–500-word briefing, a fee table and an 80–120-word social post from four mock sources. A 2023 FAQ called visits free, while the 2026–27 fee list specified consultation charges. The dispatcher used `ask_human` twice and confirmed that the intended audience was all new students. Worker A prepared the fact sheet, worker C drafted the products, and worker B checked the sources and called `text_stats`. Recounting the submitted files gives 447 words for the briefing and 98 for the post. The later review entry (#708) cites a calculation that reused these counts.

At #949, worker C submitted the three requested products and a supporting fact sheet. Task delivery was **1/1 (100%)**, with **3/3 planned steps completed (100%)** and required-file coverage **3/3**. All five role executions finished. Planning to receipt took **262.326 s**. The full run lasted **262.405 s**, including human replies and final bookkeeping. The workspace remained `awaiting_review`. The receipt identifies the archived briefing by hash and reconciles the team’s downloads, which included two copies of the same post. The event log and submitted files are under `output/final-report-sources/campus-clinic/`.

Table 3. Three production runs on the same clinic assignment. Time is the full runner duration. The last column gives a separate retrospective project review of the original delivery from each run. The instructor’s quality grade is unavailable.

| Production condition | Time (s) | Calls, model / tool | Words, brief / post | Delivery format | Reviewed criteria |
| --- | ---: | ---: | ---: | --- | --- |
| Classroom, 25 Nov | 262.405 | 58 / 84 | 447 / 98 | 3 required files + fact sheet | 10 passed |
| Whole-package repeat | 200.658 | 43 / 59 | 419 / 97 | 3 products in 1 file | 9 passed, 1 partial |
| Separate-role repeat | 271.354 | 58 / 91 | 494 / 105 | 3 required files + 2 supporting files | 10 passed |

**Retrospective checks.** We froze ten project criteria covering the products, word ranges, source restrictions, fees, insurance, conflicting advice and unresolved costs. A fresh reviewer used `text_stats` and `artifact_check` on the unchanged onsite files and passed all ten at #345 (117.566 s, 19 model and 37 tool calls). The reviewer used the same system and model as the classroom team, so the two judgments can share errors.

The classroom dispatcher assigned work from the whole package. To follow the instructor’s separate-role protocol, the December reproduction gave each role its own prompt and released only the task body. The chief editor could subsequently see the other role descriptions through the board. No agent requested human input. The fact-checker flagged an unsupported access date and a briefing that depended on the disclaimer to meet its word minimum. The editor revised the files, the fact-checker retested them, and the editor submitted three requested products and two supporting files. A fresh reviewer counted the final texts and passed all ten criteria at #455.

The whole-package reproduction used a different format, placing all three products in separately usable sections of one file as allowed by the rubric. An initial review passed all ten criteria. On comparing the products, we found that the briefing left part-time insurance status open, but the post excluded both part-time and exchange students. The source explicitly excluded only exchange students. A fresh reviewer session, prompted to compare those passages, rated C06 partial at #366 and left the other nine criteria as passes. This error occurred in the December post.

In a fresh repair workspace, the original writer role (`worker-c`) changed one line. The post grew to 115 words and the briefing stayed at 419. After a recheck, the new receipt (#494) identified `cb30d9f5…`, replacing the originally delivered `febe465f…`. A separate audit passed those revised bytes on all ten criteria (#324). The whole-package row in Table 3 retains the verdict on its first delivery.

## 5. How agent memory evolved during testing

Each role execution starts a fresh Pi agent. Workspace storage preserves inputs, task results and explicit notes. Shared notes are visible to the team, and private notes are visible to their owner in that workspace. A separate context pool indexes public handoffs within a run and limits retrieval to the task and its dependencies. Provider caching reuses prompt input and runtime compression shortens older context. Neither changes model weights.

The three closing midterm snapshots held **35 entries**. Six were task inputs, 26 were results and three were shared notes. Agents called `memory_search` 13 times and `memory_write` three times. Software agents wrote two notes and finance wrote one. Newsroom agents searched five times and exchanged source records through the context pool without writing a note.

In the booking task, the release agent recorded the application version and the separation of booking records across browsers (#988). The dashboard lead later called `memory_search` (#1179), but the trace omits the returned content. A direct read by the developer at #1327 matched the 19,649-byte first delivery by hash. A later note identified dashboard revision `9920076f…` (#2117). After repair, the final receipt identified `49c46851…` (#3854). Checking the earlier note alone would have tested an obsolete version.

Successful second-stage reads matched first-stage delivery hashes for **8/12 files** (software 3/3, news 1/5, finance 4/4), sometimes through a partial read. All four finance files carried over unchanged into a submission for a different product. The midterm run had no matched condition with explicit memory disabled.

The classroom Final shows how new information moved between roles. The dispatcher published the requester’s language and audience replies to the run’s context pool (#41, #54). Worker A retrieved both entries (#114–115) before producing the fact sheet. The run recorded two durable-memory searches and no explicit memory writes. It demonstrates same-task reuse of human feedback. There was no later classroom task on which to measure learning.

Huang Zirui separately tested role procedures derived from six development results on a six-task memory subset with two repetitions. Static, learned and feedback conditions passed 7/12, 6/12 and 7/12 respectively, providing no observed gain from the learned procedure on that subset. In an initial synthetic handoff, both context-pool settings recovered the ticket and cutoff.

On 7 December we ran five more matched pairs using the frozen engine and school model, alternating which setting ran first. Each pair started from clean workspaces with identical inputs and retained the board, files and durable memory. The intake agent obtained a ticket code and deadline from a scripted requester. Both values had to appear in the reviewer’s answer and file, whose hash was independently checked against the receipt.

Table 4. Five matched handoffs per condition. Model and tool calls are totals. Elapsed time is the mean per run.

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

The midterm tasks were available during development, and the two frozen-candidate runs produced different delivery rates. Two runs give little information about long-run reliability. The classroom final covered one assigned package. Member implementations differed in tool permissions, review rules, human availability and time limits, which prevents a ranking from their native runs.

## 7. Conclusion

The fusion framework delivered all three required clinic products and completed every planned classroom step. The midterm repeat exposed two cases where a failed prerequisite prevented delivery. Versioned receipts let us establish which repairs the reviewer retested and inspect which requirements the delivered files still violated. Agents reused files and human feedback across handoffs. Whether this reuse improves completion on unseen tasks remains open.

## Appendix A. Individual contributions and Git history

Figures A1–A4 reproduce Git terminal histories for each member. The archive directory `docs/final-report/figures/git-history/` includes the original captures and `git-log.txt`, with branch tips, complete commit identifiers, commands and their output.

### A.1 He Jiongle · Team lead, fusion design and private QA

He Jiongle (Git author `RockyHo`) led the shared platform and fusion design. On `JiongleHe`, commits `49e0f60`, `f59ec5e` and `ea7a940` trace the work-order adapter, private QA and scoped peer review. He also created the Pi foundation (`918c369`), built the two-stage runner on `codex/mid-test-platform` (`9833d6d`), and integrated recovery and context evidence into the fusion branch (`369fbe8`).

![Figure A1. Selected commits by He Jiongle on the shared platform, work orders and private QA.](figures/git-history/he-jiongle.png)

### A.2 Chen Xiangqi · Blackboard

Chen Xiangqi (Git author `Soleilc05`) developed the task board on `feature/soleil/blackboard`. The 7 November blackboard (`28a49bd`) was followed by the dispatcher (`c79b94b`), persistent memory and human feedback (`5a0b52b`), and workspace isolation with revised completion handling (`aabf566`).

![Figure A2. Chen Xiangqi’s native blackboard development history.](figures/git-history/chen-xiangqi.png)

### A.3 Huang Zirui · Bounty

Huang Zirui (Git author `Zirui Huang`) implemented isolated JavaScript execution and private workspaces on `ZiruiHuang` (`45e51a6`). Later commits tied review to artifact versions (`189c7a0`), introduced fixed-role workflows (`dbbe202`), and archived the course runner and six reviewed midterm products (`cdf9a8e`).

![Figure A3. Selected commits by Huang Zirui on the Bounty branch.](figures/git-history/huang-zirui.png)

### A.4 Li Yuanjian · Mediator

Li Yuanjian used the Git names `db-467` and `YuanJian_LEE`. The `feature/db-467/mediator` branch records the mediation committee (`8383fa1`) and independent opening statements (`18e0255`). On `liyuanjian`, later commits refined role handoffs (`766f642`) and tested dispute-triggered repair against recorded disagreements (`11120d2`).

![Figure A4. Li Yuanjian’s mediation history across the prototype and evaluation branches.](figures/git-history/li-yuanjian.png)

## Appendix B. Cross-framework routing experiment

### B.1 Prototype and observed results

The prototype router chooses a collaboration system for a scenario. Its dispatcher then assigns agents. At the first stage, the router filters the catalog using the caller’s required tools. With no eligible team it abstains. With one it selects that team. With several it chooses the unique positive cue match with the highest count, using an eligible fallback or abstaining if there is no winner. The adapter retains that first decision, including a failed start, when the second prompt arrives.

The real-model pilot assigned an entire two-stage scenario to one owner. Delegating a single work item across frameworks was tested separately with deterministic handlers in one process. In that example, `ledger` either summed `[4, 0, 7]` itself or passed the calculation to `audit`, which returned 11 for the same input hash. The work order and reply totaled 132 bytes and made no model calls. The instructor tests used the preselected fusion framework.

**Can the router follow the current instruction?** We froze 36 synthetic requests before running the original selector, with 18 in each of Chinese and English. The prescribed actions were evenly split between ledger, audit and abstention. On the same cases, always selecting ledger matched 12/36 (33.3%), a capability filter with an eligible fallback matched 22/36 (61.1%), and the full rule matched 23/36 (63.9%). Adding text cues corrected two decisions and introduced one error. All eight hard-capability cases passed. A request saying “不用复算” (“do not recalculate”) still activated the audit cue. All six explicit deferrals were dispatched despite their intended abstention. The cases were constructed with knowledge of the rule and diagnose its behavior on these instructions. The frequencies reflect the deliberately balanced sample. The case-level decisions are archived in `experiments/routing/results.json` beside the report source.

**What happens after selection?** We connected the same scenario router to two executable systems, the platform's four-role reference team and He Jiongle’s V1 work-order team. We froze the first-stage route and exact JSON acceptance criteria before either system saw the outcomes. A museum catalog task selected the reference team. A parcel reconciliation task selected the work-order team. Each system ran each task from a clean workspace, with identical roles and a 45-call cap per session. Each second stage required the original file to survive unchanged. We recorded four real HKGAI sessions (124 model requests, 177 agent tool calls). In both routed sessions one owner was constructed and retained across both stages.

Table 5. Cross-framework selection on two synthetic tasks. All policies are evaluated from the same four recorded sessions.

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
