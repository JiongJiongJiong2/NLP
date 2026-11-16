# 开发契约

2026-11-08 可选增量：WorkUnitReceipt / WorkUnitAuthority、RunOptions.workUnits 与 TaskResult.workUnit / completedBy=work_unit_service 支持可信服务结束非根工作单元。凭据绑定 root/workUnit/actor 和 answer 的 SHA256，不能完成 artifact 根。PiRuntime 可配置 workUnitAuthority / getWorkUnitCompletion，有效交回后禁止后续工具与模型请求。旧文本、ArtifactReceipt v2 与默认工具行为不变。ArtifactRuntime 可选 work/inspection 阶段、工具工厂及阶段 systemPrompt，不改变旧 code/decision 调用。ArtifactService.sharedCheckRecord 仅按身份、单元、版本及显式分享范围取回真实检查；成员层负责合同和语义判断。接线、预算与复现见[单规则核验](members/bounty/evidence-help-usage-2026-11-08.md)。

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

可以创建唯一 ID 的子任务，子任务同样计入预算。同一次运行不能以同一任务 ID 重复执行；重试使用唯一工作单元 ID。文本任务成功根结果必须与实际根 runtime 返回值一致。产物任务可显式选择 outputKind=artifact，以真实服务凭据通过 completeArtifact 确定性完成；不能把子任务改名或伪造模型调用。新增类型、资源和凭据的兼容边界见[产物底座 v2](artifact-foundation-v2.md)。

`context.execute()` 默认串行。2026-11-11 新增 opt-in `RunOptions.maxInFlight=2/3`，要求提供 `resources`，同角色仍串行；并发单元使用独立作用域记账、共享根同步预留和启动时不可变快照。`reserveModelCalls` 保留给输入根收尾，非根不可消费。策略返回/抛错后关闭派发、取消并 drain 在途单元。未遵守取消信号的第三方 runtime 仍可能阻塞 drain；本地 SSE 完整覆盖与学校并发收益尚待验证。

## 任务、结果与共享状态

| 类型或字段 | 当前语义 |
| --- | --- |
| `AgentDefinition` | `id`、`systemPrompt`、`capabilities`；能力标签用于路由，不是已测量的能力声明 |
| `Task` | `id` 与 `prompt` 必填；`agentId` 指定角色，`requiredCapabilities` 要求全部匹配，`dependsOn` 声明前置任务 |
| `Task.expectedContains` | 大小写敏感的文本包含检查，仅供简单断言，不能代替真实任务验证器 |
| `TaskResult` | 任务与角色 ID、`success / failed / skipped`、答案、可选错误、耗时与用量；ID 必须对应实际执行 |
| `RuntimeContext.shared` | 任务开始时已完成结果的不可变快照；不会自动共享其他 Agent 的私有对话历史 |
| `RunReport` | 汇总执行、用量和已配置断言；`evaluation.successRate` 在没有断言时为 `null` |

每次任务创建独立 Pi Agent。需要跨任务状态时应通过明确的扩展保存和传递，并说明生命周期、重置方式及可见范围，不能假定底层 Agent 实例会一直保留历史。共享快照不能写入，私有状态应由自己的扩展管理。

文本 TaskResult.status=success 表示 runtime 取得回答；artifact-v2 则可表示服务确认提交，依据由 completedBy 与 artifact 凭据标识，实际模型状态另存 execution。两者都不表示独立正确。运行报告仍可能因文本断言失败而为 failed。调用方必须区分模型执行、产物终态、公开验证和独立验收；旧版本成绩不追改。

## 工具与模型调用

自定义工具通过 `new PiRuntime(config.runtime, { createTools })` 注册。`createTools(agent, task, context)` 为每个任务返回 Pi 原生 `AgentTool[]`，可根据角色选择工具或创建独立闭包状态。内置 `text_stats`、`read_shared` 以及同批工具之间不能重名；工厂异常或重名会在模型请求前返回失败。

`PiRuntimeOptions.includeBuiltInTools` 默认为 true；纯文本决策可设为 false，并返回空的自定义工具列表，从而使该次执行不暴露工具。这是可选的运行时工具选择，不改变模型、provider 或整次运行预算。逻辑请求与工具配对遥测的新增字段见[运行时遥测说明](runtime-request-telemetry.md)，事件外层版本仍为 1。

工具实现需要处理传入的取消信号，说明参数、输出和副作用，并提供适当验证。扩展工具代码与平台在同一进程权限下运行，平台不对任意工具提供沙箱隔离。所有模型调用，包括子角色和评审角色，统一走公共运行层；自行调用另一个 SDK 会使公共计量不完整，不能用于声称符合统一预算的实验。

UST 密钥仅来自环境变量或本地被忽略的 `.env`。JSON 配置、提示词、提交、日志和报告中不存放密钥。默认演示和 CI 保持离线；真实 API 的协议能力先用小样例确认，再开始实验。

## 预算和计量

`maxTasks` 限制一次运行实际派发的任务数，包含子任务；运行器也会拒绝输入任务数量超过上限的运行。`maxModelCalls` 是整次运行的逻辑模型调用预算，剩余额度通过 `RuntimeContext.maxModelCalls` 传给 runtime。`runtime.maxTurns` 是每任务的逻辑调用上限，`maxOutputTokens` 是单次响应的输出上限。

`timeoutMs` 限制 PiRuntime 中模型与工具执行阶段的等待时间，不是整个自定义策略的总超时，也不覆盖任意同步 `createTools` 工厂。策略和工厂应保持可终止，工具应处理取消信号；不要把该字段当成所有扩展代码都会被强制中断的保证。

可选 `PiRuntimeOptions.createMockStream(agent, task)` 为离线集成测试创建传输，只有 mock provider 使用它；UST provider 始终使用原真实传输。夹具仍经过 Pi 工具循环和逻辑调用计量，不代表模型能力。通用纯 JS 执行、私有文件和显式产物桥的范围见[执行服务契约](code-execution-services.md)，它们不执行任意 OS 命令。

这些限制不是精确费用预算。上游 SDK 可能重试一次逻辑调用，token 为零也可能表示没有取得 usage；不能解释为零成本。`Usage` 各数值应保留真实计量并为非负安全整数，耗时以毫秒记录。调用失败、取消、超时也必须保留已知消耗，不能为使方案显得便宜而删掉记录。

## 事件和可选扩展

`TraceEvent` 的 `schemaVersion` 当前为 `1`。事件包含同一次运行的 `runId`、递增 `sequence`、时间、类型、数据，以及可选任务和角色 ID。通过公共 `emit()` 写事件，由 `TraceRecorder` 生成事件外层，不自己拼接或覆盖序号。新增成员事件可使用 `member.<member>.<event>` 命名，避免改写现有 `run.*`、`task.*`、`pi.*` 等事件含义。

日志与运行报告可能含任务文本、答案及错误信息；只记录排查或复现实验所需的信息。公共脱敏会处理已知密钥，但不代表任意工具输出都已经安全脱敏，扩展应主动避免输出凭据。

`src/extensions/contracts.ts` 中的 `MemoryStore`、`HumanInteraction`、`Evaluator`、`TraceExporter` 是可选接口。它们不被运行器自动发现或调用；定义一个实现类并不意味着已经完成接入。正式评估器、产物验收以及外部 benchmark 仍需单独接线并验证，相关计划见 [评测设计](evaluation-design.md)。

可选的 `evaluation/` 入口已单独接入 local-text/v1 的五道 JSON 答案任务，以及 local-code/v1 的五道 JS 函数修复任务，运行与评分为两次命令；其 TaskPackage/SystemOutput/Grade 不改变公共 Task/TaskResult。该目录有独立 tsconfig，纳入 `npm run check`。成员 fixed/bounty 基线和使用方法见[本地评测说明](members/bounty/README.md)，默认 CLI 和其他成员策略保持原有接入方式。


## 2026-11-05 公共修复增量

2026-11-06 增补：RuntimeConfig 新增可选 outputTokenPolicy（explicit / provider-default）与 contextReserveTokens。旧配置省略时保留原显式 max_tokens 行为；provider-default 仅用于明确记录的默认行为诊断，会省略请求中的 max_tokens，不能声称本地 maxOutputTokens 仍限制服务。启用 contextReserveTokens 后，以序列化 messages/tools 的 UTF-8 字节估计加余量计算本次上下文空间，发请求前缩减输出额度或拒绝。该估计不是服务 tokenizer；配置中的 contextWindow 和 maxOutputTokens 是运行预算，不能当作模型固有容量。部署能力必须另附服务元数据、官方规格或明确的服务校验响应。

compatible-sse-v2 现将 reasoning_content（及兼容别名）保留为 Pi thinking 块，与 content 文本、tool_calls 分开；工具续轮按固定 Pi converter 携带，不进入最终 TaskResult.answer，也不把推理文本默认写入日志。新增 pi.request_parameters / pi.wire_response 及 response_integrity 的可选通道摘要，外层 schemaVersion 仍为 1。分别记录 UTF-16 长度、UTF-8 字节、摘要、服务原始数字用量字段及结束原因；字符不是 token，缺少 reasoning_tokens 等分项时记 unavailable。Pi thinkingLevel=off 并不表示服务端 thinking 已关闭，当前适配器没有发送此类控制参数。原始参数完整性、授权、预算与取消检查仍在副作用前执行。

PiRuntime工具预检、关联诊断、重复无效请求的有界恢复，以及ArtifactService.runChecks/verifiedDelivery/CustomCaseUsage属于通用能力；合同与整合选择仍在成员层。新可选PiRuntimeOptions及五工具/检查预算的接入见[当前产物契约](artifact-foundation-v2.md)。不删除旧API、TaskResult状态或ArtifactReceipt v2语义；旧IntegrationSchema不变，新产物整合单独版本化。工具请求单位、实际执行和文件变化分开记录，不能用新增成功事件追改旧toolCalls或旧成绩。全部源码/依赖固定后才能创建新的live计划，离线通过不授权付费调用。

## 2026-11-09 可选请求审计钩子

`PiRuntimeOptions.onWireRequest({logicalCall, body})` 是默认关闭的同步观察钩子，接收 compatible-sse-v2 实际采用的 JSON body 字符串，不接收 URL 或认证头，不能修改发送内容。callback 在 HTTP 预留/启动前执行；钩子抛错会在联网前失败，已记的逻辑调用仍不退款。普通 CLI、v1 成员入口和默认遥测不会因此保存原始 body。固定 Pi 版本、converter、传输和每逻辑调用至多一次 HTTP 均不改变。

Need Evidence v2 显式启用该钩子，以成员命名空间 `member.bounty.text_evidence_v2.wire_projection` 保存逐请求 body 与 SHA-256；外层事件版本仍为 1。body 可以含实际送回模型的私有上下文及服务推理续轮文本，限本地受控实验审计，不能将此 opt-in 日志自动共享给其他 Agent 或对外发布。它与一般遥测默认不落推理原文的政策分别适用。API key 只在请求头中，已知密钥仍由既有 TraceRecorder 脱敏。

## 2026-11-09 离线修复增量

通用 `redact` 不再把任意 `Bearer <单词>` 当作认证凭据。公开标题/正文（例如 RFC 6750 的 Bearer Token Usage）原样保留；已知密钥仍在任意文本位置替换，结构化 apiKey/authorization/password 等敏感字段仍整项脱敏，未知 bearer 值只在明确的 Authorization/Proxy-Authorization 头语境下替换。裸露且未知的任意文本不因此获得自动密钥识别保证；调用方必须传入实际配置的 secret，且不能把认证头放进请求审计body。此修复不追改旧日志、旧哈希或STOP_D。

compatible-sse-v2 在非2xx错误体或200 SSE error帧中识别明确的模型/部署不存在、不支持等错误，新增可选事件 `pi.deployment_error`（外层版本仍1；仅status、requestedModel、固定reason，不复制服务错误体）。普通路由404不据此断言模型不存在。共享传输仍每逻辑调用至多一次HTTP，不重试。Need Evidence v2监听该事件并立即取消整根、将停止原因交给批次；不等三个失败工作单元才停。普通策略仍自行决定错误后的调度，不能把成员批次的停止语义宣称为所有公共策略的全局熔断。

回归使用127.0.0.1本地SSE：公开Bearer标题经过真实工具续轮/私有phase/逐请求body后保留原文与哈希；合成认证只进请求头，服务错误回显已知凭据也不落盘；HTTP404及200 SSE模型错误的首次明确信号后均无后续研究/helper/final请求。新独立单题冒烟入口 `evaluation/need-evidence-smoke.ts` 仅plan/dry-run可离线使用，run必须有新的哈希绑定用户授权；旧D/E额度不可复用。

## 2026-11-09 成员前瞻试点增量

Need Evidence v2增加可选研究prompt/gapGate，默认仍旧v2策略；GapAccess的可选resultCount由真实search.total记录。新pilot-v3只在新计划中要求两次确切零命中，不追改旧协议判分。`runEvidenceAttemptV2`可选protocol.wholeRootContinuation让新C/V均使用同根20调用/600秒的全部剩余，不固定截成16次/480秒；省略时保留原v2行为。模型仍走共享Pi，没有新传输/并行/acceptance调用或公共事件版本变化。

新gap-pilot入口将完整prefix导出/封存/审计时间另做配对envelope，不修改原prefix seal；源观察与usage完全相同，只有用于C/V共同计时的耗时保守增加。后缀实际assigned到seal/audit的耗时单列，再各加一次前缀形成虚拟根；实际批次只付一次前缀。共同编排和未完整attempt时间在stage总墙钟单列，不据此声称全系统速度。新P/Q结果需要新用户额度，旧STOP_D和独立smoke结论不变。

新pilot可在4次总前缀调用/120秒内跟随continue_self；不额外支付extractor决策轮。PrefixEnvelope的可选protocolId标明新协议并允许1–4个owner研究单元，全部dispatch/model/tool/time计入共享根；默认v2仍单单元。导入校验protocolId与当前protocol一致，不能把新多单元前缀混入旧协议。

新试点评审对typed unknown提供可选配对证据上下文：只有同题同目标的合法C已复核判断/解释失败（非仅格式/漏引用）、合法V成功，再加正式解释/来源/owner使用链，才允许将已读事实的正确重释登记为解决不确定性；不声称owner之前已有错误。inspectContributionV2省略上下文时保持旧严格判断，旧封存不回写。根判分器不变，新的贡献解释在新r2计划哈希前冻结。

## 2026-11-11 作用域账户准备增量

`ResourceLedger.scope(id, {calls, tools, reserveCalls?})` 是可选的工作单元账户。调用和工具在异步等待前同步扣根额度，再记本单元用量；失败不退款，`reserveCalls` 为其他单元保留根调用。ID 不可重复；单元 `usage` 返回副本。作用域工具准入失败不扣根额度；原根账户对拒绝尝试的历史计数语义保持不变。runner 的 opt-in 并发路径已接入该账户；默认串行不变。局部屏障测试验证双分支重叠、独立计量及提前结束取消收束，不构成新三人 pipeline 或学校并发收益证据。

2026-11-11成员实验补充：新performance-pipeline的RequestGate可在同一PiRuntime的beforeModelCall/onWireRequest组合钩子上绑定unit/actor及持久逻辑/HTTP预留，不改变默认调用或另开客户端。compatible-sse-v2的fetch现显式redirect=manual，3xx作为一次失败HTTP返回，不自动跟随，从而与“每逻辑调用至多一次HTTP尝试”一致。其他预算、事件版本与历史记录不改。成员的规范Markdown准备工具只格式化已提交字段，文本根仍要求一次真实root runtime返回，不能由worker凭据完成。
