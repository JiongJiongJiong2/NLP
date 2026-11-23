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

每次请求前估算系统提示、工具定义和实际要发送的消息。当估算输入达到工作窗口的 80%，或挤占了为输出和协议预留的空间，就精简历史。已成功保存的大段写入参数可缩成文件引用。较早的长文件读取、已完成任务读取、工作记忆读取和工作黑板读取可缩成可重读的工具名及参数。原始任务、规划所需的请求、最新一轮工具结果、错误、文件回执和网页证据保留。截断文本的完整前缀用于最终拼接，模型在压力下看到末尾以便续写。DeepSeek 工具协议要求回传的推理块保持完整。[DeepSeek 工具与推理协议](https://api-docs.deepseek.com/guides/thinking_mode/)

`runtime.context_compacted` 含发起请求的模型调用编号、压缩前后估算 token、精简项数。它们用于比较请求大小，计费以服务方用量为准。工作窗口用于触发整理，整理后继续用配置的单次输出额度发起请求。保留的信息仍可能超过服务端硬窗口，服务端的错误会进入报告。当前没有额外的模型摘要调用。若长任务主要积累的是不可重读的决策，值得单独评估语义摘要能否保留原约束、待办和验收依据。

## 验证与历史复现

`tests/collaboration.test.ts` 通过脚本化 Pi 模型驱动真实黑板和文件工具。在模型累计 41 次调用、工具累计 37 次调用的用例中，第二个文件连续截断三次，第一次成功写入的文件保持原始内容，两个文件各有一个成功回执。`tests/output-recovery.test.ts` 使用本机模拟流式 API 覆盖续接、取消和供给方协议。以上均为工程回归。

共享平台仍支持定额实验。历史定额模式才使用 `maxModelCalls`、`maxTurns` 和 `maxOutputContinuations` 等次数配置。期中适配器即使收到历史 `--max-model-calls` 参数也只登记参考值。每个角色默认执行时限为 180 秒；`--stream-idle-ms 0` 可关闭单次流的空闲中止。两版真实成绩需要在相同运行策略下重测。
