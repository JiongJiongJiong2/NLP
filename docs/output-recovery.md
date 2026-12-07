# 上下文与文件恢复

期中测试和默认协作引擎将每次模型、工具调用和重试记入运行报告。任务完成、取消、执行超时和服务端报错决定运行何时结束。模型返回 `length` 时，原角色在同一任务、同一份工具状态下继续。单次模型回复仍受服务端输出长度约束。

## 每个模块单独保存

例如，开发者先用 `workspace_write` 保存 `index.html`，收到含路径、字节数和 SHA-256 的回执后，再请求生成 `app.js`。如果第二次输出在参数中间截断，Pi 丢弃当次整批工具调用。下一轮仍能看到第一个文件的回执，并可用 `workspace_read` 核对当前内容。对于必须交付为单文件的产物，先保存可用的骨架，再用 `workspace_replace` 按唯一匹配的文本逐段更新。

```mermaid
flowchart LR
    A[生成当前模块] --> B{本次工具调用完整}
    B -->|是| C[写入同目录临时文件]
    C --> D[原子替换目标文件]
    D --> E[返回路径、字节数和哈希]
    E --> F[下一模块或交付]
    B -->|截断| G[丢弃本次调用]
    G --> H[核对已保存回执]
    H --> A
```

`member.soleil.blackboard.artifact_saved` 在重命名成功后记录文件版本。回执表明写入成功，功能验收另行记录。若进程在重命名和记录回执之间退出，恢复时应读盘核对。一个模块包含多份文件时，每份文件各自提交。纯文字回复的截断前缀留在运行时，与后续文本顺序拼接。

## 业界做法与本项目取舍

| 做法 | 长任务如何继续 | 对 CXQ 的启发 |
| --- | --- | --- |
| OpenAI Responses | 服务端可在跨过上下文阈值时压缩，客户端也可显式请求压缩并传回压缩项。 | 本项目使用 Pi 的 Chat Completions 适配器，当前实现在客户端整理每次请求。[官方文档](https://developers.openai.com/api/docs/guides/compaction) |
| Anthropic | Claude Code 的实践包括总结决策和未解决问题、重新读取近期文件，并用持久笔记跨上下文交接。过度概括可能丢失细节。 | 文件可以重读，写入回执和未完成项值得保留。先处理这类容易核对的历史，再评估语义摘要。[工程文章](https://www.anthropic.com/research/effective-context-engineering-for-ai-agents) |
| LangChain | 按线程保存状态，可按 token 裁剪、删除消息或用模型做摘要。裁剪时要保持工具调用和结果的对应关系。 | 保留工具名、调用 ID、结果及错误，压缩只改发给模型的副本。[短期记忆文档](https://docs.langchain.com/oss/python/langchain/short-term-memory) |

## 当前实现

官方 DeepSeek 端点的 `deepseek-flash` 和 `deepseek-v4-pro` 默认采用 131072 token 的本地工作窗口，其他端点默认 32768。两种 DeepSeek 模型的公开上下文规格为 1M。本项目选用较小工作窗口，默认单次输出仍为 16384。显式 JSON 的 `runtime.contextWindow` 可覆盖默认值，实时环境变量 `UST_CONTEXT_WINDOW` 优先级最高。`UST_MAX_OUTPUT_TOKENS` 单独控制一次生成的请求额度。[DeepSeek 模型规格](https://api-docs.deepseek.com/quick_start/pricing/)

每次请求前估算系统提示、工具定义和出站消息。触发目标取工作窗口的 80% 与扣除输出和协议预留后的剩余空间中较小的值。已保存的大段写入参数可缩成文件引用。启用 `--context-pool` 时，较早的已归档文件片段和网页摘录可换成可回查的引用。优先处理重复片段和较大的旧结果，每次替换必须缩短请求，到达目标就停。保留最近的工具返回、原始任务、规划黑板、错误和写入回执。同一轮中的后续请求沿用既有替换，减少反复改写前缀。截断文本的完整前缀用于最终拼接，DeepSeek 协议需要的推理块保持完整。[DeepSeek 工具与推理协议](https://api-docs.deepseek.com/guides/thinking_mode/)

`runtime.context_compacted` 记录模型调用编号、压缩前后的估算值和精简项数。压缩后仍超软目标时，`runtime.context_over_target` 记录剩余情况并允许继续。已确认网关总窗口时，可配置 `runtime.providerContextWindow` 或环境变量 `UST_PROVIDER_CONTEXT_WINDOW`。运行时若估算输入加输出与协议预留超过此配置，会记录 `runtime.context_limit_reached` 并在发送前结束。估算与服务端实际计量可能不同。当前的处理是规则裁剪和精确回查，无额外的模型摘要调用。

## 意外断流

在 UST 流式请求中，正常结束由有效的 `finish_reason` 确认。请求中途断开或流过早结束时，运行时不会执行该未完成响应所给出的工具调用。已确认结束但缺少用量帧时，用量记为未知。暂时性传输中断最多在同一次角色执行中重试一次，沿用现有的剩余时间和模型调用预算，并保留中断前完成的工具回执。取消、角色到时、普通请求拒绝和输出达到长度限制按各自路径处理。

`runtime.stream_incomplete`、`runtime.model_call_retry` 和 `runtime.stream_recovered` 记录中断及恢复。请求 ID 可用时进入调用结束事件，便于配合提供方排查。

## 验证与历史复现

最终负责人进入交付阶段时会收到可交付文件的路径、字节数和 SHA-256，以及直接前序角色的交接摘要。完成必要检查后可以用 `board_deliver` 一次提交公开答复与文件清单。运行时核对领取人和文件版本，成功后将回执中的答复交给调用方。缺少文件或版本已变化时，工具返回错误，角色可以继续处理。纯文字任务仍支持直接作答。文件回执验证文件存在及版本，内容正确性需单独验收。

`tests/collaboration.test.ts` 通过脚本化 Pi 模型驱动真实黑板和文件工具。在模型累计 41 次调用、工具累计 37 次调用的用例中，第二个文件连续截断三次，第一次成功写入的文件保持原始内容，两个文件各有一个成功回执。`tests/output-recovery.test.ts` 使用本机模拟流式 API 覆盖续接、取消和供给方协议。以上均为工程回归。

共享平台仍支持定额实验。历史定额模式才使用 `maxModelCalls`、`maxTurns` 和 `maxOutputContinuations` 等次数配置。期中适配器即使收到历史 `--max-model-calls` 参数也只登记参考值。每个角色默认执行时限为 180 秒；`--stream-idle-ms 0` 可关闭单次流的空闲中止。两版真实成绩需要在相同运行策略下重测。
