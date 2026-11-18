# 开发契约

本契约约定成员项目与公共平台之间的边界，适用于当前 `0.1.0` 平台。基础类型定义在 `src/core/contracts.ts`，连续场景类型在 `src/scenarios/contracts.ts`，统一导出在 `src/index.ts`。当前使用仓库内源码，尚未发布 npm SDK；位于 `examples/` 的 TypeScript 文件从 `../src/index.js` 导入公共入口，由 `tsx` 解析到源码。修改这些语义时应同时更新调用方、相关测试和本文；具体个人研究机制由成员自己决定。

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

可以创建唯一 ID 的子任务，子任务同样计入预算。同一次运行不能以同一任务 ID 重复执行；需要重试时为每次子任务分配独立 ID。旧 `runExperiment` 要求成功的根任务结果与该根任务实际 runtime 返回值一致，不能把子任务答案改名当作根结果，也不能绕过 runtime 虚构成功。该入口仍不允许直接提交确定性聚合结果；需要直接合并文字或提交文件的连续场景使用下述 `ScenarioAdapter`，不要额外伪造模型调用。

`context.execute()` 当前会串行执行调用，策略中使用 `Promise.all()` 也不会产生并发模型请求。研究并发收益前，需要先改造公共预算预留、结果可见性及运行测试。此限制应写进受影响实验的记录。

## 连续场景接入

老师 Mid_Test 使用 `ScenarioAdapter` 与 `runScenario`，不改变旧 `Task`、`RunReport` 和 `runExperiment` 的语义。CLI 从成员模块加载 `createAdapter()`，每个场景及每次重复创建独立实例。例子见 [成员场景示例](../examples/scenario-member.ts)，完整命令及证据格式见 [场景平台说明](scenario-platform.md)。

`runStage(context)` 接收当前阶段、原始角色、只读可见对话、场景 workspace 和取消信号，通过 `context.execute(agentId, prompt)` 调用共享运行层，最后返回 `{ answer: string }`。阶段提交可以是确定性聚合，文件通过 workspace 保存。提交与执行成功都不代表质量通过；`SessionReport` 中各阶段的质量初始为 `pending`，独立人工评审另存，不覆盖原报告。

适配器失败时如需交付已完成部分，可从公共入口导入 `ScenarioSubmissionError`，以 `throw new ScenarioSubmissionError(message, answer)` 携带说明。运行器保留原失败或取消状态，脱敏后将 `answer` 写入阶段报告、submission 文件与带失败标记的对话记录。普通 `Error` 继续按原有行为记录错误和空答案，事件外层版本仍为 v1。

需要按次分配观察内容时，可调用 `execute(agentId, prompt, view)`，其中 `ExecutionView` 指定已有的历史序号、共享结果 ID 和规范文件路径，并可设置 `maxReadChars`。列表在入队时校验并复制，未知或未来引用被拒绝；省略第三参数保持原行为。当前原始请求与截止日始终可见。指定文件视图后，模型文件工具只读/列举这些文件和本次新写文件，不能覆盖未分配的已有文件；`read_shared` 同样受共享 ID 限制。`read_artifact` 可用 offset 分段读取，截断时返回下一位置。此视图限制公共工具和提示输入，不限制自定义成员代码的进程权限，也不构成 OS 沙箱。新 `session.execution.view` 事件沿用 v1 外层，记录实际可见范围；现有两参数成员适配器无需迁移。

同一场景内两阶段延续 adapter、可见对话和文件，阶段提交后保存文件快照；不同场景或成员系统之间使用新状态和目录。阶段二按顺序发布，不使用旧 `dependsOn` 的“前序成功才执行”语义。成员的私有记忆由自己的 adapter 管理，公共层不会强制某种记忆机制。题包在本地公开可读，接口按阶段发题不等于为任意成员代码隔离隐藏输入。

`maxTasks` 和 `maxModelCalls` 在整个场景内累计，不在第二阶段重置。计量只覆盖通过 `context.execute` 派发的模型调用，入口仍串行执行。自定义工具可经共享 `PiRuntime` 扩展，SDK 的 `runtimeFactory` 需要保留传入的场景工具，并正确处理剩余预算、用量和取消信号。不能用未计量的外部模型调用参与统一预算比较。

## 任务、结果与共享状态

| 类型或字段 | 当前语义 |
| --- | --- |
| `AgentDefinition` | `id`、`systemPrompt`、`capabilities`；能力标签用于路由，不是已测量的能力声明 |
| `Task` | `id` 与 `prompt` 必填；`agentId` 指定角色，`requiredCapabilities` 要求全部匹配，`dependsOn` 声明前置任务 |
| `Task.expectedContains` | 大小写敏感的文本包含检查，仅供简单断言，不能代替真实任务验证器 |
| `TaskResult` | 任务与角色 ID、`success / failed / skipped`、答案、可选错误、耗时与用量；ID 必须对应实际执行 |
| `RuntimeContext.shared` | 任务开始时已完成结果的不可变快照；不会自动共享其他 Agent 的私有对话历史 |
| `RunReport` | 汇总执行、用量和已配置断言；`evaluation.successRate` 在没有断言时为 `null` |

每次执行创建独立 Pi Agent。旧任务入口需要跨任务状态时应通过明确的扩展保存和传递，并说明生命周期、重置方式及可见范围；场景入口显式传递可见群体历史和 workspace。两者都不能假定底层 Agent 实例一直保留历史。共享快照不能写入，私有状态应由自己的扩展管理。

`TaskResult.status = success` 表示 runtime 完成执行，不等于答案已通过独立验证。运行报告也可能因某个断言失败而为 `failed`，同时该任务的 runtime 状态仍是 `success`。调用方应明确自己展示的是执行状态还是验收结果。

## 工具与模型调用

自定义工具通过 `new PiRuntime(config.runtime, { createTools })` 注册。`createTools(agent, task, context)` 为每个任务返回 Pi 原生 `AgentTool[]`，可根据角色选择工具或创建独立闭包状态。内置 `text_stats`、`read_shared` 以及同批工具之间不能重名；工厂异常或重名会在模型请求前返回失败。

需要按次限制工具时可选传入 `policyForTask(agent, task)`，返回 `RuntimeExecutionPolicy`：`allowedToolNames` 是包含内置工具在内的已注册名称白名单，`maxToolCalls` 限制实际可执行的工具请求，`maxIdenticalToolCalls` 限制同次执行中 `read_*`、`list_*` 工具的相同名称/JSON 参数请求（对象键顺序忽略，分页参数不同视为新请求）。策略在请求前校验并复制；越限工具被拒绝，拒绝尝试仍计入原有 toolCalls，不能解释为零消耗。它约束受控模型工具，不约束任意自定义工具代码的进程权限。

策略还可设置正安全整数 `maxModelCalls` 作为该次执行的模型调用上限，实际取它、`runtime.maxTurns` 与运行器传入剩余额度的最小值，不能增加全局额度；省略此字段保持原上限。`concludeBeforeLimit: true` 会在这个实际上限的剩余最后一轮移除模型可用工具，并实际拒绝该轮产生的工具调用，提示基于已有证据按请求格式给出简短结论或不足。工具额度耗尽时也移除工具；每轮提示剩余模型/工具额度，不增加轮数或额外请求，先前工具消息保留。新增 `pi.policy.*` 审计事件使用原 v1 外层。省略策略完全保留旧行为，默认演示仍离线。

工具实现需要处理传入的取消信号，说明参数、输出和副作用，并提供适当验证。扩展工具代码与平台在同一进程权限下运行，平台不对任意工具提供沙箱隔离。所有模型调用，包括子角色和评审角色，统一走公共运行层；自行调用另一个 SDK 会使公共计量不完整，不能用于声称符合统一预算的实验。

UST 密钥仅来自环境变量或本地被忽略的 `.env`。JSON 配置、提示词、提交、日志和报告中不存放密钥。默认演示和 CI 保持离线；真实 API 的协议能力先用小样例确认，再开始实验。

`runtime.thinkingMode` 是可选的 API 兼容字段，目前只接受 `"disabled"`。显式设置后，共享 Pi 通过 `onPayload` 在每次请求中加入 `thinking: { "type": "disabled" }`，其余模型、工具及预算沿用原配置；省略时不发送此扩展字段，保留旧行为。只有确认目标接口支持这一请求格式时才设置，不默认假设 HKGAI 支持。[DeepSeek 的 Chat Completions 文档](https://api-docs.deepseek.com/api/create-chat-completion/)说明 `thinking` 与 `reasoning_effort` 都省略时会启用 thinking；因此 Pi 内部的 `thinkingLevel: off` 不等于服务端已关闭思考。该字段不更改公共默认配置，实验需记录实际设置与兼容性验证。

场景入口额外注册 `write_artifact`、`read_artifact`、`list_artifacts` 和 `ask_human`，同样不能与扩展重名。文件工具只在场景 workspace 中读写，不执行软件；本版没有内置搜索、shell 或浏览器验收。真人提问与回复可由 SDK 的 `HumanResponder` 接入，CLI 默认走终端真实问答。`controlled` 仅标注另行约定的受控协议，不自动提供模拟用户。

## 预算和计量

`maxTasks` 限制一次运行实际派发的任务数，包含子任务；运行器也会拒绝输入任务数量超过上限的运行。`maxModelCalls` 是整次运行的逻辑模型调用预算，剩余额度通过 `RuntimeContext.maxModelCalls` 传给 runtime。`runtime.maxTurns` 是每任务的逻辑调用上限，`maxOutputTokens` 是单次响应的输出上限。

`timeoutMs` 限制 PiRuntime 中模型与工具执行阶段的等待时间，包括场景工具等待真人回复的时间，不是整个自定义策略的总超时，也不覆盖任意同步 `createTools` 工厂。策略和工厂应保持可终止，工具应处理取消信号；不要把该字段当成所有扩展代码都会被强制中断的保证。场景报告另记 `humanWaitMs`，不从 `elapsedMs` 中自动扣除。

这些限制不是精确费用预算。上游 SDK 可能重试一次逻辑调用，token 为零也可能表示没有取得 usage；不能解释为零成本。`Usage` 各数值应保留真实计量并为非负安全整数，耗时以毫秒记录。调用失败、取消、超时也必须保留已知消耗，不能为使方案显得便宜而删掉记录。

## 事件和可选扩展

场景文件工具的写入通过 `ArtifactWorkspace.writeAtomic()` 提交。它沿用 `write()` 的路径、凭据、链接和大小检查，先在目标目录写完临时文件，再替换目标；失败时清理临时文件。文件工具的参数及原回执字段保持兼容。个人策略可以包装回执或增加局部修改工具，仍须使用公共文件工具执行并遵守当前执行视图；局部替换的基准哈希与所有片段应在实际落盘前完整验证。

`TraceEvent` 的 `schemaVersion` 当前为 `1`。事件包含同一次运行的 `runId`、递增 `sequence`、时间、类型、数据，以及可选任务和角色 ID。通过公共 `emit()` 写事件，由 `TraceRecorder` 生成事件外层，不自己拼接或覆盖序号。新增成员事件可使用 `member.<member>.<event>` 命名，避免改写现有 `run.*`、`task.*`、`pi.*` 等事件含义。

日志与运行报告可能含任务文本、答案及错误信息；只记录排查或复现实验所需的信息。公共脱敏会处理已知密钥，但不代表任意工具输出都已经安全脱敏，扩展应主动避免输出凭据。

场景入口使用同一 v1 事件外层，新增 `session.*` 事件，并开启共享运行层的可观察消息和工具内容记录；旧基础入口默认仍记录简要元数据。`transcript.json` 保存可见群体历史，阶段文件快照与人工评审单独留存。消息记录不代表模型内部不可见推理，文件快照也不能还原未记录的外部环境变化。自定义 runtime 如不提供同等证据，应在实验记录中声明缺失。

`src/extensions/contracts.ts` 中的 `MemoryStore`、`HumanInteraction`、`Evaluator`、`TraceExporter` 仍是可选接口，不被旧运行器自动发现或调用。新的场景层通过自己的 `HumanResponder` 和人工 `review` 命令接通真人问答与评审证据，未实现自动领域评分器或自动 LLM judge。定义一个 `Evaluator` 类不会被两个入口自动加载；外部 benchmark 也仍需单独适配并验证，相关计划见 [评测设计](evaluation-design.md)。

可选 `terminalToolName` 必须是白名单内的已注册工具。终结轮仅保留该工具并发送具名原生工具选择，普通工具额度耗尽后仍允许该提交；调用成功后禁止重复提交，通过本地Pi结束消息交还原始工具参数，不再发送模型请求或增加模型用量。pi.policy.terminal_handoff 明确标记 outboundRequest: false、modelCall: false 和本地参数来源，不记录动作原文。该本地消息不能当作提供方生成文本或独立验收证据。未配置此字段时保留上述无工具终结行为。
