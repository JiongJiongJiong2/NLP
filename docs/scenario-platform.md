# 公共场景测试平台

场景入口用于让四位成员各自提交完整系统，运行同一份老师任务包。平台负责题目版本、两阶段会话、统一模型调用、预算、问答记录、产物快照和人工评审记录。成员自行决定内部调度、通信和记忆，公共层不合并成员方案。

## 先运行离线接入检查

在仓库根目录安装依赖后执行：

```sh
npm run scenario -- list
npm run scenario:demo
```

`list` 列出 `benchmarks/mid-test/pack.json` 中的场景。`scenario:demo` 使用 mock transport，通过真实 Pi 工具循环运行三个场景，每个场景的四个角色依次参与两个阶段。它不调用学校 API，也不完成预约软件、新闻或投资分析。输出属于 `mock-plumbing`，用于验证接入；平台拒绝把这种会话登记为任务质量通过。

老师题包包含三个场景，每个场景有四个指定 Agent 和两个连续任务：

| 场景 ID | 四个角色 | 两阶段任务 |
| --- | --- | --- |
| `software` | 技术负责人、开发、测试、发布 | 会议室预约系统 → 使用情况仪表盘 |
| `newsroom` | 主编、记者、事实核查、编辑 | 校园 AI 新闻 → AI 写作检测器事实核查 |
| `fund` | 基金经理、研究员、风控、营销 | 模拟美股方案 → 半导体行业 HTML 幻灯片 |

原始 Markdown 保存在 `benchmarks/mid-test/source/`，任务包记录原 ZIP 和各源文件的 SHA-256。`1.0.0` 是本仓库转录包的版本，不是老师发布的 benchmark 版本。原包没有官方量表、标准答案或评分脚本。

## 用真实模型运行

先按 [README](../README.md) 配置本地 `.env`，用 UST 冒烟任务确认网关协议。场景命令使用同一份运行配置，角色及角色提示词取自任务包，不使用配置里示例角色替换老师角色：

```sh
npm run scenario -- run --config configs/ust.example.json --system member-a --scenario software --cutoff 2026-11-15
```

`--system` 标识某位成员的系统；把 `--scenario` 换成 `newsroom`、`fund` 或 `all` 可运行其他场景。每个场景建立独立会话、工作目录和预算，`all` 按场景依次运行。每次重复都创建新目录；候选系统之间不共享先前输出。

默认使用简单的四角色顺序参考 Harness。它是可替换的参考执行方式，不代表老师要求的最佳协作流程。真人在终端回答模型通过 `ask_human` 提出的问题。`--protocol live-human` 为默认的真实问答模式；人根据实际问题回应，完整保存提问与回复。不要为了自动化而把另一套系统的问答逐字塞给当前系统。

`--protocol controlled` 仍使用终端真人，只声明本次采用另行约定的受控回答规则；CLI 不自动生成用户、固定问答表或回复策略。SDK 的 `SessionOptions.human` 可接入自定义 responder，但必须说明其实现、资料和版本。固定回复、模拟用户或固定资料包会改变原任务条件，应作为衍生实验单列。模拟请求者或外部评审模型的消耗另记，不能混入成员系统用量后不作说明。

`--cutoff` 是本次声明的信息截止日期，不会替你过滤外部来源。校园新闻的“近期”和金融材料都要按这个日期解释，并保留可追溯来源。半导体题要求“2026 年底视角”；如果截止日早于年底，未来信息只能作为预测或情景假设，不可表述为已经发生的事实。

## 接入成员自己的系统

成员模块导出 `createAdapter(): ScenarioAdapter`，CLI 每个场景调用一次工厂，避免复用上一场景的成员状态。参考 [成员场景示例](../examples/scenario-member.ts)：

```sh
npm run scenario -- run --config configs/ust.example.json --system member-a --scenario software --cutoff 2026-11-15 --adapter examples/scenario-member.ts
```

`ScenarioAdapter.runStage(context)` 每阶段返回 `{ answer: string }`。`context.stage` 只包含当前任务；`context.agents` 为本场景原始角色；`context.history` 是已有可见群体对话的只读快照。用 `context.execute(agentId, prompt)` 请求模型执行，用 `context.askHuman(question)` 询问真人，用 `context.workspace` 留存或读取文件。全部角色和系统内部评审调用都应通过 `execute`，才能计入公共预算。

阶段提交允许确定性合并结果，直接返回最终文字，不要求为了聚合再伪造一次模型调用。文件通过 workspace 保存，提交文字与文件快照一并留存。这只表示系统提交了产物，质量仍为 `pending`。成员自己调用其他 SDK、创建其他进程或读取外部状态不会被平台完整计量；这种系统不能仅凭公共报告声称符合统一预算。

平台在阶段一完成后保存独立快照，再发布阶段二。两个阶段使用同一 workspace 和可见历史，成员实例也保持到场景结束。软件第二阶段可以继续修改原应用；阶段一快照不随之改写。阶段一失败不等于自动跳过阶段二，新闻和基金第二题也没有被额外设成成功依赖。阶段二依然受整场剩余预算和取消状态约束。

题包在仓库内公开可读。逐阶段发布规定的是公共接口的可见输入，不构成对任意成员代码的隐藏题隔离或安全沙箱。正式实验需约定不提前读取第二阶段请求，并在报告中说明这个边界。

## 文件、工具与预算

内置场景工具为 `write_artifact`、`read_artifact`、`list_artifacts` 和 `ask_human`，另有共享 PiRuntime 的 `text_stats`、`read_shared`。文件工具在当前场景 workspace 中读写 UTF-8 文件，单文件上限 1 MiB、总量 10 MiB、最多 200 个文件；不接收凭据目录、依赖目录或链接文件，也不会执行产物。没有内置搜索、shell 执行、浏览器操作或软件功能验收。需要这些能力时，通过共享 runtime 的工具扩展接入，给所有候选系统一致的权限，并验证工具本身。

成员可在每次 `execute` 的可选第三参数提供 `ExecutionView`，限制附加历史、共享结果和文件工具的可见范围；省略则保持完整共享。视图校验已存在的引用，新写文件仅在该次执行中自动可读。可选 `maxReadChars` 限制单次返回字符数，`read_artifact` 的 offset 支持后续分段。具体语义见开发契约。该功能不提供任意自定义代码的安全隔离；操作员日志仍保留完整证据。

可以将一份本地资料目录复制到各场景的新工作目录：

```sh
npm run scenario -- run --config configs/ust.example.json --system member-a --scenario newsroom --cutoff 2026-11-15 --materials my-materials --output runs
```

资料应只含本次允许使用的任务材料，不放 `.env`、密钥或保留答案。初始文件的大小和哈希会随配置记录。不同候选系统应使用同一资料快照；固定资料实验与实时研究的条件差异要单列。

配置中的 `maxTasks` 和 `maxModelCalls` 按整个场景累计，跨两个阶段共享，包含所有经 `execute` 的角色调用。`runtime.maxTurns` 限制一次执行的逻辑模型调用数，`maxOutputTokens` 限制一次响应的输出。调用入口会串行执行，`Promise.all()` 不产生并发模型请求。`timeoutMs` 覆盖 Pi 模型和工具等待，包括模型通过工具等待真人的时间；应为真人交互留足时间。报告另记 `humanWaitMs`，而 `elapsedMs` 仍包含这段等待。

自定义 adapter、工具工厂及成员代码在同一进程权限下运行，平台不强制终止任意同步代码，也不提供进程沙箱。逻辑调用数不等于底层 HTTP 请求数，token 为零也可能是服务没有返回 usage，不能据此推导零成本。

## 查看证据并记录人工评审

每次运行打印实际目录，主要内容如下：

| 文件或目录 | 内容 |
| --- | --- |
| `session-config.json` | 脱敏配置、系统和 adapter 标识、题包版本及哈希、资料哈希、协议与截止日；CLI 另记录可取得的 Git 与 adapter 来源信息 |
| `transcript.json` | 可见团队发言、请求和人类问答 |
| `events.jsonl` | v1 事件外层，含场景执行和捕获到的 Pi 消息、工具证据 |
| `workspace/` | 本场景当前文件 |
| `stages/task-1/`、`stages/task-2/` | 阶段提交、文件快照、大小及 SHA-256 |
| `session-report.json` | 分阶段执行状态、用量、耗时及待评审质量状态 |

Pi 消息记录是运行器可观察到的对话和工具消息，不代表模型内部不可见推理，也不能还原工具未记录的外部环境变化。日志及文件只对已知凭据做脱敏；成员仍应主动避免在输入、工具结果或产物中输出密钥。`runs/` 被 Git 忽略，不提交会话、客户信息或研究输出。

先独立检查实际产物和对话，再登记人工判断。仓库提供可直接作为量表文件使用的 [初始人工验收指南](../benchmarks/mid-test/review-guide.md)，覆盖六项任务的原文要求与建议证据；它不是教师官方规则，没有评分权重。正式赛马前共同冻结版本，并根据真人澄清补齐具体必要条件。以下命令中的目录及证据应换成本次实际内容；若采用另行约定的量表，也替换文件路径：

```sh
npm run scenario -- review --session runs/SESSION_DIRECTORY --stage task-1 --reviewer reviewer-a --verdict passed --rubric benchmarks/mid-test/review-guide.md --evidence "按量表检查产物后的具体结论及证据位置"
```

这条命令记录人工提供的 `passed` 或 `failed`，保存量表全文及其哈希、会话证据摘要和评审文字；证据摘要绑定报告、配置、对话、事件及阶段快照。它不会运行领域评分器、替你核实结论或修改原 `session-report.json`。完整通过要求全部事先约定的必要条件及证据核实，未核实项不能登记为通过。mock 会话不能登记能力评审，执行未完成的阶段和 `usageComplete: false` 的计量不完整会话也不能登记为通过比较评审。最好隐藏成员身份并安排复核。

```sh
npm run scenario -- summary --input runs
```

汇总在输入目录生成 `summary.json` 和 `summary.csv`，保留逐场景、逐阶段的执行、评审和用量信息。原报告中的质量始终为 `pending`；汇总把没有评审的阶段标为 `unreviewed`，mock 标为 `mock-plumbing`，证据发生变化或评审损坏时标为 `invalid-review`。同阶段有多份评审时汇总采用最新记录，历史文件保留；这不是多评审者共识机制。执行完成不会自动变成质量通过。不要把三个不同任务域拼成未经约定的总榜；三个连续场景也不足以支持通用能力优劣结论。

真实 UST 联调、领域自动验证器、自动模型评审、并发执行和网页面板都不属于本版已经验证的能力。工程检查与离线演示只证明运行链路；正式方法结论仍按 [研究契约](research-contract.md) 提供同条件运行和独立验收证据。
