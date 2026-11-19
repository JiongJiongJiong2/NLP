# Mediator 期中测试运行记录

2026-11-19，使用原三轮委员会机制、`mid-test-mediation-committee-v1-1-r2` 入口和 `gpt-4o-mini` 跑完老师的三个连续场景。平台将六项任务全部记为 `completed`，独立质量评审均为 `pending`。六项均经过三轮讨论，最终投票记录均为 `no-consensus`。

| 场景 | 逻辑模型调用 | 实际交付与核对结果 |
| --- | ---: | --- |
| [软件团队](software/session-report.json) | 28 | 保存了预约网页及仪表盘。浏览器实测发现同一时段可以重复预订，取消一次会删除该时段两人的记录。 |
| [新闻团队](newsroom/session-report.json) | 28 | 两项均提交纪要和调查计划，缺少可发布的成稿。 |
| [投资团队](fund/session-report.json) | 27 | 保存了模拟投资提案和半导体行业演示文稿，质量待评审。 |

总计 83 次逻辑模型调用。场景目录中的 `session-report.json` 来自这次运行。各阶段目录保存报告列出的产物，保留原始文件字节，可用报告中的 SHA-256 逐项核对。教师信息截止日为 2026-11-15，交互模式为 `live-human`。运行入口与机制见[期中 Mediator 说明](../../../mediator-mid-test.md)。
