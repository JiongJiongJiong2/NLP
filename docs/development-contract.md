# 开发契约

本契约约定成员项目与公共平台之间的边界，适用于当前 `0.1.0` 平台。共同类型定义在 `src/core/contracts.ts`，统一导出在 `src/index.ts`。当前使用仓库内源码，尚未发布 npm SDK；位于 `examples/` 的 TypeScript 文件从 `../src/index.js` 导入公共入口，由 `tsx` 解析到源码。修改这些语义时应同时更新调用方、相关测试和本文；具体个人研究机制由成员自己决定。

## 公共层与成员代码

公共层负责 Pi 运行、任务与结果格式、配置、用量、日志和通用接入能力。成员在功能分支中添加自己的策略、工具、提示词、配置和测试，无需为每个个人实现增加新的公共接口。可以使用 `src/strategies/<member>/`、`src/tools/<member>/`、`configs/<member>/` 等目录组织新增代码；这些是命名约定，平台不会自动扫描这些目录。

| 改动范围 | 约定 |
| --- | --- |
| 成员自己的策略、工具、配置或入口 | 保持命名清楚，复用公共模型入口，提供可复现运行方式 |
| 公共类型、运行器、默认配置或事件语义 | 在 PR 中列出实际需求、受影响调用方、兼容方式与验证结果，由维护公共层的成员一起审阅 |
| Pi 版本、依赖、锁文件或 CI | 作为明确的公共改动提交；不让个人分支各自漂移到不同底座 |

新增可选字段通常可以兼容已有调用。删除或重命名字段、把可选字段改成必填、改变状态或预算含义、改变事件结构均可能破坏兼容；应给出迁移示例和相应验证。新必填语义不能仅靠修改 TypeScript 类型就视为完成迁移。

## 策略接入

成员策略实现 `CollaborationStrategy`，用稳定的 `id` 标识实现，并通过 `runExperiment(config, tasks, runtime, emit, { strategy })` 注入。当前 CLI 的 `--strategy` 只接受 `single`、`round-robin`，不能直接把自己的策略名写进 JSON 或命令行来加载。程序接入参考 [可运行示例](../examples/member-strategy.ts)。

`run(context)` 接收只读任务和 Agent 定义，通过 `context.execute(task, agent)` 请求执行，最后为每个输入任务返回一份结果。角色需要事先配置注册；当前运行中不能动态增加注册角色。输入任务和依赖 ID 要保持一致，依赖必须存在且无环。

向后兼容的第三个可选参数 `ExecutionLimits` 支持 `maxModelCalls`、`reserveModelCalls`、`phase`。它只细分原预算；不能提高 `runtime.maxTurns` 或整次运行额度。预留在实际串行执行时扣除后才授权给 runtime，调用方排队后修改传入对象不会改变已提交的限制。可选 `getBudget()` 返回冻结的预算快照；运行器提供此方法，旧的自建上下文可继续省略。分配、审查、交付预留以及事件见 [固定预算机制](budget-control.md)。

可以创建唯一 ID 的子任务，子任务同样计入预算。同一次运行不能以同一任务 ID 重复执行；需要重试时为每次子任务分配独立 ID。当前实现要求成功的根任务结果与该根任务实际 runtime 返回值一致，不能把子任务答案改名当作根结果，也不能绕过 runtime 虚构成功。确定性聚合直接提交产物的能力尚未实现；需要这种能力时应提出公共接口改动，而不是额外伪造一条模型调用记录。

`context.execute()` 当前会串行执行调用，策略中使用 `Promise.all()` 也不会产生并发模型请求。研究并发收益前，需要先改造公共预算预留、结果可见性及运行测试。此限制应写进受影响实验的记录。

## 任务、结果与共享状态

| 类型或字段 | 当前语义 |
| --- | --- |
| `AgentDefinition` | `id`、`systemPrompt`、`capabilities`；能力标签用于路由，不是已测量的能力声明 |
| `Task` | `id` 与 `prompt` 必填；`agentId` 指定角色，`requiredCapabilities` 要求全部匹配，`dependsOn` 声明前置任务 |
| `Task.expectedContains` | 大小写敏感的文本包含检查，仅供简单断言，不能代替真实任务验证器 |
| `TaskResult` | 任务与角色 ID、`success / failed / skipped`、答案、可选错误、耗时与用量；ID 必须对应实际执行。可选 `partialAnswer` 保存失败时已收集的不完整文字，`outputRecovery` 记录截断和续接次数，不代表验收通过 |
| `RuntimeContext.shared` | 任务开始时已完成结果的不可变快照；不会自动共享其他 Agent 的私有对话历史 |
| `RunReport` | 汇总执行、用量和已配置断言；`evaluation.successRate` 在没有断言时为 `null` |

`RunOptions.initialShared` 是可选的历史结果快照，仅作上下文，不加入新运行的结果和用量。历史 ID 必须唯一，不能与新根任务 ID 重合；成功根结果仍必须来自本轮实际 runtime 执行。旧调用无需传入此参数。当前使用方是共享协作引擎，验证包含历史用量不重复计入与根任务防伪。

每次任务创建独立 Pi Agent。需要跨任务状态时应通过明确的扩展保存和传递，并说明生命周期、重置方式及可见范围，不能假定底层 Agent 实例会一直保留历史。共享快照不能写入，私有状态应由自己的扩展管理。

`TaskResult.status = success` 表示 runtime 完成执行，不等于答案已通过独立验证。运行报告也可能因某个断言失败而为 `failed`，同时该任务的 runtime 状态仍是 `success`。调用方应明确自己展示的是执行状态还是验收结果。

## 工具与模型调用

自定义工具通过 `new PiRuntime(config.runtime, { createTools })` 注册。`createTools(agent, task, context)` 为每个任务返回 Pi 原生 `AgentTool[]`，可根据角色选择工具或创建独立闭包状态。内置 `text_stats`、`read_shared` 以及同批工具之间不能重名；工厂异常或重名会在模型请求前返回失败。

工具实现需要处理传入的取消信号，说明参数、输出和副作用，并提供适当验证。扩展工具代码与平台在同一进程权限下运行，平台不对任意工具提供沙箱隔离。所有模型调用，包括子角色和评审角色，统一走公共运行层；自行调用另一个 SDK 会使公共计量不完整，不能用于声称符合统一预算的实验。

UST 密钥仅来自环境变量或本地被忽略的 `.env`。JSON 配置、提示词、提交、日志和报告中不存放密钥。默认演示和 CI 保持离线；真实 API 的协议能力先用小样例确认，再开始实验。

## 预算和计量

`maxTasks` 限制一次运行实际派发的任务数，包含子任务；运行器也会拒绝输入任务数量超过上限的运行。`maxModelCalls` 是整次运行的逻辑模型调用预算，剩余额度通过 `RuntimeContext.maxModelCalls` 传给 runtime。`runtime.maxTurns` 是每任务的逻辑调用上限，`maxOutputTokens` 是单次响应的输出上限。

可选 `runtime.maxOutputContinuations` 默认 2，范围 0–5，控制输出截断后的额外续接提示数；0 关闭。它不会增加原有调用或超时预算。UST 默认单次输出上限为 16384，可通过 `UST_MAX_OUTPUT_TOKENS` / `UST_MAX_OUTPUT_CONTINUATIONS` 覆盖；mock 不读取这两个变量。截断的工具调用整批不执行，成功工具状态在同一 Agent 中保留；失败的部分文字不作为成功答案返回。新增 `runtime.output_*` 恢复事件沿用 v1 外层，原有事件及必填字段不变。配置、调用方及本机流式回归同步更新，详见 [输出恢复说明](output-recovery.md)。

`timeoutMs` 限制 PiRuntime 中模型与工具执行阶段的等待时间，不是整个自定义策略的总超时，也不覆盖任意同步 `createTools` 工厂。策略和工厂应保持可终止，工具应处理取消信号；不要把该字段当成所有扩展代码都会被强制中断的保证。

PiRuntime 在原调用与时间上限内发送预算收尾提示；真实流式请求可在无进展时中断并最多重试一次，不增加测试参数。`PiRuntimeOptions.streamIdleTimeoutMs` 可供适配层或本机测试调整空闲检测，始终受原任务截止时间限制。重试移除该次中断的 assistant 响应并保留此前工具结果；可选 `TaskResult.requestRecovery` 记录次数。新增 `runtime.model_call_*`、`runtime.budget_warning`、`runtime.time_budget_warning` 元数据事件保留 v1 外层，不含输出正文。完整边界见 [固定预算机制](budget-control.md)。

这些限制不是精确费用预算。上游 SDK 可能重试一次逻辑调用，token 为零也可能表示没有取得 usage；不能解释为零成本。`Usage` 各数值应保留真实计量并为非负安全整数，耗时以毫秒记录。调用失败、取消、超时也必须保留已知消耗，不能为使方案显得便宜而删掉记录。

## 事件和可选扩展

`TraceEvent` 的 `schemaVersion` 当前为 `1`。事件包含同一次运行的 `runId`、递增 `sequence`、时间、类型、数据，以及可选任务和角色 ID。通过公共 `emit()` 写事件，由 `TraceRecorder` 生成事件外层，不自己拼接或覆盖序号。新增成员事件可使用 `member.<member>.<event>` 命名，避免改写现有 `run.*`、`task.*`、`pi.*` 等事件含义。

日志与运行报告可能含任务文本、答案及错误信息；只记录排查或复现实验所需的信息。公共脱敏会处理已知密钥，但不代表任意工具输出都已经安全脱敏，扩展应主动避免输出凭据。

成员共享文件工具在成功读写后新增 `member.soleil.blackboard.file_read` / `file_written` 事件，沿用 v1 外层及实际任务、角色 ID，数据仅包含相对 `path`，写入另含 `bytes`。失败操作不产生这些事件，文件内容不写入事件。网页以这些事件展示真实交接及交付文件；CLI 和测试适配器的执行、预算、结果及质量判定语义不变。

`CollaborationOptions.additionalTools(agent, task)` 为应用提供可选工具扩展，仍受当前 planner/worker grant 限制，重名检查和真实调用计量继续由 PiRuntime 处理。网页上传适配器用它接入只读附件工具；未提供该选项的 CLI/测试适配器不受影响。上传文件仅做本地解析，派发后才通过共享运行层向配置模型提供实际读取的内容；不另行调用模型 SDK。`member.soleil.workspace.attachment_read` 沿用 v1 外层，记录实际任务/角色、上传 ID/文件名及已返回的字符范围 `offset/end`，不把原文写入该事件，不代表全篇已读或质量验收通过。

`src/extensions/contracts.ts` 中的 `MemoryStore`、`HumanInteraction`、`Evaluator`、`TraceExporter` 是可选接口。它们不被基础运行器自动发现或调用；定义一个实现类并不意味着已经完成接入。可选的 `runCollaboration` 已显式接入文件记忆与人类反馈，生命周期、权限、预算和调用示例见 [系统协作引擎](collaboration-engine.md)；基础 baseline 行为保持不变。正式评估器、产物验收以及外部 benchmark 仍需单独接线并验证，相关计划见 [评测设计](evaluation-design.md)。

## 成员离线响应流注入

`PiRuntimeOptions.createMockStream(agent, task)` 是可选的离线测试入口，仅在 `provider=mock` 时生效，用于让新增工具经过真实 Pi 循环。未提供时使用原有 mock，UST 仍使用原生传输；该入口不改变预算或计量。成员共享任务板的实际调用场景与验证见 [blackboard.md](blackboard.md)。

## 可选的部分交付与进度扩展

`Task.dependsOnMode?: 'success' | 'settled'` 默认 `success`。`settled` 仍要求每个前置 ID 有真实结果，但允许失败或跳过输入用于说明部分成果；网关在此类收尾实际成功后加 `TaskResult.completion: 'partial'` 和可选 `failureCauses: {taskId, agentId, error}[]`。下游普通依赖、`RunReport.status` 与 `expectedContains` 均不将部分完成视为通过。没有改变 `success/failed/skipped` 的原枚举，成功根结果防伪仍对网关保存的完整结果核对。现有调用方可省略新字段；展示/评测时也应读取报告状态和 `completion`。网页已适配为“部分完成”，平台适配器将根因作为失败输出。

Soleil 新的 `board_plan` 初始调用要求 `intent`。旧的持久计划和 `compilePlan` 调用可继续读取旧结构；模型工具调用需迁移为例如 `{intent: {objective: "整理资料", constraints: [], goals: [{id: "report", description: "交付报告", requirements: []}]}, steps: [], finalAgentId: "worker-a", reason: "直接处理短任务"}`。多目标步骤用 `goalIds` 追踪；恢复计划省略 `intent` 复用已接受解释，用 `replaces` 指定真实失败或跳过的旧步骤，不能替换成功工作或删掉相关目标。

新增 `request_read`、`progress_read`、`work_checkpoint` 遵守当前任务/角色授权。`CollaborationOptions.resumeFrom` 显式指定同一工作区前次根任务的进度。进度上限与恢复策略见引擎说明；`member.soleil.progress.saved`、`member.soleil.blackboard.recovery_started/recovery_planned/result_restored` 为新增 v1 事件。任务完成事件可附 `completion/failureCauses`。阶段重建保留真实竞标、认领和交接，不重发已发布任务的发布事件，不据文件存在伪造 runtime 成功。

`PiRuntimeOptions.deferToolsNearDeadline` 可选指定临近原截止时间延后的工具；共享引擎只用于新的网络检索，保留写文件和交接。新增 `runtime.tool_deferred` 不增加额度；`read_shared` 可选返回 `error/completion/failureCauses/partialAnswer/elapsedMs`，原有字段不变。上述离线故障注入验证的是工程行为，不是未知任务或 Mid-Test 的正确性成绩。
