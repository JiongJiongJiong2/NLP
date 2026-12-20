# PPT、运行记录与提交材料索引

## 12 月 20 日提交说明

本组指定题为第 10 题 Campus Clinic Cost Briefing。课堂运行用时 262.326 秒，交付三项指定成果和一份事实表。题目正文与 12 月题库第 10 题的 SHA-256 相同。其余九题为选做。融合版在这九题首轮交付 5 题，提高调用上限后补跑其余 4 题，原始交付通过 84/90 项组内检查。

十题合计首轮交付 6/10，补跑 4/4，原始交付通过 93/100 项。黄同学人工修订 9 份文件后，组内复验记录为 100/100。两次检查均无教师评分。CXQ 原生黑板作为迭代对照。报告第 4.3、4.4 节和附录 C 对应最新归档。原始回执和修订清单位于提交包 `evidence/reports/final-exam-20261219/`。最终源码基于 `main` 的 `9431990`，完整 Git 截图见 [附录 C 材料](figures/git-history/full/)。

## 历史材料与运行说明

本页的单个文件名从当前目录查找，跨目录路径从提交包的 `evidence/` 目录查找。 标记为“私有仓库提交”“团队工作树运行”或“团队留存”的条目仅注明历史来源。

本页列出 He Jiongle、Chen Xiangqi、Huang Zirui、Li Yuanjian 的 Git 贡献，以及团队期中实测和现场 Final 演示的证据。期中冻结候选的身份由源码清单、配置和运行回执共同确定。提交包含五页 PPT、课堂记录、两个路由小样及期中冻结轮证据。团队另存两份历史期中压缩包。项目总览（`README.md`） · 框架路由专题（`framework-routing.md`） · 新增归档的文件校验清单（`output/final-report-sources/SHA256SUMS.txt`）

## 答辩 PPT 版本

| 文件 | 核对结果 | 最终报告可以取用的内容 |
| --- | --- | --- |
| projectPPT.pptx，5 页（`output/final-report-sources/projectPPT.pptx`） | 11 月 25 日晚项目目录内的五页版，已按原字节复制归档。第 1 页是黑板与版本化 QA，第 2 页是协作及工具，第 3 页是五项组件观察，第 4 页是学校六题，第 5 页是校医院题面。 | 用作主讲稿来源。第 5 页只有任务说明，结果见课堂记录。第 1–2 页画的是框架**内部**的调度，框架间路由另有原型及数据。 |
| 四页原稿 `projectPPT-1-codex.pptx`（团队留存）、美化版，4 页（团队留存 `projectPPT-1-codex-polished.pptx`） | 较早的四页内容覆盖架构、协作、组件、期中结果。二者同属一条编辑线，外部原稿与本地编辑用源文件哈希相同。 | 可以复用美化后的图表。课堂题面见五页版。 |
| 融合架构与期中测试，3 页（团队留存 `CXQ融合架构与期中测试.pptx`） | 第 2 页与题为 “In Class Mission Results” 的第 3 页用了相同的六个任务、表格数值、图表和来源备注。 | 这组数字只登记一次，归入 11 月 24 日期中测试。课堂栏用校医院题目的独立运行。 |

**第 3 页的五项观测有五种证据条件。** 上下文池开关来自每条件一次的合成交接，两次都过验收，模型调用 26→24。上下文压缩来自期中学校轮的 393 次压缩事件，受影响输入的本地估算由 25.40M 降到 14.01M（44.8%），费用需查账单。39.7 秒是次日学校软件轮原 QA 的整段复验耗时。连续三次截断后仍保住首个文件来自离线故障注入。一次浏览器调用中五项断言两过三败，来自个人 DeepSeek 软件原型。五项可以共同说明哪些机制已测过，效应大小各按原实验解释。上下文池（私有仓库提交 `369fbe8`） · 压缩与预算记录（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/report.md`） · 学校复验（`output/cxq-test-artifacts/runs/cxq-school-sw-20261125/report.md`） · 截断恢复（私有仓库提交 `369fbe8`） · 个人浏览器批测（团队留存运行 `cxq-personal-qa-batch-20261125`）

五页版第 5 页底部印有制作时的本地路径。同一题面已随包归档。课堂任务原文（`output/final-report-sources/campus-clinic/tasks.json`）

## 关键运行及失败记录

| 日期及条件 | 观察到的结果 | 来源 |
| --- | --- | --- |
| 11 月 22–23 日，Chen Xiangqi、Huang Zirui、Li Yuanjian 走各自入口 | 软件双题分别记录了 Chen Xiangqi 的黑板交付、Huang Zirui 的隔离脚本复测和 Li Yuanjian 的浏览器复验。新闻与基金轮还保留服务中断、上下文或角色超时、重跑和有限的质量核查。各系统的资料、工具、真人答复及预算不同。 | 软件报告及封存事件（私有仓库提交 `bea6c8e`） · 新闻与基金报告（团队留存运行 `midtest-20261123`） |
| 11 月 23–24 日，原版与融合早期对照 | 共 18 场、每条件各一次。两版均使用个人 DeepSeek 接口和相同推理设置时，原版 0/6 提交、融合版 1/6。另一次学校轮融合版为 5/6 提交、1,598 次模型调用。出现连续 283 次重读同一文件区段和稿件缩成 71 字节的故障。 | 18 场对照（私有仓库提交 `369fbe8`） · 学校 5/6 轮（私有仓库提交 `369fbe8`） |
| 11 月 24 日，学校 API 的三版候选 | 稳定性候选 1/6，增加保护与恢复的候选 4/6，认领流程候选 6/6。后两轮场景累计用时 28.90、44.93 分钟。每版一次，模型产生的计划和执行路径也变了。 | 1/6 轮（团队工作树运行 `cxq-stability-acceptance-20261124`） · 4/6 轮（团队工作树运行 `cxq-guard-recovery-acceptance-20261124`） · 6/6 轮（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/report.md`） |
| 11 月 24 日，以相同代码配置比较三种运行模式 | 学校 API 三组（原版、融合关池、融合开池）均为 0/6 提交。另一批个人 API 重测依次为 3/6、0/6、1/6，遇到服务余额中断。条件与冻结的 6/6 轮不同。 | 学校三组记录（团队工作树运行 `midtest-hkgai-six-tasks-20261124`） · 个人三组重测（团队工作树运行 `midtest-deepseek-three-arms-20261124-retest`） |
| 11 月 25 日，共享预约候选与个人六题轮 | 学校轮 3/6 提交、13 条文件记录，84.31 分钟后基金第二题进程异常退出。个人 DeepSeek 轮 5/6、53 条文件记录，85.63 分钟、1,253 次模型调用。个人轮的检测题走完流程却没有正式提交。这里均取进程启动到退出。 | 学校候选（团队工作树运行 `cxq-shared-booking-acceptance-20261125-021334`） · 个人对照（`output/cxq-test-artifacts/runs/ds1125121403/report.md`） |
| 11 月 25 日，只重测软件两题 | 学校轮 2/2 提交、5 份文件，个人批量 QA 轮 2/2 提交、31 份文件。两轮的独立检查均发现跨客户端预约冲突与仪表盘高峰问题。 | 学校复测（`output/cxq-test-artifacts/runs/cxq-school-sw-20261125/report.md`） · 个人复测（团队留存运行 `cxq-personal-qa-batch-20261125`） |
| 11 月 25 日，课堂校医院收费简报 | 四个执行身份、五段执行。主任务完成后工作区记为 `awaiting_review`，统一评分器检查项为 0。原包要求逐角色初始化，实际工作区收到整包提示后由调度员给通用 worker 分配角色，报告应保留这个实施条件。 | 题目（`output/final-report-sources/campus-clinic/tasks.json`） · 运行报告（`output/final-report-sources/campus-clinic/report.json`） · 从工作区摘取的状态和真人问答（`output/final-report-sources/campus-clinic/workspace-excerpt.json`） |

## 怎样复查系统 Agent 的实际操作

**软件修复。** 学校 11 月 25 日软件事件中，#614 是 `qa` 的浏览器观察，#655 登记缺陷，#849 是 `dev` 登记新版本。#981 是原 `qa` 重做操作看到 5/5 房间可用，#994 登记通过，#1168 是 `release` 对同一哈希的交付。宿主另外打开两个浏览器会话验证出冲突，用于评价成品。这项观察归在独立检查栏。软件原始事件（`output/cxq-test-artifacts/runs/cxq-school-sw-20261125/live/mid-test-scenario_1_software_engineering-2-1795584749911-ec4375/events.jsonl`） · 独立检查（`output/cxq-test-artifacts/runs/cxq-school-sw-20261125/independent-booking.json`）

**跨领域核查。** 学校六题轮中，新闻事件 #1251 为 `fact_checker` 登记公告核查，#1618 为 `editor` 正式交付。基金事件 #348、#350 是 `research` 的计算回执。半导体题 #2675 是 `risk` 运行浏览器的十项断言，研究员修订来源后在 #3276 重测最终文件，#3353 正式交付。报告里的“核查”和“复测”可精确到执行者、工具和产物版本。新闻事件（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/live/mid-test-scenario_2_newsroom-2-1795531143851-f1f9fb/events.jsonl`） · 基金事件（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/live/mid-test-scenario_3_securities_fund-2-1795531788681-8f9a46/events.jsonl`）

**课堂协作。** #40、#53 为 `board-dispatcher` 两次调用 `ask_human`，在用户要求用中文提问后确认面向所有新生。#66 发布分工，#184 是 `worker-a` 完成事实表，#462 是 `worker-c` 完成写作，#540、#547 是 `worker-b` 的字数工具调用，#708、#710 登记录数与来源核查，#949 是 `worker-c` 交付。三项指定产物和事实表均可按 #949 的哈希复核。事件（`output/final-report-sources/campus-clinic/events.jsonl`） · 简报（`output/final-report-sources/campus-clinic/submitted/briefing.md`） · 费用表（`output/final-report-sources/campus-clinic/submitted/fee_table.md`） · 短帖（`output/final-report-sources/campus-clinic/submitted/social_post.md`） · 事实表（`output/final-report-sources/campus-clinic/submitted/source_fact_sheet.md`）

报告 Figure 2 的原图见 `docs/final-report/figures/fusion-interface.png`。团队于 12 月 7 日在融合系统原生工作台中只读回放并截取了 11 月 25 日课堂 Final 的记录。图中央显示事件 #82–85 的分工，右栏列出交付回执 #949 中的三份指定产物和支撑事实表。

**期中历史归档。** 期中正式交付 ZIP（团队留存 `cxq-school-six-submissions.zip`）含学校 6/6 轮的 27 份正式交付文件。完整期中归档 ZIP（团队留存 `cxq-test-artifacts.zip`）还含其余三轮材料，共 472 个条目，含校验清单。此次盘点核对了解压目录清单的全部 471 项，并按学校六题交付事件复核了 27 条文件记录。框架路由的两个小样和课堂记录单列在结项材料目录（`output/final-report-sources/`），与期中归档各自对应。

## 按教师提交要求盘点

| 提交项 | 已有材料与尚缺证据 |
| --- | --- |
| 代码与四人持续贡献 | 最终报告附录 A 按成员列出 Git 历史截图、分支和代码差异。组长 He Jiongle 发起项目并负责融合机制总设计，个人工单与 QA 在 `JiongleHe`，共享测试平台在 `codex/mid-test-platform`，融合实现在 `codex/cxq-capability-fusion`。Chen Xiangqi 在 `feature/soleil/blackboard` 开发黑板与调度。Huang Zirui 在 `ZiruiHuang` 开发 Bounty 和版本复核。Li Yuanjian 在 `feature/db-467/mediator` 和 `liyuanjian` 开发与评测调解器。四张原图依次为 He Jiongle（`docs/final-report/figures/git-history/he-jiongle.png`）、Chen Xiangqi（`docs/final-report/figures/git-history/chen-xiangqi.png`）、Huang Zirui（`docs/final-report/figures/git-history/huang-zirui.png`）、Li Yuanjian（`docs/final-report/figures/git-history/li-yuanjian.png`）。固定 SHA 可核对截图及差异。报告附录 A（`course-final-report.md`） · Git 命令与输出（`docs/final-report/figures/git-history/git-log.txt`） |
| 架构、通信、隔离、外部工具 | 总览与路由专题可作为设计文档底稿。群体协作和主动提问有课堂回执。私聊、群组可见性、文件删改和外部执行权限须按最终提交的那套系统逐项对应。He Jiongle 实现了逐角色 Docker，Chen Xiangqi 实现了项目工作区隔离。私有沙箱专项中 Agent 发起 Git 请求，状态为 `pending-not-pushed`。学校要求的外部推送需要成功回执。场景协议（`docs/scenario-platform.md`） · 私有沙箱与 Git 请求（私有仓库提交 `f59ec5e`） · 融合引擎（私有仓库提交 `369fbe8`） |
| 记忆与演化 | Chen Xiangqi 的黑板框架支持角色写入私有或共享记忆并跨运行检索，依赖上下文池支持回查已发布证据。Huang Zirui 在六题记忆子集上比较 static、learned、feedback 与对照，未观察到稳定收益。报告可说明记录了什么、下游如何取用，再报告这个负结果。单次同场交接和缓存命中率各自只能说明状态传递与输入复用。协作引擎（私有仓库提交 `369fbe8`） · 记忆对照结果（私有仓库提交 `cdf9a8e`） |
| Mid / Final 完成率、耗时与失败分析 | 期中已有逐题状态、提交回执、工具与耗时。6/6 轮报告的是场景耗时之和。需要分别列任务执行终态、提交率、独立质量结论。课堂有单独题面和记录。组员确认课堂 ZIP 是本组现场 Final，包内只有一题。题面与当时运行逐字相符，任务完成 1/1、指定交付 3/3，教师质量评分尚未取得。现场题包核对（`docs/final-report/experiments/final-package/README.md`）。原要求对发题周数有两种说法，提交日期以课程通知为准。逐角色计时（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/workers.csv`） · 原始要求（`docs/teacher-project-requirements.md`） |
| 第 13 周展示 | 五页演示及课堂材料已定位。现有 PPT 未单独展示跨框架路由。撰写报告时可从路由专题取用两种执行路径及真实回执，课堂成绩留待教师记录。五页演示（`output/final-report-sources/projectPPT.pptx`） · 框架路由专题（`framework-routing.md`） |

默认离线 demo、宿主抽查和教师任务中的 Agent 操作均按来源登记。本次盘点没有新发起教师任务。
