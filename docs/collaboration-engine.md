# 系统协作引擎

`runCollaboration(config, tasks, options)` 是交互工作区、通用任务 CLI 和 Mid_Test 适配器共同使用的入口。计划、黑板认领、文件、检索、记忆和人类问答在 `src/collaboration/` 与共享黑板中装配。测试适配器负责读入原题和角色、设置测试预算、记录结果；不再单独提供一套更强的执行工具。基础 `runExperiment` 和原有 baseline CLI 继续兼容，调用它们不会自动启用这套策略。

可用任意角色配置和任务 JSON 运行，不需要 Mid_Test 目录：

```sh
npm run collaborate -- --tasks /absolute/path/tasks.json --workspace .cache/my-project/artifacts
npm run collaborate -- --config /absolute/path/live-config.json --tasks /absolute/path/tasks.json --workspace .cache/my-project/artifacts --interactive
```

默认 `configs/collaboration.mock.json` 离线；mock 的计划和回答是 fixture，不衡量模型能力。真实配置沿用 `provider: ust` 和环境变量，不把密钥写进 JSON。通用 CLI 的 `--interactive` 在终端等待真实回答；非交互运行只记录未答问题。网页通过问答表单或单个待答问题下的普通消息交回答案。程序接入可传 `askHuman(question, signal)`，实现必须响应取消。

系统按需求规划 0–4 个子任务。简单问候、短答和回忆可直接交给一个 Worker；较大产物任务提示模型安排实现和独立检查。显式 `Task.agentId` 约束最终执行者，计划不能擅自改派。全部模型调用经过原有 PiRuntime 和运行器，计划、执行、检查、收尾共同消耗调用预算。规划和每阶段预留只细分额度；没有增加测试的运行上限。

每个工作区有独立产物根目录，显式记忆存放在相邻的 `<workspaceRoot>.memory.json`。最近的共享消息和结果摘要会作为历史数据加入新任务；`memory_search/read` 可以检索较早记录，`read_shared` 能读取历史已完成工作结果，文件工具能继续修改现有文件。`memory_write` 可记录有来源的共享事实或角色私有笔记。私有笔记只对同工作区同角色 ID 可见，不注入其他角色的共享提示；不保存或恢复模型的私有推理。每次角色执行仍是新的 Pi Agent。

记忆是文件和词项匹配检索，没有向量数据库、自动训练或无限上下文。读取返回副本；搜索最多 8 条，自动摘要最多 12 条，历史结果快照最多 20 条（单条超过 8000 字符会明确标注截短），较长正文可用 memory_read，单条存储最多 100000 字符且标注原长度；更早结果可通过记忆搜索。原运行报告保留原始结果。换产物根目录会隔离记忆和文件；清空一个项目时同时移除其产物目录和相邻记忆文件。正式独立测试必须用新的工作区，避免开发历史混入测试。重启保存了已落盘数据，但不恢复正在进行的模型/工具调用。

`workspace_list/read/write/replace` 限制在认领后的产物目录内（只读工具可在认领前检查）；拒绝越界、绝对路径和符号链接，单文件最多 100 KB。HTML 的 `artifact_check` 只检查内联普通 JavaScript 语法，不运行代码。没有 shell、通用代码执行、浏览器交互测试、生产部署或联网数据库工具。系统必须披露无法实现/验证的要求，不能默认把多用户服务改成 localStorage 原型。

`web_search/fetch` 真实模式通过公开搜索和允许域名获取 HTML/文本，支持超时、重定向和大小限制；默认官方/学术来源列表可用程序参数 `researchDomains` 配置。PDF、任意网站与搜索可用性不保证。每次角色执行最多 8 次检索，失败必须报告证据缺口。模型是否选择恰当证据、交付是否正确，需要独立验收。

`ask_human` 会返回实际回答或明确的未答状态。交互等待不延长原角色执行截止时间，也不偷偷增加模型调用额度。网页重启把未完成任务标为 `interrupted`，保留问题、消息和文件；截止时间后补答或点击“继续”会创建带 `parentTaskId` 的新尝试，旧失败状态和运行记录保留。不能将这些新尝试合并宣称一次通过。

验证包含非 Mid_Test 的连续库存文件任务、跨运行用户信息回忆、角色私有记忆隔离、人类反馈、等待超时、重启、HTTP 文件路径保护、网页入口，以及原有预算/截断/协议回归。它们证明工程链路工作，不是未知测试集的能力分。`runtimeStatus: success` 与独立任务验收通过始终分开。
