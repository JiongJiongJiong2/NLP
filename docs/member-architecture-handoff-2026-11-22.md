# 四套 Agent 系统对照与 JiongleHe 接入指南

2026 年 11 月 22 日 · 依据当天从 GitHub 更新的成员分支和可查运行记录

**JiongleHe 最值得保留的是按版本取证的 QA 交接。** 其他系统可以继续使用自己的派单、生产和审阅流程。需要证明「QA 实际测了哪个版本、发现什么、谁修了、修完后测了什么」时，可以沿用这里的发布清单、私有沙箱导入和工具收据。这个机制在受控开发任务里真实发生过，老师原版六项在最新整轮仍是 0/6。[真实 QA 专项](jionglehe-private-qa-live.md) · [原版整轮结果](jionglehe-order-handoff.md)

## 1. 四个分支各解决什么问题

| 成员与查阅快照 | 协作机制 | 能借鉴的部分 | 已查到的六题证据 |
| --- | --- | --- | --- |
| **HZR · ZiruiHuang** · `cdf9a8e` | Owner 定范围和确认分工，生产角色与集成角色写各自的产物，Reviewer 检查、提出具体修订并复验，Owner 对审核过的文件交付。 | **最终交付如何交代清楚。** 一题一套快照、提交清单、交接历史、复核和下载包。集成者改过哪些文件可以追查，原检查在文件哈希相同的情况下可复用。 | 六份逐题最终交付均有项目独立复核 `passed`，包含修订和续跑。六份报告均用 HKGAI，资料截止日为 11 月 17 日。[六题归档](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/README.md) |
| **LYJ · liyuanjian** · `09aa3fd` | 老师指定的负责人负责协调，并在成员有具体分歧时兼任 Mediator。普通问题由原角色直接返修。 | **遇到分歧怎样有效返工。** 保留双方立场，只在确有冲突时调解。软件 QA 一次挑一个可复现的问题，开发返修后复测整组，检查已通过的功能有没有退步。 | HKGAI 完整套件 `suite-duCIfO` 六题均提交、五题通过项目独立复核。校园新闻在 `suite-H1rHIL` 单独返修后累计六题通过。该轮复用了过去的实际澄清和来源资料。[六题复核](https://github.com/JiongJiongJiong2/NLP/blob/09aa3fde8bca0886b207fac407f3b774f5ebfd12/docs/members/mediator/six-task-r8-2026-11-21/results.md) |
| **Soleil · feature/soleil/blackboard** · `8902f5e` | Dispatcher 把任务、执行人和依赖发布到共享黑板。被派成员确认适配度、认领并交接。通用 CLI、网页和期中适配器共用协作引擎。 | **让协调过程看得见。** 分工、认领、阻塞、待答问题和交接在同一处可查；已确认的分工可直接复用。工作区还保留显式共享与角色私有记忆。 | 最新平台汇总是 HKGAI、三场景各一个会话。五个阶段标为 `completed`，软件第一阶段 `failed`，六项质量栏均为 `unreviewed`。较早报告另记录经恢复后六题各取得执行成功。[最新六阶段汇总](https://github.com/JiongJiongJiong2/NLP/blob/8902f5e826fa3c392efad8735d8789c9d007c500/reports/soleil/platform-task-report-20261122.json) · [历史试跑](https://github.com/JiongJiongJiong2/NLP/blob/8902f5e826fa3c392efad8735d8789c9d007c500/docs/mid-test-report.md) |
| **JiongleHe** · `bcf899c`，实测代码 `ea7a940` | 动态工单、角色私有 Docker 沙箱、显式发布和按版本导入。以当前工单和实际工具收据约束审阅、定点补验和 Git 交付。 | **能证明谁对哪个版本做了什么。** 可回查开发发布、QA 导入、实际测试、退回、B 版复测和待交付请求。把角色自己的检查、同伴裁决和最终独立验收分别记录。 | DeepSeek 原版三组各从头跑一次，六阶段都执行但提前终止，独立通过 **0/6**，软件 QA 没有收到候选版本。较早受控专项有真实 QA A/B 复测及 B 入队。[整轮报告](jionglehe-order-handoff.md) · [四角色专项](jionglehe-work-contracts.md) |

`feature/db-467/mediator` 是 LYJ 较早的 Mediator 分支，本表采用新版 `liyuanjian`。公共平台从 `develop` 的 Pi 底座演进；`codex/mid-test-platform` 的 `9833d6d` 提供共享两阶段入口、题包、快照与评审记录，比较时把它当作平台贡献单列。[早期 Mediator](https://github.com/JiongJiongJiong2/NLP/tree/6da131278b053f8c8510232037cfab457669b575) · [公共场景平台提交](https://github.com/JiongJiongJiong2/NLP/commit/9833d6de5a1c8f381f62b3cd5df2872fa4fc4a57)

四个记录回答的是不同问题。提交完成说明流程走到了交稿，独立复核回答了冻结作品是否达标，逐题累计还会包含原套件之外的修订。HZR 与 LYJ 的作品复核含角色外检查，例如独立浏览器或资料核对。若要证明「项目 Agent 自己做了检查」，需要另外找到其对应工具收据。现有记录在模型、资料、条件、重试和评审口径上都有差异，表中的分数不能直接用来比较架构胜负。[平台评审口径](scenario-platform.md#查看证据并记录人工评审) · [研究契约](research-contract.md)

## 2. 从每个分支借鉴一件具体的事

### HZR：把可交付文件和审阅证据一起冻结

先读六题归档中任一题的 `submission.json`、`handoffs.json` 和 `review.json`。三份文件分别回答交付了什么、角色怎样交接、复核者检查了什么。仪表板案例还能看到第一次运行的团队开发与 QA 记录，以及第二次运行的负责人交付，适合展示恢复后怎样保留来路。代码中，集成前后比较文件哈希与删改路径，复核员重点看新增变化和原来的问题；Owner 最后检查冻结的清单再交付。JiongleHe 可以直接借鉴这种**有差异清单的复审请求**，让审阅者一进来就知道这次要检查哪几个变更文件。第六题归档还明确记录了团队运行之外的校订，成果展示时应把这种协助写在对应阶段旁边。[交付归档及说明](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/README.md) · [课程适配器](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/src/strategies/bounty/course-natural/scenario.ts)

另一个独立于六题的冷库放行案例保留了实际 `delegate_task`、证据回传、原作者续作及同一 Verifier 复验。它适合借来对照「怎样证明改派真的发生」，可以用作平台协作演示的证据组织参考。[真实委派与复验](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/collaboration-example/README.md)

### LYJ：用可复现问题驱动返修，在明确分歧时启动调解

软件场景常规的失败可直接交回开发者。比如「查询空闲后改变时段，再提交居然造成重叠」可以写成一条操作步骤、期望、实际和文件版本。若 QA 与开发已经同意，系统就让开发修并重新检查；若角色对缺陷、证据或修法有明确冲突，才调用原负责人兼任的调解者。复盘时用 `member.mediator.route` 与 `member.mediator.observation` 核对是否实际启动调解。最新通过记录里，校园新闻单题返修由成员一致同意，调解未介入，因此它展示了返修有效发生，调解收益还需同条件对照。[Mediator 实现与事件](https://github.com/JiongJiongJiong2/NLP/blob/09aa3fde8bca0886b207fac407f3b774f5ebfd12/docs/mediator-mid-test.md) · [软件与新闻返修记录](https://github.com/JiongJiongJiong2/NLP/blob/09aa3fde8bca0886b207fac407f3b774f5ebfd12/docs/members/mediator/six-task-r8-2026-11-21/results.md)

### Soleil：把派单和等待状态做成组员看得见的任务表

适合借鉴的是把任务、负责人、依赖、是否认领、待答问题和交接记录投影到一块板上。采用该模式时，可以直接显示「已发布 v2，等 QA 导入」或「待用户澄清」，避免看到一个 running 状态却不知道在等谁。新版通用引擎支持跨任务的文件记忆和真实用户答复。其工作区工具是受限共享文件接口，HTML 检查主要覆盖语法；如果要展示 QA 私有沙箱、独立服务和实际浏览器交互，可用下节的证据字段补充。预算方面，可复用已确认分工并为后续执行和交付留足调用。最新软件第一阶段耗时约 180 秒，其中约 170 秒等待人类；当前汇总支持定位等待时间，具体终止原因应回查原事件。[协作引擎](https://github.com/JiongJiongJiong2/NLP/blob/8902f5e826fa3c392efad8735d8789c9d007c500/docs/collaboration-engine.md) · [预算与超时](https://github.com/JiongJiongJiong2/NLP/blob/8902f5e826fa3c392efad8735d8789c9d007c500/docs/budget-control.md) · [六阶段汇总](https://github.com/JiongJiongJiong2/NLP/blob/8902f5e826fa3c392efad8735d8789c9d007c500/reports/soleil/platform-task-report-20261122.json)

## 3. JiongleHe 可交给组员的部分

**一句话说明。** 我负责多 Agent 的隔离交接和验收取证。系统记录每个角色发布、导入、执行和修改的具体版本，让团队能查明候选有没有真正到 QA 手上、退回原因是什么、修复版有没有被 QA 自己复测，以及进入交付队列的是否就是被接受的那份文件。[设计与实跑](jionglehe-order-handoff.md)

最便于复用的模块如下。团队可以先参考字段和测试方式。把模块接进其他分支时，继续使用该分支自己的执行者和证据路径。

| 范围 | 接入位置 | 能提供的保证与验证边界 |
| --- | --- | --- |
| **私有产物的版本交接** | `publish_artifacts` 与 `import_artifacts`，核心在 `collaboration.ts`。 | 作者发布的路径、所有者、版本、发布 ID 和哈希可查；审阅者显式导入自己的沙箱。最新整轮还存在相同字节二次发布导致旧收据失效的问题，复用前须测重提。 |
| **当前工单的真实审阅** | `review-scope.ts`、`qa-receipt-audit.ts`。 | 审阅请求给当前工单及确定候选。软件审阅能核对实际导入、同一角色在自己沙箱执行及候选内容。较早 QA 专项还核对 A/B 使用的同一脚本及退出码。已有代码带原场景和收据约定，迁移须映射角色、工具结果与路径。 |
| **逐项验收和证据分类** | `acceptance_checklist`、`acceptance.ts`、`report.ts`。 | 验收人逐项选择状态和证据，控制器可以指出缺项，按冻结版本汇总。原版老师整轮尚未走到清单工具，定点补验目前有离线覆盖。组员可先用报告层区分执行失败、同伴裁决和独立结果。 |
| **只交付被审阅的内容** | `request_github_delivery`、`delivery.ts`。 | 私有提交和待交付请求带已审版本及请求摘要，核对到持久记录才确认入队。看到 `pending-not-pushed` 就按「已排队」记。远端推送另有完成条件。 |
| **预算与经验留档** | 共同场景运行器及 `teacher-full/budget.ts`、`collaboration.ts`。 | 原版最新实验为第二阶段保留 43 次，三组第二阶段都获得调用；阶段内仍受实际提交和审阅限制。角色私有经验按来源和验收范围记录，效果提升需要另外测。 |

[发布与导入代码](../src/strategies/jionglehe/teacher-full/collaboration.ts) · [审阅检查代码](../src/strategies/jionglehe/teacher-full/review-scope.ts) · [QA 收据审计](../src/strategies/jionglehe/teacher-full/qa-receipt-audit.ts) · [报告实现](../src/strategies/jionglehe/teacher-full/report.ts) · [Git 交付设计](jionglehe-accepted-delivery.md) · [逐项验收与额度](jionglehe-targeted-acceptance.md)

**展示时可以拿出的两条证据。** 受控开发 `repair-v3` 里，同一个项目 QA 在自己的沙箱测 A，14 项中 7 项失败。退回开发者、发布新 B 后，QA 复测 14/14，开发者为该版创建私有待交付请求。整个会话之后在发布审阅中断，只有开发工单被接受。受控开发 `repair-v2` 则有四张工单获同伴接受，负责人摘要在额度耗尽前未入队，整体验收仍未完成。报告保留了每一步真实执行者和收据，适合展示协作机制有执行证据，也能明确指出终点在哪里。[两次专项记录](jionglehe-work-contracts.md)

## 4. 带组员从一张工单走到可复核结果

先在一个已有落地产物的场景范围内试接。软件可从「开发交出预约候选、QA 验证冲突或取消行为」开始。最新 JiongleHe 原版仍在发布前后卡住，所以接入第一步是让**一个不可变的候选清单**可靠送到审阅者。完整任务用本轮真实的预约系统和数据进入仪表盘阶段，按原题继续执行。

| 步骤 | 谁操作 | 至少保留什么 | 如何判断这一步发生了 |
| --- | --- | --- | --- |
| 1. 作者提交 A | 原工单负责人 | 场景、阶段、工单、发布者、路径、版本、发布 ID、SHA-256；列出已知缺陷 | 工具产生真实发布记录，工单进入待审。报告「打算发布」时仍是未交接。 |
| 2. QA 导入 A 并检查 | 指定 QA | 导入收据、自己的执行命令或浏览器动作、沙箱中的候选哈希、断言输出 | 导入版本与发布一致；测试工具收据能定位到这次导入之后的当前候选。 |
| 3. 指定问题并退回 | 同一个 QA | 预期、实际、复现步骤、对应收据、涉及的文件 | 工单板存在明确 `revise`。若 A 满足条件，则如实记录首次接受。 |
| 4. 发布修复版 B | 原工单负责人 | 修改的路径和文件哈希、保留的依赖、需要复测的原问题 | 改动来自原角色的工具执行。有变化的文件得到新发布；未改文件可继续引用原版本。 |
| 5. QA 复测 B | 指定 QA | B 的重新导入、复现测试、必要的回归、实际结果与裁决 | 新收据确实针对 B。浏览器证据关联到 QA 在导入后启动的对应服务；可同时记录通过项和遗留问题。 |
| 6. 阶段结果与交付 | 原负责人、独立复核者 | 冻结产物、评审覆盖、Git 请求状态、用量和耗时 | 同伴接受、项目 Agent 自测、独立验收和远端交付都有自己的记录。 |

接入可以先从**只读审计**开始。让各成员原有框架继续运行，只把能查证的身份、版本和工具执行映射成上表。若某分支已有冻结产物却缺少某步收据，可填「未观察到」，同时保留其作品评审。确认已有记录能读通后，再决定哪些运行时校验需要共享；避免在一个 PR 里迁入各家的派单、调解和记忆。公共接口扩展按开发契约提出具体使用方，并保持老师原题的四个角色。[平台接入](scenario-platform.md) · [开发契约](development-contract.md)

### 迁移前要复现的三个边界

1. **重复提交。** 同一个 Agent 对同工单、同路径、同内容重提，应能复用原发布标识并完成提交。原版老师入口目前会把相同字节再次登记为新版本；受控 QA 专项已有一条限定范围的复用实现及实跑依据，可先核对该路径，再做原版通用化。改过的内容、过期的不同内容和别人的收据仍要分别验证。[专项重复提交实跑](jionglehe-work-contracts.md) · [原版复现](jionglehe-order-handoff.md)
2. **收尾停止条件。** 当前版本允许 Agent 在结束收尾时返回普通 `continue`，随后重进工作轮。接入目标应能区分「已交可测候选」「有明确阻塞」「需要完成一个具体动作后才能交」。缺证据时保留真实阻塞；基金报告中 13 项浏览器断言通过，但产物留在研究角色私有目录，正适合用来检查状态有没有误报。[原版实测](jionglehe-order-handoff.md)
3. **审阅列表。** 提交包里明确标记本单交付物和供参考的附件。拒收应指出「哪一个必要文件、哪一个版本、缺什么检查」。新闻第一阶段的编辑已经导入四份文件，只检查了主稿；目前返回通用提示，没告诉它另外哪些文件缺检查。控制器应保留已完成项和可查证的拒绝原因。[审阅拒收分支](../src/strategies/jionglehe/teacher-full/adapter.ts#L688) · [新闻现场记录](jionglehe-order-handoff.md)

## 5. 组会展示和下一次统一评测

现场可先打开 HZR 的最终交付索引，看六份作品如何核验；再看 LYJ 的最新整套与校园新闻返修，说明一次完整运行和修订累计的区别；打开 Soleil 的任务板或六阶段汇总，说明谁在执行、谁在等待；最后展示 JiongleHe 的 QA A→B 证据与原版 0/6 的停点。这样四个人各自可以用一个实际案例说明机制，作品通过数仍按各自报告口径陈述。

如果要比较下一轮质量，先用同一个原始题包、模型、初始资料、可用工具、真人协助边界、总预算和冻结量表，每个场景由自己的四角色在新工作区连续完成两阶段。软件第二题要跟踪第一题本轮生成的应用和预约记录。用同一个验收表逐项填：首次执行完成、项目 Agent 实际动作、同伴接受、独立质量、耗时和续跑。续跑可另行展示，原始结果保留。做机制比较时，先跑各系统一次获得证据，再对选定机制安排同条件对照。对本分支，首轮里程碑是软件 QA 真正收到并操作 A，接着再记录真实退回和复测是否发生。[原题与评审指南](../benchmarks/mid-test/review-guide.md) · [评测记录模板](../templates/experiment-record.md)

### 复核入口

用 `git show` 查看其他分支的证据，无需切换工作分支。下列四行仅读取指定 Git 提交。

```powershell
git show cdf9a8e:docs/members/bounty/mid-test/README.md
git show 09aa3fd:docs/members/mediator/six-task-r8-2026-11-21/results.md
git show 8902f5e:reports/soleil/platform-task-report-20261122.json
git show bcf899c:docs/jionglehe-order-handoff.md
```

在 JiongleHe 分支上可运行下列离线入口。第一行验证公共两阶段接入，第二行验证候选版本正确导入、退回后复测及拒绝过期收据，第三行仅在保留本地专项归档时可用，会从收据重新生成摘要。三条均不调用真实模型。

```powershell
npm run scenario:demo
node --import tsx --test tests/jionglehe-teacher-order-review-adapter.test.ts
npm run jionglehe:teacher -- --order-handoff-suite-budget --report-suite order-handoff-1121
```

原始对话、密钥、私有沙箱和运行数据按仓库约定保存在本地。组内转交时给出冻结提交、运行 ID、必要收据编号和脱敏摘要即可。[仓库协作说明](../CONTRIBUTING.md)
