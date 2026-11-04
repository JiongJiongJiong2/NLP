# 时间预算对照交接

本轮预定 30 次真实根尝试已全部完成、冻结、独立评分。不要再执行已用过的真实计划，不因为零交付或低分追加尝试。没有工作过程中的 Codex subagent、其他新对话或实验并行；被测系统 A/B/C 正常保留。模型密钥仅在被忽略的 .env，不能打印或提交。

个人分支 **ZiruiHuang**。上一轮 b8355f4 已推送到该远端分支；依用户要求删除了远端 codex/bounty-v2 和本地 codex/bounty-v1/v2 引用，历史提交仍在个人分支中。公共 develop 保留。本轮新实现、验证和结果为本地提交，不自动 push/合并。

## 完成内容与定位

- [运行前计划](time-ablation-plan.md)：五条件、30 次固定交错顺序、时间预留、960 次逻辑调用上限和故障停止规则。
- [工程验证](time-ablation-validation.md)：check 91/91、demo、成员示例通过；完整脚本矩阵 30/30、错误交付 1/3。夹具不是模型能力结果。
- [真实结果报告](time-ablation-results-2026-11-04.md)：全部 30 次逐题记录、四个问题、完整异常和合作链路证据。
- [真实矩阵](../../../runs/bounty-v2-time-live/matrix-7b96f17d-5167-4b48-9ad6-2b97d81479ef)，[机器汇总](../../../runs/bounty-v2-time-live/matrix-7b96f17d-5167-4b48-9ad6-2b97d81479ef/summary.json) 与 .sha256；计划与每个 completion 均有哈希。

实现 e64f602；测试/计划 b36b4f5；验证记录与实际冻结源码 **98bf8806f878992afb1d1fdde0a1967c25ddc70f**；运行完成后分析字段补充 38f03c3。全部真实 manifest 源码一致、dirty=false；分析器后来只补充派生报告字段，不改变原运行或评分。

时间参数位于 [v2-timing.ts](../../../src/strategies/bounty/v2-timing.ts)，按实例创建并深冻结。默认 current 与原 v2 相同；relaxed 只改变阶段秒数与相应时间门槛。C 帮助预留 300 秒，初始 offer 要求超过 390 秒，公式见计划。原 180 秒租约够用，调用/轮次/派发/交付语义未放宽。新增资源诊断只写日志，没有额外模型反馈。

[time-ablation.ts](../../../evaluation/time-ablation.ts) 是有限实验入口，准备和执行分开，独占开始标记防重跑，每次根尝试核对冻结源码。生成仅 limits 不同的题包；每条件/重复独立 suite。认证错误或连续三次明确服务故障会停，保留已发生记录；本轮没有触发外部阻塞。记录中的 terminated 是未知原因的根执行失败，没有静默重试或归为可剔除故障。

[run-suite.ts](../../../evaluation/run-suite.ts) 接 timing profile，并让 cooperation-dev 的 single 内部 timeout 跟随 TaskPackage.limits.wallTimeMs；S600 真实生效 600 秒，不沿用旧内部 180 秒。单 Agent 无阶段切片。默认 CLI、Pi runtime、锁文件、原任务及评分器没有改动；新增 npm 脚本属于 evaluation 入口。

## 真实结论与限制

| 条件 | 正确数 | 实际调用 | 阶段时间超时 | 正式发单 | 提交 / 接受 / 整合 |
| --- | ---: | ---: | ---: | ---: | --- |
| A：180/current | 3/6 | 50 | 6 | 0 | 0 / 0 / 0 |
| B：600/current | 3/6 | 66 | 10 | 2 | 0 / 0 / 0 |
| C：600/relaxed | 4/6 | 55 | 0 | 1 | 0 / 0 / 0 |
| S180 | 4/6 | 46 | 不适用；整题超时 2 | 0 | 0 / 0 / 0 |
| S600 | 1/6 | 68 | 不适用 | 0 | 0 / 0 / 0 |

合计 285 次逻辑调用，所有 30 次已发生且冻结，未运行 0；未知 token、费用、HTTP 重试数不填零。只有三个独立任务，不能将重复当作新增题目。

B 比 A 没增加正确数，出现两次正式求助。C 比 B 多通过一次有理数任务，消除了时间超时，仍保留四/六次调用限制；所有条件的 JSON Patch 都为 0/2。S600 的两次有理数失败发生在 180 秒之前，原因是输出上限；另有 terminated 和 32 次调用耗尽，不能将差异直接归为时间的因果效应。C 与 S180 同为 4/6，不支持非劣、统计等价或普遍优越。

顺序 **23、27、28** 是正式求助案例：B 两次、C 一次。两名同行均自愿 bid，B 被认领派发；B 的两次 helper 45 秒超时，C 的 helper 84.393 秒触及六次调用。三个 helper 都没有 run_public 或 submit_bounty。后续再求助均被 dispatch_capacity 拦截，当时仍剩 422–494 秒及 15–16 次调用。没有完整真实交付—验证—整合链路成功。

模型中间产生的提案是咨询，不能算作正式悬赏；原始辅助文件不能当作已交付候选。公开通过也不能替代独立评分：顺序 18/24/30 根执行完成且最终哈希公开通过，仍独立失败。顺序 5/13/17 根执行失败，即使公开通过，原评分规则仍记 execution_failed。未读取隐藏测试来诊断或修复这些答案。

## 怎样复核

使用 Node 22；本机临时工具链位于 /private/tmp/nlp-bounty-toolchain/node_modules/.bin，系统 Node 未替换。无需再调用真实模型即可重建汇总：

```sh
python3 evaluation/analysis/summarize-time.py --matrix runs/bounty-v2-time-live/matrix-7b96f17d-5167-4b48-9ad6-2b97d81479ef --out /private/tmp/time-summary.json
npm run check
npm run demo
npm run example:member
```

分析器仅读取封存的公共执行材料和评分汇总，不加载隐藏测试或请求模型。每个 suite 当前恰有一份 grading 汇总；再次评分会新增 grading-*，分析器会因多份汇总拒绝静默择一。需要再评分时另存/显式选择结果并说明用途，不能把反复评分误称重复模型实验。新的模型试验必须另行固定新计划，不复用已有 execution-started 标记。

最小下一步建议：用上述三次真实发单时的公共源码快照，保持模型、六次调用、120 秒、原规格和验收不变，**只改变 helper 工具集**，比较原工具路径与写候选/公开检查/提交的精简路径。它是既有合同后的协议对照，不是自主发单成绩，也不自动实现局部交付或 v3。确认交付链路后，再单独研究停止与公开验证覆盖；不要同时增加调用、轮次或输出上限，不使用隐藏反馈。尚不能声称悬赏有效、同模型互补已证明、反证/演化或外部 benchmark 已接入。
