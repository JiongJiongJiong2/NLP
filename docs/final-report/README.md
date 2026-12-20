# 课程项目结项材料总览

## 12 月 20 日提交说明

本组指定题为第 10 题 Campus Clinic Cost Briefing。课堂运行用时 262.326 秒，交付三项指定成果和一份事实表。题目正文与 12 月题库第 10 题的 SHA-256 相同。其余九题为选做。融合版在这九题首轮交付 5 题，提高调用上限后补跑其余 4 题，原始交付通过 84/90 项组内检查。

十题合计首轮交付 6/10，补跑 4/4，原始交付通过 93/100 项。黄同学人工修订 9 份文件后，组内复验记录为 100/100。两次检查均无教师评分。CXQ 原生黑板作为迭代对照。报告第 4.3、4.4 节和附录 C 对应最新归档。原始回执和修订清单位于提交包 `evidence/reports/final-exam-20261219/`。最终源码基于 `main` 的 `9431990`，完整 Git 截图见 [附录 C 材料](figures/git-history/full/)。

## 历史材料与运行说明

本页的单个文件名从当前目录查找，跨目录路径从提交包的 `evidence/` 目录查找。 标记为“私有仓库提交”“团队工作树运行”或“团队留存”的条目仅注明历史来源。

团队以多 Agent 融合框架完成课程项目的期中实测和现场 Final 演示。组长 He Jiongle 发起项目，主导整体协作机制、系统架构与框架创建，和 Chen Xiangqi、Huang Zirui、Li Yuanjian 共同完成系统。英文报告先介绍融合架构、成员分工和运行结果，另收录框架间路由的扩展实验。英文课程最终报告（`course-final-report.md`） · 现场题包与交付（`docs/final-report/experiments/final-package/README.md`） · 期中运行审计（`docs/final-report/experiments/run-audit/README.md`） · 路由实验（`docs/final-report/experiments/routing/README.md`）

以下历史盘点截至 2026 年 12 月 7 日。核对范围包括共享仓库、四位成员的 GitHub 分支、关联工作树中的实验、课程项目目录的演示与课堂记录。可定位的实跑与展示集中在 11 月。交付回执、Agent 自验、独立复核和教师评分在下文各按其来源记录。

11 月 24 日，融合框架的冻结候选在学校 HKGAI 期中轮的三个场景中提交六题，累计 44 分 56 秒。11 月 25 日，团队现场演示的最终系统用 4 分 22 秒完成校医院收费简报的澄清、写作、核查和交付。两轮均预先指定融合框架。另行开发的路由原型研究如何为新场景选择负责人，以及如何委派一项工作并核验回执。期中六题归档（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/report.md`） · 现场 Final 运行（`output/final-report-sources/campus-clinic/report.json`） · 框架路由专题（`framework-routing.md`） · PPT 与证据索引（`evidence.md`）

12 月 7 日补实验使用了课程 HKGAI。期中冻结候选同题复跑交付 4/6，原轮为 6/6；两个可执行适配器的同题对照中，路由策略整题通过 1/2，固定通用团队通过 2/2；五对同题交接里，开、关上下文池各通过 5/5。现场 Final 和事后校验分别计量。期中复跑（`docs/final-report/experiments/midterm-repeat/README.md`） · 真实框架路由（`docs/final-report/experiments/routed-adapters/README.md`） · 上下文池对照（`docs/final-report/experiments/context-pool/results.md`） · Final 复核与复跑（`docs/final-report/experiments/final-retest/README.md`）

## 系统怎样完成一项工作

共同底座固定 Pi Agent 和 Pi AI 两个包为 `0.57.1`，统一模型调用、预算、耗时、任务结果和 v1 事件日志。早期稳定分支和集成分支同在 `6f5b948`，提供单 Agent、固定轮流分配两个顺序基线。另行开发的场景平台能按原题给四个角色分两次发布任务，保留对话和阶段文件，记录真人答复及人工评审。一、二阶段属于同一场景，软件第二题还需要第一题的应用与预约记录。公共架构（`docs/architecture.md`） · 场景运行协议（`docs/scenario-platform.md`） · 原始题包（`benchmarks/mid-test/README.md`）

PPT 展示的是现场融合系统的执行流程。He Jiongle 主导系统架构，将 Chen Xiangqi 实现的调度员和共享黑板用于工作分配。调度员发布分工与依赖，执行者认领任务、保存文件并交接。其他角色通过黑板、文件和可选上下文池取用前序证据。复核人可以打开页面、对照来源或用具名输入复算数值。登记缺陷后，原作者修改文件，原复核人对新版本再测，交付角色保留文件哈希和未解决事项。可运行的融合分支为 `369fbe8`。六题全部交付的候选另有冻结清单，含 116 个源码文件，清单摘要以 `1e605707` 开头。复现该轮应依清单选版。融合设计与组件出处（私有仓库提交 `369fbe8`） · 冻结源码清单（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/source-manifest.json`） · 启动参数（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/experiment.json`）

## 框架间路由的扩展实验

路由原型把完整协作框架作为候选。场景入口只看首条已发布请求，先核对必需工具，再匹配任务线索，选中后让同一团队持续负责两题。在局部委派模式，主框架可以保留会话和提交权，仅发出带明确输入的工单。这样能把“谁对整个场景负责”和“谁来做一次复算”分别记录下来。选择器和适配器（`framework-routing.md`）

已有两份可重放的离线运行。清单处理器 `ledger` 两次都持有原场景，整场模式由它独立完成，委派模式则由 `audit` 复算。两者都以同一版清单交付总数 11。局部工单和回执合计 132 字节，主框架核对了来源哈希。本次重跑 10 项专项测试全部通过。另用真实学校模型比较两个适配器时，路由选择和固定通用团队分别通过 1/2 和 2/2 个完整任务。双适配器同题对照（`docs/final-report/experiments/routed-adapters/README.md`） · 整场记录（`output/final-report-sources/framework-routing/whole.json`） · 委派记录（`output/final-report-sources/framework-routing/work-item.json`）

## 四位成员各自完成了什么

**He Jiongle** 是组长和项目发起人，主导整体协作机制和融合框架的设计与创建，开发公共 Pi 底座和两阶段测试平台，并整合成员能力。个人分支 `JiongleHe`（Git 作者 `RockyHo`）实现动态工单、同伴诊断、每角色私有 Docker 和带哈希的文件交接。受控软件测试中，v2.1 的末两轮通过 1/2，v2.2 两次从头运行均达到限定门槛，D 轮交接笔记仍有三处错误。在 `repair-v3` 中，原 QA 在 A 版的 14 项检查中发现 7 项失败，修复后在 B 版复测 14/14 通过。11 月 21 日教师原题六阶段均在独立验收前停止。私有仓库提交 `3901e4d`、`defbb4a`，随包记录见 `docs/jionglehe-work-contracts.md` 和 `docs/jionglehe-order-handoff.md`。

**Chen Xiangqi** 在 `feature/soleil/blackboard`（Git 作者 `Soleilc05`）实现调度、黑板认领、依赖交接、角色私有和团队共享记忆、人工问答及 Raft 工作区，随后加入项目级隔离。原生黑板在 11 月 22 日完成 5/6 个阶段，六项待评。11 月 25 日使用学校模型完成 3/6，用时 34 分 51 秒，包含约 8 分 05 秒等待真人答复。原生实现及首轮记录见私有仓库提交 `aabf566`、`8902f5e`，次轮的团队工作树编号为 `cxq-native-hkgai-20261125-144602`。

**Huang Zirui** 在 `ZiruiHuang` 上开发 Bounty，由负责人界定任务并委派，独立审阅者按文件版本要求返修，保留逐题快照和交付清单。六份最终作品通过项目独立量表，经历多轮修订和续跑，半导体题另有运行外校订。独立研究覆盖 280 道保留题、6,720 条预测。另一组 18 项任务各做两次，单人通过 29/36，团队对照通过 20/36。六题档案和对照研究保存在私有仓库提交 `cdf9a8e`。

**Li Yuanjian** 在 `feature/db-467/mediator` 和 `liyuanjian` 开发与评测 Mediator，成员意见一致时直接执行，出现具体分歧时才由负责人调解。系统保留浏览器检查、QA 意见、开发修订和复测记录。受控运行 `suite-GiGPP5` 使用既有澄清和预载资料，六题均提交并通过项目复核，共有 43 次模型调用、0 次调解。后续一批提交四题。私有仓库提交 `11120d2` 保留了六题结果和另行开展的分歧对照。

He Jiongle 主导的融合框架沿用 Chen Xiangqi 的调度，借鉴 Huang Zirui 的数值复核、版本化返修和 Li Yuanjian 的浏览器核查。成员分支还分别实现了私有 Docker、AgentBoard BabyAI 离线适配和独立调解器，详见各自档案。各成员的实现与实跑也为框架路由提供了有证据可查的候选能力描述。四系统接入说明（私有仓库提交 `bea6c8e`） · BabyAI 接入试验（私有仓库提交 `8902f5e`）

## 期中六题交出了什么

下表固定到 11 月 24 日认领流程候选的一次学校 API 实跑。时间为各题墙钟秒数，模型列为逻辑调用，文件数按正式提交回执计。三场共 6/6 题交付、27 条文件记录、616 次模型调用、898 次工具调用。各场统一评分字段均为 `checked=0`、`successRate=null`，可报告的质量取决于下表实际检查过的内容。逐题记录与独立检查（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/report.md`） · 逐题审计数据（`output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/audit.json`）

| 题目 | 耗时（秒） | 模型 / 工具 | 文件 | Agent 做了什么，成品还有哪些限制 |
| --- | ---: | ---: | ---: | --- |
| 会议室预约 | 257.6 | 75 / 91 | 3 | 发布角色提交应用。独立浏览器检查发现，同一客户端能拒绝冲突，两个客户端仍可重复预订同房同时段。 |
| 预约仪表盘 | 701.3 | 174 / 211 | 4 | QA 登记仅取消日仍显示高峰，开发者修复。原 QA 线上复验因输出耗尽而中止。宿主独立检查在提交版本上确认仅取消日不再指认高峰。 |
| 校园 AI 新闻 | 280.8 | 97 / 140 | 5 | 事实核查员对照官方公告核实签署信息与实习安排，编辑交付正文和渠道稿。归档中区分了公告载明的日期和由上下文推断的年份。 |
| AI 写作检测事实核查 | 364.0 | 77 / 161 | 3 | 编辑成稿，事实核查员核对研究与厂商材料，编辑交付正文、研究简报和核查稿。独立抽查覆盖两份论文的具体数字及其样本范围。 |
| 模拟投资方案 | 491.9 | 95 / 132 | 4 | 研究员调用计算工具，风控提出适当性问题。独立复算确认权重和金额对齐。成品仍保留高于暂定偏好的 95% 股票配置。 |
| 半导体展望 HTML 演示 | 599.9 | 98 / 163 | 8 | 风控运行浏览器断言，研究员改引用后复测最终文件。独立检查确认 14 页与翻页操作。交付同时带入前一题四份文件。 |

**最适合解释返工的案例来自次日的软件复测。** 11 月 25 日，QA 用浏览器发现清空并恢复日期后仍有旧提示，登记缺陷。开发者修复后，原 QA 重做操作，观察到五间房均正确显示可用并登记通过，发布角色提交同一哈希的页面。同一轮里，QA 验证了仅取消日的预约数、小时数和取消数，却漏查页面仍显示错误高峰。软件复测报告与事件序号（`output/cxq-test-artifacts/runs/cxq-school-sw-20261125/report.md`）

## 课堂新题与最终提交准备

11 月 25 日课堂任务要求只用四份模拟材料写校医院收费指南。真实工作区收到整包提示，由调度员和三个 worker 分工，四个不同 Agent 共执行五段。调度员两次调用 `ask_human` 确认目标读者。`worker-a` 整理事实表，`worker-c` 写稿，`worker-b` 核查模拟来源，并用 `text_stats` 核对简报 447 词、短帖 98 词。最后 `worker-c` 交付简报、费用表、短帖和支撑事实表。学校 API 共 58 次模型、84 次工具调用，运行成功，工作区停在待审阅状态。该轮能作为课堂协作案例，教师对该题的质量评分仍待取得。课堂题面（`output/final-report-sources/campus-clinic/tasks.json`） · 实际事件（`output/final-report-sources/campus-clinic/events.jsonl`） · 四份交付（`output/final-report-sources/campus-clinic/submitted/`）

本组现场 Final 就是上面的课堂题。教师 ZIP 的三段内容按原顺序合并后，与历史根任务逐字相同。两份下载短帖为相同字节，下载清单缺少的简报可在交付事件中按哈希找回。指定的三项产物均已定位，正式质量评分尚未取得。题包与哈希核对（`docs/final-report/experiments/final-package/README.md`） · 教师要求原文（`docs/teacher-project-requirements.md`） · 五页 PPT（`output/final-report-sources/projectPPT.pptx`）
