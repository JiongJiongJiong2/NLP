# G1 按新布局执行门槛停止

用户于本聊天明确授权原 G1 六单元计划，保留 A 组人工复核。原计划 SHA256 为 `ed7fb30726c771b082b325b619926964d2480bda62fcf91afdbef64ed3c85240`，冻结源码为 `72a6db15a6500403713c03fc2a1b552cb5368569`。真实执行窗口为香港时间 2026-11-06 20:32:55–20:33:18。未调用 subagent、创建聊天、push 或合并。

原计划目录：[foundation-repair-g1-2026-11-05](../../../runs/foundation-repair-plans/foundation-repair-g1-2026-11-05)。授权、执行、评分、分析分别见目录中的 `operator-authorization.json`、`execution.json`、`grading.json`、`repair-summary.json`，以及各自的日志。封存单元保留原输出和文件哈希，没有重放或改写原计划。

## 实际执行

| 单元 | 布局 | HTTP | 输出 token | 有效决策 | 结果 |
| --- | --- | ---: | ---: | --- | --- |
| A1 | mixed，旧 8 候选 | 1，200 | 1024 | 无 | `wireFinishReason=length`，模型执行失败 |
| A2 | bound，同一候选 | 1，200 | 1024 | 无 | `wireFinishReason=length`，触发 `a_new_execution_gate_failed` |
| A3 | bound，旧 11 候选 | 未运行 | 不适用 | 不适用 | 原停止规则保留 |
| A4 | mixed，同一候选 | 未运行 | 不适用 | 不适用 | 原停止规则保留 |
| B1 | 原始 Patch single | 未运行 | 不适用 | 不适用 | 未进入 B |
| B2 | 历史认领恢复 | 未运行 | 不适用 | 不适用 | 未进入 B |

两次响应均有 DONE、实际 usage 与明确 length 结束原因。共新增 **2 次逻辑调用、2 次 HTTP 尝试**，全局预留也是 2；没有重试。input=11370、output=2048、total=13418 tokens，精确费用 unavailable。两次模型阶段耗时分别为 11.094、11.860 秒，未达到 30 秒阶段时限。CLI 的整体耗时另计为 31.452 秒，包含候选重验、封存与编排。

入口随后完成原有 score 与 summary，二者退出 0。`grading.json` 中 grades 为空：A 不给解题分，B 没有执行。分析器的 `stage=completed` 表示生成了终结记录；实际研究状态是按规则停止，须同时读取 `execution.reason` 和四项 unrun，不能解读为六单元完成或通过。

## 逐项观察

| 观察项 | 本轮证据与适用范围 |
| --- | --- |
| R1 错误恢复 | A 是无工具决策。本轮没有观察到无效工具调用、反馈后纠正或重复错误恢复，不能判断真实恢复表现。 |
| R3 检查后继续 | 没有模型 run_checks；服务对历史候选的重验不算模型自主检查。B 未运行。 |
| R2 版本输入 | A1/A2 的实际输入均把 owner 旧稿 `506ce022…695fd9` 的 `expecting ')'` 第 187 行诊断，与 helper 候选 `0eead131…1db430` 的 valid / public passed 事实分开绑定。 |
| R2 模型理解 | 两次 answer 为空，decision=null，parse 报 INTEGRATION_JSON_INVALID。不能判断候选指代、合法语义拒收或旧语法误归因。 |
| 正式交付 | A 使用历史候选，经本次服务重验产生诊断用 work receipt；这不算本轮模型解题、正式 helper 修复或自主求助。 |
| 根整合 | 没有有效模型整合决定，没有 root receipt；A 只诊断决定，不执行解题整合。 |
| 独立内容 | 未执行 B，独立内容没有新成绩。没有读取或向模型提供隐藏用例。 |

这是冻结输出上限下的执行失败，传输正确报告 length，保护层没有把截断响应当成有效决定。它不证明 R1/R2/R3 的工程实现失效，也不能算修复已获真实验证。当前决策额度不足以完成这两次请求，是后续诊断需要显式改变并冻结的条件；不能只凭提高额度保证版本理解正确。

## 人工复核状态

A2 没有完整决策 JSON 或 reason 原文，A3 未运行，因此没有可供完成 A2/A3 联合人工复核的材料。另有公开事实包 `operator-a-review-packet.json`，分别记录 A2 的真实输出哈希与 A3 的缺失。没有填写 reviewer=human、没有生成假人工结论、没有运行 resume。无需人类从空答案推断“没有误归因”。

## 下一步边界

可另建新诊断计划，把单次决策输出上限由 1024 提高到 4096，保持代码输出 8192、六单元顺序、每阶段调用数、30 秒决策时限、49 新调用上限及人工门槛。新计划的 A 和 B2 整合共同采用被冻结的决策上限；只有提高配置文件的代码输出参数不会改变原来硬编码的决策额度。

新增 `plan --decision-tokens 4096` 只用于创建新计划，run/resume 不接受临时覆盖；无参数的原 v3 默认保持 1024。提高上限可能增加实际 token 消耗，也仍可能受时间、长度或协议限制。新计划需要新授权，原计划未用完的 47 次不能自行转给改变条件后的实验。

原 G1 已明确停止并评分，允许继续离线开发。G2 真实比较需先处理本次决策执行门槛，并按完整新 master plan 单独授权；原 49 次授权不覆盖 G2。

后续配置改动的完整 check 为 **123/123 通过**，demo 和成员示例均通过。真实 npm CLI 的 4096-token 六单元夹具完成 6 单元、13 次合成调用、0 HTTP，B 夹具独立验收 2/2；这些只证明新额度被传到实际 Pi 调用，不能证明真实模型会在额度内完成。日志见 [token-budget-validation](../../../runs/foundation-repair-token-budget-validation-2026-11-06)。更改期间新增真实 provider 请求为 0，总真实请求仍为原计划的 2 次。

新的可审查条件和命令见 [4096-token 新诊断计划](foundation-repair-g1-output-budget-plan-2026-11-06.md)。
