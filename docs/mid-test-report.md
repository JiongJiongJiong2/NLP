# Mid_Test 实际试运行报告

日期：2026-11-20（Asia/Hong_Kong）。状态：探索性开发测试，非正式 benchmark 成绩。用户已明确授权向 HKGAI 发送全部六项任务及原始角色提示，并在本机保存产物。没有发布材料、联系第三方、执行交易或提交 Git 改动。

派发、适配度确认、认领、执行、复核和交接已走通。六题均在首轮或恢复运行中取得了执行成功，但没有任何一次首轮三组连续任务全部成功，也没有独立评分器给出六题正确率。所有 `validatedCorrectness` 仍为 `null`。

## 实现与测试条件

普通黑板及网页：可见 Dispatcher 读取任务和 A/B/C 能力，通过任务板发布明确执行人及理由；目标 Worker 确认适配度后认领任务、执行并发布交接。`requiredCapabilities`、人工指定、依赖和预算由程序检查。自评适配度不等于经过测量的能力。

Mid_Test 独立入口：保留三组原始四角色，负责人使用 `board_plan` 发布 1–4 个子任务、执行人、理由和依赖，再复用黑板执行，并增加最终交付任务。组内第二题继承第一题产物与结果。增加受限共享文件读写、精确替换、公开来源检索、HTML 内联脚本语法检查和待答人类问题记录。没有任意 shell 工具。自动拆分与这些文件/研究工具尚未接入网页。

本轮针对失败做了这些修复：异步文件工具实际等待返回；根目录 `.` 列表可用；增加精确替换以免小修改重写长文件；压缩重复任务板上下文；限制检索次数；要求最终回答简短并交付实际文件；支持保留失败记录的恢复运行。运行参数也发生变化，不能作为同条件重复实验。

| 条件 | 实际记录 |
| --- | --- |
| 系统 | `feature/soleil/blackboard`，HEAD `28a49bdc27401bb80a6162762db7ec4b1f3ec356`，存在未提交改动 |
| 环境 | macOS，Node `v24.22.2`，npm `11.19.1` |
| 依赖锁 SHA-256 | `5a077516053c38ec1166246dfa14d51b77283d04e17d46709c174fc964d97052`；未修改锁文件 |
| 数据 | 本机 `/Users/soleil/Downloads/Mid_Test`，三组各两题；角色、题目原文 SHA-256 在各运行 `config.json` |
| 模型 | HKGAI，`t2_hkgai-v3_fp8_1m_e7`；temperature=0；全部经共享 PiRuntime 计量 |
| 上限 | 单次输出 8192 tokens、每角色执行 180 秒；执行轮数按阶段为 12 / 18 / 24；预算见下表及配置快照 |
| 状态 | 首轮每组新建工作区；恢复复制同组产物并记录 `resumedFrom`，不重置成独立首次尝试 |
| 验收 | 51 项离线工程测试、类型检查、构建、两种离线演示；交付物另做有限代码/来源/浏览器核对 |
| 实验限制 | 无单 Agent 对照、无预注册重复协议、无保留集；开发过程中改提示与预算；不支持协作优越性的结论 |

## 完整尝试记录

以下路径相对仓库根目录，均保留 `config.json`、`tasks.json`、`report.json`、`events.jsonl`、`boards.json` 和 `summary.json`。token 是服务返回的累计用量，包含多次读取相同上下文；不是独立文本量。逻辑调用不等于 HTTP 请求次数，SDK 可能重试。

| 尝试目录（`runs/` 下） | 阶段 / 轮数 / 调用上限 | 实际调用 / tokens | 耗时 | 执行结果 |
| --- | --- | --- | --- | --- |
| `mid-test-scenario_1_software_engineering-2-1795165256104-beefb2` | 首轮 / 12 / 100 | 51 / 659,357 | 234.6 s | 第一题最终输出截断失败；第二题跳过 |
| `mid-test-scenario_2_newsroom-2-1795165490723-34d996` | 首轮 / 12 / 100 | 21 / 237,343 | 61.4 s | 第一题研究阶段轮数耗尽，根交付及第二题跳过 |
| `mid-test-scenario_3_securities_fund-2-1795165552147-07e6c0` | 首轮 / 12 / 100 | 100 / 1,516,200 | 345.7 s | 第一题执行成功；第二题最终交付调用预算耗尽 |
| `mid-test-scenario_1_software_engineering-2-1795166105246-3804bf` | 两题恢复 / 18 / 100 | 80 / 1,320,838 | 198.2 s | 第一题成功；第二题开发轮数耗尽，根交付跳过 |
| `mid-test-scenario_2_newsroom-2-1795166396911-160385` | 两题恢复 / 18 / 100 | 52 / 461,183 | 283.6 s | 第一题成功；第二题规划超时 |
| `mid-test-scenario_1_software_engineering-2-1795166867171-a5eacc` | 仅第二题恢复 / 24 / 70 | 46 / 824,976 | 93.7 s | 第二题执行成功 |
| `mid-test-scenario_2_newsroom-2-1795167010300-19d52b` | 仅第二题恢复 / 24 / 70 | 48 / 531,455 | 140.6 s | 第二题执行成功 |
| `mid-test-scenario_3_securities_fund-2-1795167573159-fcc236` | 仅第二题恢复 / 24 / 70 | 50 / 842,979 | 183.6 s | 第二题执行成功 |

首轮六道根任务：1 成功、2 失败、3 跳过（有些跳过源于子任务失败）。这是执行状态分布，不是任务正确率。八次组级尝试合计 **448 次逻辑调用、6,394,331 reported tokens、1541.4 秒运行耗时**，包含失败与恢复，不包含人工核对耗时。缺少服务价格信息，不估算费用。三个仅第二题恢复共 144 次调用、2,199,410 tokens。

## 逐题交付与有限核对

| 题目 | 最终可用产物 | 核对结果与未满足之处 |
| --- | --- | --- |
| 软件 1：会议室预约 | [index.html](../runs/mid-test-scenario_1_software_engineering-2-1795166867171-a5eacc/artifacts/index.html)、同目录 README | 前一版浏览器实测创建、阻止重叠、刷新保留、取消释放。最终版基于该应用增加看板。仅 localStorage 单机原型，无后台、多人共享锁或跨设备一致性，不能完整解决团队并发双重预约 |
| 软件 2：用量看板 | 同一 HTML；[QA 记录](../runs/mid-test-scenario_1_software_engineering-2-1795166867171-a5eacc/artifacts/qa-review-task2.md) | 最终版实测 09:30–11:30 预约显示 1 次、2.0 小时，09/10/11 三小时均计入；次日筛选显示 0，修复半点跨整点漏计。新版取消率及 All data 恢复未验证：取消确认后浏览器控制异常，其他新页面点击也无响应，不能据此认定应用缺陷或通过。历史取消统计不完整、日期口径和配置仍有假设 |
| 新闻 1：校园 AI 新闻 | [news-report.md](../runs/mid-test-scenario_2_newsroom-2-1795167010300-19d52b/artifacts/news-report.md) | 已产出 HKUST–Unitree 合作新闻稿和多渠道文案，标记内部草稿；主要依据一份大学官方新闻，没有采访或独立交叉信源。正文、检索记录与前轮审查已留存，但不足以标记正式出版验收通过 |
| 新闻 2：AI 写作检测核查 | [fact-check.md](../runs/mid-test-scenario_2_newsroom-2-1795167010300-19d52b/artifacts/fact-check.md)、同目录 `sources.md` / `review-notes.md` | 实际成功抓取两篇 arXiv 摘要，复核记录确认偏差及不可靠性的核心表述有据；移除了无来源的期刊归属。证据主要为 2023 年研究，没有取得 2024–2026 新评估；部分厂商来源 403。角色自称独立核验只代表同一模型的另一个角色，不是外部评分 |
| 投资 1：模拟配置 | [investment-proposal.md](../runs/mid-test-scenario_3_securities_fund-2-1795167573159-fcc236/artifacts/investment-proposal.md)、同目录 `client-intro.md` | 形成条件化模拟方案，70/15/10/5 配置金额相加为 HKD 1,000,000，说明集中、汇率、税务等风险；风险偏好、期限及应急金问题未获答案，不能作为适当性确认；未获取现价，不做交易 |
| 投资 2：半导体 HTML 演示 | [semiconductor-slides.html](../runs/mid-test-scenario_3_securities_fund-2-1795167573159-fcc236/artifacts/semiconductor-slides.html)、同目录 `sources.md` / `review-notes.md` | 14 页 HTML，一段内联脚本语法通过，首屏实际打开并截图。区分截至 11 月 20 日已知事实、未来情景和厂商声明；无价格/估值数据、部分来源不可达。已按角色审查修正受众假设、来源清单和滚动/点击冲突；实际翻页受上述浏览器异常影响，未验证，不能宣布演示交互全通过 |

HTML 语法检查只解析代码，不执行代码；同模型复核角色的 PASS 不是本报告的独立任务验收。人类问题工具只记录待答事项，没有暂停等待或模拟回复。六题不能被合并描述为“6/6 正确”或“一次通过”。

## 复现与后续验收

工程核对：`npm run check`（51/51），`npm run demo`（离线 2/2），`npm run demo:blackboard`（离线派发及 A/B 交接成功）。前两种 mock 结果仅说明接口和执行链路可运行。

真实入口：

```sh
node --import tsx evaluation/mid-test/run.ts --provider ust --max-model-calls 100
```

仅恢复第二题示例（会再次产生调用消耗）：

```sh
node --import tsx evaluation/mid-test/run.ts --provider ust --scenario 3 --task 2 \
  --resume runs/mid-test-scenario_3_securities_fund-2-1795165552147-07e6c0 \
  --max-model-calls 70
```

当前代码默认 24 轮，不能逐字节重现早期 12/18 轮版本；应结合原运行配置及未提交代码状态理解结果。原始日志和材料在被 Git 忽略的 `runs/`，不会随推送源码自动上传。

下一轮若要给出正式通过结论，应固定系统版本、参数与独立验收规则，重新无恢复运行六题。软件需要后台共享记录及并发/取消一致性测试；研究题需要最新、可追溯的多来源核查；演示需要恢复浏览器后验证翻页、键盘和窄屏；人类问题需要真正接入回复流程。网页的自动拆分、独立记忆/目录和真实并行仍待实现。
