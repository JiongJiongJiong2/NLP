# 输出上限与截断恢复

真实 UST 配置的单次回复上限由 4096 提高到 16384 tokens；Mid_Test 删除原先固定为 8192 的覆盖，改为继承同一配置。Mock 的单次上限仍为 1024。这个值是请求给网关的上限，实际可用上限取决于服务商和模型，不能承诺永不截断。

`runtime.maxOutputContinuations` 默认 2，允许 0–5；0 关闭自动续接。可在 `configs/ust.example.json` 修改，或在被忽略的本地 `.env` 设置：

```dotenv
UST_MAX_OUTPUT_TOKENS=16384
UST_MAX_OUTPUT_CONTINUATIONS=2
```

输出上限必须为正整数且不大于配置的 `contextWindow`。两个环境变量只覆盖 UST，网页与 Mid_Test 均在解析配置时读取；已启动的网页服务需要重启。不会自动扩大上下文窗口或推断网关支持的模型参数。

PiRuntime 收到 `stopReason=length` 后，在同一个 Pi Agent、同一份工具状态及任务身份中续接。纯文字保留前缀，要求模型从断点继续，最终按顺序拼接文本；不会凭启发式删除重复段落。若模型自行重复内容，仍需交付审查。

截断响应中的整批工具调用在进入 Pi 执行循环前被移除，包括看似有效的参数，防止不完整文件写入。恢复提示要求用更小的完整调用补做；之前成功完成的工具及其结果保留，不自动重放。文件已经写入、仅最终回复被截断时，续接不创建新的工作区或重新构建产物。

续接仍计入原任务的 `maxTurns`、运行的剩余 `maxModelCalls` 和同一个 `timeoutMs`，不会重置任一预算。每个真实响应的已知 token 用量累计一次。仅对输出截断续接，认证错误、网络错误和取消不会进入此恢复循环。

续接请求优先用上一响应的实际输入/输出用量估算已占上下文，再估算新增消息并预留 256 tokens；无用量时使用保守的文字估算。剩余空间较少时降低该次输出额度，空间不足时在再次发送前停止。它不是精确分词器，网关仍可能报告上下文不足；不会静默丢弃任务、历史文件或工具结果来挤出空间。

结果增加可选的 `outputRecovery: { truncations, continuations }`。耗尽恢复次数、预算、上下文或超时后仍为 `failed`，已收集的不完整文字保存在可选 `partialAnswer`，`answer` 为空。部分产物与部分回复不构成成功或正确性证明。所有结果与计量继续由原报告保存，不改写历史失败记录。

新增 `runtime.output_truncated`、`runtime.output_continuation`、`runtime.output_recovered`、`runtime.output_tokens_adjusted` 事件；外层保持 `TraceEvent.schemaVersion=1`，原事件含义保持兼容。日志事件只包含恢复计数和预算等元数据，不包含回复正文。

离线回归在 `tests/output-recovery.test.ts`：使用本机模拟流式 API 验证文本拼接、文件只写一次、截断工具批次不执行、预算/次数/超时/取消、上下文空间和配置覆盖。工程通过不代表 Mid_Test 六题交付已通过独立验收。
