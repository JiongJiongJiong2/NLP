# 系统协作引擎

协作 CLI 和期中入口可用 `--context-pool` 试用按任务依赖共享的交接目录。[设计、来源与开关对照试验](shared-context-pool.md)

`runCollaboration(config, tasks, options)` 是交互工作区、通用任务 CLI 和 Mid_Test 适配器共同使用的入口。计划、黑板认领、文件、检索、记忆和人类问答在 `src/collaboration/` 与共享黑板中装配。测试适配器负责读入原题和角色、设置运行参数、记录结果；不再单独提供一套更强的执行工具。基础 `runExperiment` 和原有 baseline CLI 继续兼容，调用它们不会自动启用这套策略。

可用任意角色配置和任务 JSON 运行，不需要 Mid_Test 目录：

```sh
npm run collaborate -- --tasks /absolute/path/tasks.json --workspace .cache/my-project/artifacts
npm run collaborate -- --config /absolute/path/live-config.json --tasks /absolute/path/tasks.json --workspace .cache/my-project/artifacts --interactive
```

默认 `configs/collaboration.mock.json` 离线；mock 的计划和回答是 fixture，不衡量模型能力。真实配置沿用 `provider: ust` 和环境变量，不把密钥写进 JSON。通用 CLI 的 `--interactive` 在终端等待真实回答；非交互运行只记录未答问题。网页通过问答表单或单个待答问题下的普通消息交回答案。程序接入可传 `askHuman(question, signal)`，实现必须响应取消。

系统按需拆分任务。简单问候、短答和回忆可直接交给一个 worker。较大产物任务提示模型安排实现和独立检查。显式 `Task.agentId` 约束最终执行者。协作引擎默认只记录模型和工具调用量、阶段和耗时。需要复现历史定额实验时，调用方可显式配置 `callPolicy: "bounded"`。期中入口固定使用 `record-only`。

每个工作区有独立产物根目录，显式记忆存放在相邻的 `<workspaceRoot>.memory.json`。最近的共享消息和结果摘要会作为历史数据加入新任务；`memory_search/read` 可以检索较早记录，`read_shared` 能读取历史已完成工作结果，文件工具能继续修改现有文件。`memory_write` 可记录有来源的共享事实或角色私有笔记。私有笔记只对同工作区同角色 ID 可见，不注入其他角色的共享提示；不保存或恢复模型的私有推理。每次角色执行仍是新的 Pi Agent。

记忆是文件和词项匹配检索，没有向量数据库、自动训练或无限上下文。读取返回副本；搜索最多 8 条，自动摘要最多 12 条，历史结果快照最多 20 条（单条超过 8000 字符会明确标注截短），较长正文可用 memory_read，单条存储最多 100000 字符且标注原长度；更早结果可通过记忆搜索。原运行报告保留原始结果。换产物根目录会隔离记忆和文件；清空一个项目时同时移除其产物目录和相邻记忆文件。正式独立测试必须用新的工作区，避免开发历史混入测试。重启保存了已落盘数据，但不恢复正在进行的模型/工具调用。

`workspace_list/read/write/replace` 将文件操作限制在产物目录内，只读工具可在认领前检查，写入需要任务归属。单文件最多 100 KB。HTML 的 `artifact_check` 检查内联普通 JavaScript 语法。产物的部署状态、多人数据共享和浏览器操作证据需分别披露。

### 此开发分支的实验选项

开启 `--fusion` 时，同一角色执行中的文件读取按版本与实际行区间识别重复，事件 `member.soleil.fusion.repeat_read` 记录相同观察。Agent 可以用 `review_record_check` 把核查判断绑定到本轮实际完成的来源读取、浏览器检查、静态检查或计算。重复且核查状态未推进时，读取结果附带提示，帮助模型切换到待核查项。独立复审及修订后的复测照常执行。

`npm run collaborate -- --fusion` 和 `npm run run:mid-test -- --fusion` 使用原有调度员、黑板和模型预算。认领后的 worker 可以用 `browser_check` 操作工作区静态页面，使用明确断言、资源版本、操作回执及可选截图记录观察。本机需要 Chrome 或 Chromium，可通过 `FUSION_CHROMIUM_PATH` 指定。命名会话在同一场景内保留 localStorage。浏览器仅加载工作区资源。依赖后端或第三方服务的功能需单列验收。

`verify_calculation` 对具名输入及算式逐步求值，输入的来源与适用性由 worker 核对。复审人可以用 `review_issue` 将具体发现关联到作者保存的文件版本和自己的检查回执。交付前，默认调度每组待办问题的原作者与复审人。新的失败观察可以触发下一轮，同一问题在同一状态下没有新证据时留待交付说明。原作者实际写入新版本并登记 `review_fixed` 后，原复审人才会被调度进行 `review_recheck`。剩余问题保留到交付记录。复核记录仅支持其实际覆盖的检查。

`--worker-timeout-ms` 设置期中测试中单次角色执行的上限，默认 180000，最高 600000。`--stream-idle-ms` 设置实时模型调用连续无输出的等待上限。比较脚本按实际等待设置分别统计。角色各次任务的时长和调用数见[测量脚本](../evaluation/cxq-comparison/README.md)。

对于分别保存的 HTML、JS 和 CSS，浏览器可以用 `reviewArtifact` 将具体缺陷交给已加载组件的作者。回执含页面实际加载的全部本地资源哈希。已验证的页面依赖被改动后，原记录显示为过期。

期中适配器可用 `--stream-idle-ms 0` 关闭单次模型流的空闲中止；整个角色执行仍受 `--worker-timeout-ms` 限制。`--deepseek-thinking` 在官方 DeepSeek 端点显式开启低强度推理，两版共用相同的 Pi 传输和工具历史处理。日志记录请求模式、是否收到推理输出、首次收到推理或正文／工具输出的时间及字符计数。各角色仍只共享黑板结果。DeepSeek 推理模式会忽略 temperature；精确费用应以服务方账单为准。[DeepSeek 官方推理模式说明](https://api-docs.deepseek.com/guides/thinking_mode/)

`web_search/fetch` 真实模式通过公开搜索和允许域名获取 HTML/文本，支持超时、重定向和大小限制；默认官方/学术来源列表可用程序参数 `researchDomains` 配置。PDF、任意网站与搜索可用性不保证。检索失败时须报告证据缺口。模型是否选择恰当证据、交付是否正确，需要独立验收。

`ask_human` 会返回实际回答或明确的未答状态。交互等待不延长原角色执行截止时间。网页重启把未完成任务标为 `interrupted`，保留问题、消息和文件；截止时间后补答或点击“继续”会创建带 `parentTaskId` 的新尝试，旧失败状态和运行记录保留。不能将这些新尝试合并宣称一次通过。

验证包含非 Mid_Test 的连续库存文件任务、跨运行用户信息回忆、角色私有记忆隔离、人类反馈、等待超时、重启、HTTP 文件路径保护、网页入口，以及原有预算/截断/协议回归。它们证明工程链路工作，不是未知测试集的能力分。`runtimeStatus: success` 与独立任务验收通过始终分开。
