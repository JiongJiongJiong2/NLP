# 2026 年 11 月 22 日软件双题试跑

[试跑报告](report.md)汇总三套系统的执行结果、失败位置和适用限制。[一页验收表](../../../benchmarks/mid-test/comparison-scorecard.md)对应六道老师题目的检查点，[测试设计](../../mid-test-comparison-design.md)说明比较方式。

各目录保存原始会话记录和阶段产物。原始事件和系统自己的工具结果可通过 `events.jsonl` 查询，`session-report.json` 或 `summary.json` 记录对应运行的结束状态。每份文件的 SHA-256 见 [manifest.json](manifest.json)。此次归档复制原文件并扫描凭据，原始事件序号和文件内容保持一致。运行中的思考和对话记录也在其中，供仓库成员核查。

| 目录 | 对应运行 |
| --- | --- |
| [lyj-original](lyj-original/session-report.json) | LYJ 原配置，受控用户答复，关闭思考 |
| [lyj-thinking-5000](lyj-thinking-5000/session-report.json) | 恢复网关默认思考，保留 5,000 token 输出上限 |
| [lyj-thinking-default](lyj-thinking-default/session-report.json) | 恢复网关默认思考和输出长度 |
| [lyj-network-failed](lyj-network-failed/session-report.json) | 初次网络连接失败，保留原始记录 |
| [hzr-original](hzr-original/session-report.json) | HZR 原始运行 |
| [hzr-longer-request](hzr-longer-request/session-report.json) | HZR 将单次请求上限从 75 秒调整为 150 秒后复跑 |
| [cxq-original](cxq-original/summary.json) | CXQ 首次运行，QA 请求断流 |
| [cxq-retry](cxq-retry/summary.json) | CXQ 按原配置从空工作区复跑 |

HZR 的 [原计划](hzr-plan/plan.json) 与 [调整后的计划](hzr-plan-timeout150/plan.json)各自绑定对应授权和计划哈希。计划中的 `manifest` 描述原运行工作区文件。原计划的 source-snapshot 不在本次归档中，成员实现应以其原提交为准。

本分支汇总研究资料和执行证据，三套实现的源码分别以 LYJ `09aa3fd`、HZR `cdf9a8e`、CXQ `8902f5e` 为准。报告中的通过数字需结合该运行的检查方式阅读，教师评分及独立质量评审尚未登记。
