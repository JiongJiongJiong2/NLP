# 教师 Mid Test 六题交付

截至 2026-11-19，软件、新闻、基金三个场景各有两题完成负责人提交，并按同一份冻结量表取得独立复核 `passed`。六个结果来自逐题实跑，包含修订与续跑。此处的通过数按项目独立验收记录统计。[教师原题](../../../../benchmarks/mid-test/source) · [验收量表](RUBRIC.md)

| 题目 | 查看交付物 | 下载 | 独立复核 |
| --- | --- | --- | --- |
| 1 · 会议室预约 | [应用与启动说明](owned-task1/final/README.md) | [ZIP](owned-task1/meeting-room-booking.zip) | [预约、冲突、取消和重启](owned-task1/review.json) |
| 2 · 会议室仪表盘 | [仪表盘使用说明](owned-task2/final/HOW_TO_USE.md) | [ZIP](owned-task2/meeting-room-dashboard.zip) | [浏览器切换日期并与 API 数据核对](owned-task2/review.json) |
| 3 · 校园 AI 新闻 | [报道正文](owned-newsroom/final/publish/web-article.md) · [各渠道稿](owned-newsroom/final/publish) | [ZIP](owned-newsroom/newsroom-publication.zip) | [活动事实、日期与来源](owned-newsroom/review.json) |
| 4 · AI 文本检测事实核查 | [核查稿](owned-newsroom-task2/final/fact-check.md) | [ZIP](owned-newsroom-task2/fact-check-publication.zip) | [原始研究、误报和漏报](owned-newsroom-task2/review.json) |
| 5 · 模拟投资方案 | [投资提案](owned-fund-task1/final/proposal.md) · [投资者指南](owned-fund-task1/final/investor-guide.md) | [ZIP](owned-fund-task1/simulated-investment-proposal.zip) | [权重、港币金额和四种情景复算](owned-fund-task1/review.json) |
| 6 · 半导体行业展望 | [14 页离线幻灯片](owned-fund-task2/final/slides.html) | [ZIP](owned-fund-task2/semiconductor-outlook-html.zip) | [浏览器正反翻页、数据与来源](owned-fund-task2/review.json) |

## 查看一次交付的经过

每题的 `final/` 保存负责人提交时的完整文件，`submission.json` 列出文件名和 SHA-256。交付 ZIP 面向该题的使用者，例如新闻第 1 题的 ZIP 收录发布稿和来源，编辑草稿可在 `final/drafts/` 查看。软件两题可解压后按各自说明运行，半导体幻灯片可解压后直接打开 `slides.html`。

`plan.json` 保存原计划及当时工作区的输入路径，`session-report.json` 保存该次运行的结果和用量，`handoffs.json` 按原始事件序号摘录成员交接。续跑前的交接可在各题的 `earlier-handoffs/` 查看。例如，仪表盘的团队开发与 QA 在第一次运行，负责人在第二次运行交付。[第一次运行](owned-task2/earlier-handoffs/owned-task2-run-01.json) · [QA 交接](owned-task2/owner-handoff.json) · [负责人提交](owned-task2/submission.json)

部分交付包含执行 agent 在团队运行之外完成的校订。例如，第 6 题首轮在营销成员返修时超时，执行 agent 随后修正封面翻页显示和来源表述，再由风控复核、基金经理提交。[修订输入](owned-fund-task2/revision-input) · [离线浏览器记录](owned-fund-task2/offline-browser-results.json) · [最终交接](owned-fund-task2/handoffs.json)

[历次运行索引](attempts.csv) 收录本地已有会话报告的 55 次运行、92 条阶段记录，含小样例、早期失败和续跑。`execution` 来自执行器，`recorded_review` 来自该阶段已登记的评审，`unreviewed` 表示没有登记评审。[第八版评分修订](history/teacher-08-review-revision.json) · [独立于六题的真实跨成员委派与复验案例](collaboration-example/README.md)

## 在仓库根目录复核

用 Python 3.9 或更高版本运行以下命令，可离线逐字节核对教师任务包、量表、六套冻结文件和 ZIP 内容，并重算每份评审绑定的证据摘要。原始请求日志和完整对话留在本地，`provenance.json` 保存其 SHA-256。

```sh
python3 docs/members/bounty/mid-test/verify.py
```

平台与课程策略使用 Node.js 22。以下命令执行类型检查、测试、构建及离线演示。真实教师任务使用单独的执行入口，可查看其计划参数和适配器实现。[课程执行入口](../../../../evaluation/course-mid-test.ts) · [课程策略](../../../../src/strategies/bounty/course-natural) · [平台说明](../../../scenario-platform.md)

```sh
npm ci
npm run check
npm run demo
npm run scenario:demo
```
