# 九次 HKGAI 校准已结束

结论：微型工具交付链路已真实走通；决策完成仅为 **1/2**，整体可靠性仍未验证。A3 持续推理而不返回最终决定的问题保留，G1/G2 暂不推进。不追加容量探测，不重复 A3，不把百万级请求额度设置为正式实验默认值。本轮没有调用 subagent。

本轮九次是配置/传输校准，早先原 G1 的两次 1024-token 失败另计，不能合并改写成绩。四次只读 metadata GET 也单独记录。全部请求使用当前 HKGAI 部署 `t2_hkgai-v3_fp8_1m_e7`、同一 API 根地址、temperature=0 和公共 PiRuntime；没有客户端 HTTP 重试。

## 逐次结果

时间为单次模型请求区间，包含等待，不能当作纯推理耗时。输出/推理 token 只采用服务明确报告的数字。

| 次序 | 请求 | HTTP | 结束 | 秒 | 输出 token | 其中推理 | 观察 |
| ---: | --- | ---: | --- | ---: | ---: | ---: | --- |
| 1 | 网关范围探针 | 500 | error | 8.327 | unavailable | unavailable | `max_tokens is invalid`，没有容量声明 |
| 2 | 后端容量探针 | 400 | error | 8.528 | unavailable | unavailable | 明确声明上下文 1048576；输入与输出共用空间 |
| 3 | 大额度短 JSON | 200 | stop | 7.725 | 27 | 20 | 接受 max_tokens=1044480，返回完整 `{"ok":true}` |
| 4 | 省略 max_tokens | 200 | stop | 7.175 | 27 | 20 | 默认请求可用；默认额度数值仍未知 |
| 5 | 新校准 A2-bound | 200 | stop | 21.312 | 6268 | 6027 | 完整 JSON、schema、candidateHash 通过；语义拒收 |
| 6 | 新校准 A3-bound | 200 | 客户端取消 | 179.969 | unavailable | unavailable | 180 秒截止，仅 reasoning，无 content，无最终 finish_reason/DONE |
| 7 | 微型 edit_file | 200 | tool_calls | 8.274 | 131 | 0 | 原始参数 177 bytes，完整且通过校验，实际改版 |
| 8 | 微型 run_checks | 200 | tool_calls | 8.160 | 109 | 17 | 参数 102 bytes，公开检查通过，无提交副作用 |
| 9 | 微型 check_submit | 200 | tool_calls | 0.849 | 76 | 0 | 参数 84 bytes，公开通过并签发真实 root receipt |

三次工具请求均为 `jsonComplete=true / parsedArgumentsMatch=true / integrityValid=true / allowed=true`，不是用文件存在代替交付。最终源码 hash 为 `91c1b075736bf4a810754c4db1561a937b76e4c8fe4d049f514e20475cc43393`。这只是公开 identity-function 工具校准，没有独立 benchmark 评分，不能推广为解题正确率或三方法效果。

工具凭据在运行期由 PiRuntime 和 runExperiment 使用服务 authority 验签；这个微型入口没有持久化 authority 公钥，因此当前离线汇总只能核对封存、凭据字段和运行路径，不能离线独立重验这一份签名。保留该局限，后续离线改动补存公钥，不重跑本轮补证。A2 reason 中关于 hidden correctness 的句子也是模型判断，并非新评分；本轮没有读取隐藏用例。

九次中六次有完整 provider usage：**input=14122、output=6638、total=20760、reasoning=6084**，均为已知部分小计。两次参数拒绝和 A3 取消没有 usage，不能补零、估算完整费用或将记录中的数字零解释为免费。精确费用 unavailable。模型请求区间总和约 250.319 秒；整个分段执行窗口还含离线修正与等待，不做效率结论。

## 容量与默认行为的已知范围

| 项目 | 本轮支持的结论 | 仍未知的内容 |
| --- | --- | --- |
| context | 当前服务明确声明 1048576 tokens | 后端修订、该值是否长期不变 |
| output 请求额度 | 一次短请求接受 1044480；其他请求按输入大小缩减 | 独立的固有输出最大值、生成百万 token 的质量或实际能力 |
| max_tokens 默认 | 省略参数可完成本次短 JSON | 默认上限的数值，是否随模型/部署改变 |
| thinking 默认 | 本次文本决策实际返回 `reasoning`，并报告 reasoning_tokens | 关闭/限额参数、字段是否透传、该部署支持哪些取值 |
| 输出格式约束 | content 中正常 JSON 可被本地 schema/hash 校验 | API `response_format`、强制工具选择或严格 schema 解码的支持 |
| 本地 thinkingLevel | Pi 配置为 off | 它不是发往服务的关闭思考命令 |

本轮没有发送 `reasoning_effort`、`thinking`、`chat_template_kwargs` 或 `response_format`。当前 wireStream 是显式字段构造，不会自动透传任意 SDK/配置扩展；在 JSON 配置里写这些字段也不会使其生效。因此不能宣称思考控制或受约束输出已经可用。不能仅因 API 返回 200 就认定某个未知字段有效，更不能把隐藏 reasoning 输出当作停止计算。

## A3 的证据与诊断边界

A3 在 HTTP 200 后开始 `thinking_start`，约 8.665 秒取得首个更新，随后直到本地截止都没有 content。保留的 wire 计量为 **300686 UTF-16 单位、300686 UTF-8 bytes 的 reasoning**，content/tool_arguments 均为 0；结束是 aborted，服务最终 usage 不可用。没有工具执行或编辑副作用。这说明客户端没有收到最终内容，并不是 JSON 已到达却仅在本地 parse 失败；仍不能排除服务的思考模板/解析器没有转入最终通道。

A2 则在同一适配器中正常结束，输出 6268 中 reasoning=6027，差值 241。该差值是 completion 减 reasoning，不另行伪造逐内容 token 切分。这证明服务可以从推理转入 JSON，也证明本次小工具交付没有依赖百万级生成量；不能据此追补旧两次 1024-token 失败的分通道消耗。

两次 bound 输入都正确分离 owner 与 candidate 的 hash/语法，但仍同时包含两个完整程序。A2 输入 18832 bytes，candidate 8308 bytes / 246 行；A3 输入 21306 bytes，candidate 10718 bytes / 308 行。二者 owner 旧程序均 7006 bytes、语法 invalid（第 187 行），candidate 均 valid；规格均 1085 bytes。A3 输入只大约增加 13.1%，不是上下文接近上限，也不能把候选长度差当作已证实原因。

优先排查如下，均是可检验假设，不是模型内部因果结论：

1. **阶段指令范围。** 通用 system prompt 要求“solve original task”，决策 prompt 又要求审核完整程序；没有明确“发现一个阻塞即结束、未知可拒收”，可能鼓励穷尽审计。
2. **思考控制路径。** 本地 off 没有生成服务控制字段。默认推理可能没有独立预算，不能用更大 completion 上限解决结束策略。
3. **服务端通道切换。** 尚未确认实际模型模板、reasoning parser 和控制字段。A3 可能是长推理、重复或模板切换异常，现有长度/摘要无法区分。原始推理正文未默认持久化，不据长度编造“死循环”内容。
4. **约束只在文本中。** 当前 schema 是提示与事后验证，不是服务端生成约束；即使未来支持 JSON schema，它也可能只约束最终内容而不能终止推理。

## 查证思考与格式控制

[HKGAI 官方指南](https://hkgai-studio.prod.hkchat.app/en/docs/modelhub)的模型详情/集成需要门户登录，当前 `/v1/models` 不披露这些参数。没有当前部署的官方参数规格，因此“实际支持”仍是未验证。

[New API 文档](https://doc.newapi.pro/api/openai-chat/)列出 reasoning_effort 和 response_format，但其说明有模型适用范围，不能移植成 HKGAI 的能力声明。[vLLM 思考文档](https://docs.vllm.ai/en/latest/features/reasoning_outputs/)说明关闭思考是否有效取决于模型模板，且隐藏推理输出不会停止推理计算；[结构化输出文档](https://docs.vllm.ai/en/stable/features/structured_outputs/)也区分最终答案约束与推理阶段。它们仅用于设计参数核验，不能证明当前部署使用该版本或支持相应控制。

最小修正与下一份有界验证方案见 [decision-minimal-validation-plan](a3-decision-minimal-validation-plan-2026-11-06.md)。本轮不再调用模型。

## 复现与证据

汇总器只读记录、核验封存，不读隐藏评分、不调用模型；输出使用独占文件，不覆盖既有结果：

```sh
python3 evaluation/analysis/summarize-hkgai-execution.py --root runs/hkgai-execution-configuration-2026-11-06 --out runs/hkgai-execution-configuration-2026-11-06/NEW_SUMMARY.json
```

[最终机器汇总](../../../runs/hkgai-execution-configuration-2026-11-06/calibration-summary-final.json)及 sidecar 记录全部九行请求、每次实际额度、通道摘要、usage/结束原因、plan/source/hash、候选输入和诊断；核验 **73 个封存文件**。三计划 SHA256 依次为：

- `ec024290aece3e7edffe011bef6b858d73087f137f44c740df69ea294ce973dc`：1 次，源码 b221a90。
- `dcc241e94323c4e95f89c0842aef89e684882bd51401e135e2e4044e4ef5dc2b`：5 次，源码 284c354。
- `24fb55fb033193379d1915cdc282d3463cbf6cdf71878360f2fd7af190e673b3`：3 次，源码 2f35f8a。

最新相关完整离线 check 为 **129/129**，构建通过；demo/成员示例通过的日志单列保留。loopback 测试、mock 调用与这九次 provider 请求分别报告。原 G1 ed7fb… 的计划与两份失败单元封存保持，准备但未执行的 4096 计划也不重放。分支仍为 ZiruiHuang，无依赖升级、push 或合并。
