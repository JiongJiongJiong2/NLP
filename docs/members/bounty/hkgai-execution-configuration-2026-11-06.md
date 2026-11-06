# HKGAI 执行配置与通道校准

**本轮已关闭：9 次真实请求全部结束，不再运行本文的历史命令。** 工具交付通过，决策完成 1/2，A3 超时保留，G1/G2 未放行。最终事实见[九次汇总](hkgai-nine-call-summary-2026-11-06.md)，下一步仅审查[最小修正建议](a3-decision-minimal-validation-plan-2026-11-06.md)。本次被接受的百万级额度不是正式实验默认值。

后端阶段实际结果：服务明确声明 context=1048576；短 JSON 请求接受输出额度 1044480，未发送 max_tokens 的默认请求也正常返回。两者都产生了推理，不能把 Pi 的 off 当服务端关闭。A2 完整 JSON 的服务 usage 为 completion=6268、reasoning=6027。A3 在 180 秒持续输出 reasoning 后取消，没有 content；记录 reasoning=300686 UTF-16 单位/UTF-8 字节，最终 usage unavailable，不能据此换算 token 或费用。该失败保留，不再次尝试 A3。后端计划 dcc241… 的新增请求为 5，加第一份的 1，共已用 6。

为完成独立工具观察，新增 `evaluation:hkgai-tools` 入口只使用剩余最多 3 次，绑定两份已结束 execution 和容量证据的精确哈希；合计仍不超过 9 次。不重跑容量、默认参数或决策单元，不运行 G1/G2。完整离线检查更新为 **129/129**，含真实 CLI → Pi → service → signed root receipt 的 mock 接入；证据在 `runs/hkgai-execution-configuration-2026-11-06/offline-tool-validation`。

```sh
npm run evaluation:hkgai-tools -- --action plan --id hkgai-tool-parameters-2026-11-06
npm run evaluation:hkgai-tools -- --action dry-run --plan runs/hkgai-execution-configuration-2026-11-06/hkgai-tool-parameters-2026-11-06
npm run evaluation:hkgai-tools -- --action run --plan runs/hkgai-execution-configuration-2026-11-06/hkgai-tool-parameters-2026-11-06 --live-opt-in NEW_TOOL_PLAN_SHA256
```

当前续行条件：第一份 ec024… 校准计划已经在第 1 次请求停止并封存，网关返回 HTTP 500 / new_api_error / invalid_request / max_tokens is invalid，未披露容量。下述 9 次是两个计划合计上限；修正后的 v2 policy 最多再调用 8 次，微型工具阶段上限相应从 4 缩为 3。第一份失败不覆盖、不重放。当前新计划 ID 使用 `hkgai-execution-backend-validation-2026-11-06`，不要复用已执行的 `hkgai-execution-live-2026-11-06`。

第一探针 2147483647 超出了 [New API 公开验证器](https://github.com/QuantumNous/new-api/blob/c9943d37ad93477dd937fc4901cc3c4e0fd8aaab/relay/helper/valid_request.go)中的通用整数范围。该来源解释了匹配的错误，但不能证明当前网关版本。新的单次容量探针改为 1048576，属于普通整数范围；这仍是待验证请求值，不是宣称 1m 部署名等于真实容量。v2 在真实请求前校验第一份计划的 execution SHA256 和 1 次真实请求，防止重新获得总额度。其余派生规则、180 秒决策和 300 秒工具时限不变。

用户要求先核实部署能力、修复传输和计量，再开展小规模真实校准；不调用 subagent。原 G1 的两次 length 失败、原 ed7fb… 计划和其封存/评分保留。后续准备的 4096 计划未执行，现暂停，不把 1024、4096、8192 或模型名中的 1m 当作固有能力证据。

当前 `/v1/models` 确认模型为 `t2_hkgai-v3_fp8_1m_e7`，但没有 context/output 字段；`/openapi.json`、`/get_model_info`、`/version` 返回 404。四次只读元数据查询不是生成请求。记录见 [metadata-discovery.json](../../../runs/hkgai-execution-configuration-2026-11-06/metadata-discovery.json)。

[官方模型指南](https://hkgai-studio.prod.hkchat.app/en/docs/modelhub)说明部署目录及模型详情可能变化，不能把另一个网关或模型名的规格移植到当前部署。[官方目录索引](https://hkgai-studio.prod.hkchat.app/llms.txt)将模型详情和模型集成标为需登录；本机浏览器也确认需要登录。用户没有部署规格，明确要求通过测试核实。

## 实际修复与离线验收

发现旧 wireStream 没有处理 reasoning_content。现在按固定 Pi 的 reasoning_content / reasoning / reasoning_text 顺序保留为独立 thinking 块，避免合并进决策 JSON。内部模型历史可在工具续轮携带该块；默认日志只保存长度与摘要。content、推理字段和原始工具参数分别计数，服务 usage 中的数字分项另存。旧失败中推理通道的具体长度没有记录，不能追补或断言两次 1024 全部消耗在推理。

增加显式额度/服务默认两种请求方式，以及按本次消息和工具大小估算上下文余量的可选策略。移除新计划创建器中人为设置的 8192 校验顶，不改变原冻结计划。上下文和输出配置都是调用方预算，服务上限的声明与实测接受范围分别记录。原工具参数校验保持 fail-closed，残缺 JSON 不执行。

完整离线 check **128/128 通过**，demo 与成员示例通过。真实 loopback SSE 测试验证推理/内容/工具交错、工具续轮、usage、默认省略 max_tokens、高额度传递和上下文不足时请求前拒绝。实际校准 CLI 的完整 mock 流程为 8 次合成调用、0 HTTP，微型工具任务获得真实本地服务凭据；这不是模型成绩。日志位于 [offline-validation-final](../../../runs/hkgai-execution-configuration-2026-11-06/offline-validation-final)。初次离线测试失败日志也保留：测试将可恢复代码阶段误按单次请求断言，改为明确的单次测试配置后完整通过。

## 小规模真实校准

新入口 `evaluation:hkgai-execution`，最多 **9 次新增逻辑调用及 HTTP 尝试**，无 SDK/整题重试，全部经过公共 PiRuntime：

1. 一次超额参数验证探测，短 JSON 任务，max_tokens=2147483647 只作为校验探针，60 秒。期待服务在推理前明确拒绝并说明容量，不能把探针值当模型能力。
2. 一次足够大的输出参数校验/短回答，120 秒。依服务声明的 context/max output 选择额度；若只披露 context，则在其内预留空间进行一次接受性验证。接受值只称操作额度，不能证明固有输出最大值。
3. 一次不发送 max_tokens 的默认行为检查，120 秒；其他未发送参数列入遥测，不伪称关闭了 thinking。
4. 两次公开历史候选 bound 决策，各一次调用、180 秒；验证完整 JSON、schema、候选哈希和类型化一致性。不是旧 G1 的续跑，不运行 B。
5. 一次微型公开 identity-function 工具任务，最多四次调用、合计 300 秒；使用相同五工具，检查完整编辑参数、public run_checks 和正式 check_submit。无隐藏评分。

高额度不要求生成满额。真实输出、服务 usage 和 finish_reason 决定观察结果，HTTP 尝试与实际 token 分开报告。若服务未披露可用 context、认证/传输失败、校验响应无法解释、决策/工具不完整，则停止并保留未运行项，不追加小幅加额度试跑。每次模型请求先独占落盘预留；execution-started 禁止重放，崩溃不删除标记、不退款。

新机器 plan 需在干净提交上生成，明确绑定代码、配置、公开候选、确定的派生规则和 9 次上限。用户当前明确要求的这次有界校准可执行；不沿用旧 G1 的 49 次额度，也不授权 G2。

```sh
# Node 22/24；plan/dry-run 不读取 .env、不发模型请求
npm run evaluation:hkgai-execution -- --action plan --id hkgai-execution-live-2026-11-06
npm run evaluation:hkgai-execution -- --action dry-run --plan runs/hkgai-execution-configuration-2026-11-06/hkgai-execution-live-2026-11-06
# 真实 run 使用新 plan.json.sha256 的完整值；独占执行，无恢复重放
npm run evaluation:hkgai-execution -- --action run --plan runs/hkgai-execution-configuration-2026-11-06/hkgai-execution-live-2026-11-06 --live-opt-in NEW_PLAN_SHA256
```

校准结束后，结果以目录中的 execution.json、derived-capabilities.json、逐单元封存和通道遥测为准。single/fixed/bounty 的后续比较需采用同一经核实配置、工具与预算并另行冻结；当前不发起比较。
