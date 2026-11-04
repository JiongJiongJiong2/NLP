# 时间预算对照：冻结前工程验证

2026-11-04。实现提交 e64f602，测试与预先计划提交 b36b4f5；分支 ZiruiHuang。公共 Pi runtime、依赖锁、原任务内容和隐藏评分器均未修改。单 Agent 开发域的内部超时现在跟随任务包整题时间，其他方法保留原入口；v2 默认 current 保持原时间和调度阈值。

最终 `npm run check` 退出 0：类型检查、evaluation 类型检查、91/91 测试、构建全部通过。新增八项测试覆盖 profile 默认值与独立不可变状态、C 预留公式与原调用/派发门槛、实际 phase cap 与正负交付、提示秒数与纯日志边界、整题取消保留已知调用及候选、阶段工厂和外部取消、S600 内部超时、30 次交错矩阵及重复执行拒绝。短时限测试因初始化先于模型开始导致零消耗的首次测试失败已修正为可覆盖进行中取消的短时限；这未涉及真实 API。

`npm run demo` 离线完成两题、四次逻辑调用；`npm run example:member` 也完成两题、四次逻辑调用。分别留在 runs/2026-11-04T12-35-42-249Z-9c053ff4 和 runs/member-example-1793795742688-bc8585c7。

新编排入口实际运行完整 **30 次脚本夹具**，五条件各 6/6 独立验收通过。A/B/C 各 48 次合计逻辑调用，S180/S600 各 30 次；每题仍受统一 32 次上限。协作组每条件四次完整正式合同链路，控制题直接完成；这些行为由脚本指定，不是自主合作或模型能力。

完整冻结矩阵：[time-engineering/matrix-d5ad40c8-aeea-4546-bc6b-42006358c843](../../../runs/time-engineering/matrix-d5ad40c8-aeea-4546-bc6b-42006358c843)。其中 [机器汇总](../../../runs/time-engineering/matrix-d5ad40c8-aeea-4546-bc6b-42006358c843/summary.json) 已由新分析脚本成功生成，逐个核验 completion seal 和计划身份。各 suite 的 grading-* 保存独立评分。

另用 C 的 600 秒派生任务包执行错误交付夹具，独立评分 **1/3**，只有正确控制题通过；错误候选未被公开接受或导入。证据：[负例套件](../../../runs/time-engineering-invalid/local-bounty-v2-bbaf4664-1e74-447a-85ee-e2ed57e88cc4)，[评分](../../../runs/time-engineering-invalid/local-bounty-v2-bbaf4664-1e74-447a-85ee-e2ed57e88cc4/grading-bdc93721-e2db-4c3b-91da-e39d9f7cb8a3/summary.json)。旧默认正负验证仍由原测试保留。

工程矩阵与负例对应运行时源码 b36b4f5，工作区干净。真实 30 次矩阵将在本记录提交、源码冻结后另建目录；本记录不包含真实能力结果，不能用离线分数代替真实运行。
