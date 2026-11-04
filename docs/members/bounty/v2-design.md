# 普通悬赏 v2：依据与边界

基于 2026-11-04 已冻结的 15 次真实 HKGAI 尝试进行分析。`evaluation/analysis/analyze-v1.py` 只读取公共事件与执行报告，不加载 grader、隐藏测试或答案；输出为 runs/bounty-v2-v1-analysis.json。

五次 bounty 的 owner 均曾使公开检查通过，发单数为零。四个正常结束的 owner 汇总都声称已完成；第五次 owner 已完成后，在冗余的最终轮等待响应直至总超时。v1 没有明确记录考虑过哪些合作选择，因此不能把零发单完全解释为没有合作需求或模型拒绝合作。调度也只看一次 owner 工作之后的 board，没有继续工作—再次决策循环。

三次总超时中，最后未闭合的 assistant 消息等待约为 120.2、171.7、147.9 秒，没有后续完整响应。旧日志无法确定网络、网关、后端或 SDK 原因。另有四个固定分工阶段触及六次调用上限，其中部分已经写入并检查正确候选，但未在限额前结束自然语言总结。不能把这些执行问题都解释为协作机制失败。

## 显式、可拒绝的合作选择

v2 的 owner 决策为严格 JSON：continue、request_help、finish、stop，均需 reason；求助还需具体 description。决策只看原目标、当前候选、不可变公开样例/检查、已发表合同和真实剩余资源。公开通过并不代表全规格正确，模型可请求独立实现或复核，也可直接完成。没有基于隐藏结果的触发规则，没有强制发单或自报信心拍卖。

每名其他 Agent 独立返回 bid/decline 与理由，bid 需具体 plan。调度器在合格意愿中固定轮换选择，建立原账本租约，并把发单时的 owner 快照导入 helper。helper 的 submit 只提交实际文件证据；程序公开 verifier 绑定原目标和哈希验证。通过只表示公开交付有效。

owner 随后显式选择 integrate/reject。v2 禁用原来的自动导入；拒绝或无效交付不会自动替换 owner 文件。公开信用与 owner 是否整合、最终隐藏验收是不同事件。模型原有正常纠错能力仍保留。协调操作由程序应用已验证的模型 JSON 决策，单独记 coordinationOperations，不伪造 Pi toolCalls。

首轮真实试跑发现纯 JSON 决策仍能调用 runtime 继承的通用工具，导致单次决策额度耗尽。修正版在 decision/bid/integrate/final 阶段显式禁用通用工具，仅把完整公开状态提供给模型；owner_work/solve 的文件与执行权限保持原配置。首轮结果保留，修正版另建运行目录，不修改题目、隐藏评分或整题预算。

## 有界循环与统一预算

保持同一 HKGAI 模型和每题 32 次逻辑调用、180 秒上限；一题只有一个 runExperiment，全队所有决策/接单/修复/整合/最终调用都在同一计量入口。原配置 maxTasks=12 不增加；最多 11 个探索阶段加一个真实根执行、3 个 owner 工作轮、2 次请求，连续无进展会停止。未知用量保持未知。

| 阶段 | 调用上限 | 墙钟上限 |
| --- | --- | --- |
| owner 决策 | 1，协议错误最多一次计费纠正 | 15 秒/次 |
| owner 工作 | 4 | 35 秒 |
| 各成员接单决策 | 1 | 12 秒 |
| helper 交付 | 6 | 45 秒 |
| owner 整合决策 | 1 | 12 秒 |
| 最终根结果 | 2 | 25 秒 |

每个阶段实际取阶段限额、全队剩余限额及总 deadline 的最小值。探索始终预留两次调用和 25 秒用于根结果；资源不足时明确拒绝创建无法服务的合同。阶段取消不取消整题，整题取消则终止后续派发。未提交的租约会取消以释放工人。最终结果仍来自真实根 runtime。

phases.json 记录每阶段的角色、上限、实际墙钟/模型等待/工具耗时、调用数、状态和阶段超时；cooperation.json 记录决策、服务验证耗时、请求数、停止原因。运行时另记 SDK request/progress/end/interruption，无内容泄漏；first_update 不当作网络 first-byte。

## 独立开发验证

新建 cooperation-dev-v2 数据域，不改变先前五题或其评分器。三题为已正确的滑窗求和控制、精确有理数表达式解析、不可变 JSON Patch。均为独立开发家族、相同 32/180 整题预算。控制题允许直接完成；另外两题有多个公开可检查的实现要求。任务说明不要求发单。

先用显式标记的脚本化 Pi 工具夹具验证正常链路、无需帮助、拒单、无效交付、拒绝整合、无进展、协议错误与资源耗尽；这些不是模型能力分。然后冻结策略和三题清单，用真实 HKGAI 各运行一次，保留全部未求助和失败尝试。若未观察到真实求助，不宣称真实链路已验证；额外开发试跑须另存条件，不能覆盖首次结果或改变旧题。

```sh
npm run evaluation:run -- --track cooperation-dev --method bounty-v2 --fixture
npm run evaluation:run -- --track cooperation-dev --method bounty-v2 --config configs/bounty/hkgai-v2.json
npm run evaluation:score -- --suite ACTUAL_FROZEN_SUITE_DIRECTORY
```

v1 和默认离线 demo 保留；新增开发评分器独立，原 code-v1 scorer identity 不改变。公共 runtime 遥测与成员控制器分开提交。此阶段不实现反证、记忆演化或外部 benchmark。
