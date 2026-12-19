# FinalExam 2 原生黑板与融合版对照

12 月 19 日首轮，CXQ 原生黑板 **9/10 题运行成功**，融合版 **6/10 题运行成功并产生交付回执**。各自补跑后，两个归档都覆盖了 10 道题。按最终归档版本复核，CXQ 有 **87/100** 项通过、11 项部分通过、2 项未通过；融合版归档有 **93/100** 项通过、5 项部分通过、2 项未通过。质量复核是组内按题检查，无教师评分。两个分数采用同一检查表，融合版既有判定保留，软件与部分量化项目另外做了配对核验。 [CXQ 归档](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/README.md) · [融合版归档](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/README.md)

[逐题对照 CSV](task-comparison.csv) · [100 项质量对照 CSV](quality-review-100.csv) · [复核证据](evidence.md)

## 逐题结果

运行栏为状态、逻辑模型调用数和逐题秒数。复跑栏只列另起工作区的运行；CXQ 第 06 题在首轮内恢复成功。质量栏为所选最终交付的完全通过项数，顺序为 CXQ、融合版。

| 题目 | CXQ 首轮 · 调用 / 秒 | 融合版首轮 · 调用 / 秒 | 另起工作区复跑 · 调用 / 秒 | 质量 CXQ · 融合 |
|---|---|---|---|---|
| 01 设备借用 | 成功 · 59 / 746.6 | 失败 · 51 / 327.0 | 融合 126 / 990 | 10/10 · 10/10 |
| 02 报销审批 | 成功 · 55 / 716.9 | 成功 · 88 / 352.0 | — | 10/10 · 10/10 |
| 03 校园无障碍报道 | 成功 · 38 / 396.2 | 成功 · 95 / 275.0 | — | 7/10 · 9/10 |
| 04 宿舍保证核查 | 成功 · 37 / 234.0 | 成功 · 87 / 302.0 | — | 9/10 · 10/10 |
| 05 模拟投资组合调整 | 部分产物，失败 · 44 / 736.3 | 成功 · 85 / 397.0 | CXQ 69 / 1162.5 | 7/10 · 9/10 |
| 06 退休提款模拟 | 成功 · 65 / 1423.0 | 失败 · 100 / 871.0 | 融合 134 / 1348 | 9/10 · 10/10 |
| 07 工作坊报名 | 成功 · 67 / 910.3 | 失败 · 100 / 793.0 | 融合 103 / 357 | 10/10 · 9/10 |
| 08 失物招领 | 成功 · 58 / 960.2 | 失败 · 29 / 228.0 | 融合 138 / 731 | 9/10 · 9/10 |
| 09 可重复用杯核查 | 成功 · 37 / 324.9 | 成功 · 70 / 208.0 | — | 7/10 · 8/10 |
| 10 校园诊所收费 | 成功 · 47 / 396.1 | 成功 · 49 / 129.0 | — | 9/10 · 9/10 |

CXQ 首轮 507 次调用，各题报告时长合计 6,844.547 秒；四路并发从第一题启动到批次结束为 2,054.620 秒（34 分 15 秒）。专项补跑 69 次调用、1,162.483 秒。融合版首轮 754 次调用，各题报告时长合计 3,882 秒；四题补跑 501 次调用、3,426 秒。逐题报告时长之和与并发批次墙钟时间分别列示。两边首轮均成功的 02、03、04、09、10 中，融合版 4 题用时较短，CXQ 的逻辑模型调用数 5 题均较少。这个子集仅描述双方都完成的题，预算与运行条件有所不同。 [CXQ 运行清单](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/results.json) · [融合版运行清单](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/runs.csv)

**运行成功**使用各自根运行报告。**交付证据**在 CXQ 表现为终态、根任务完成事件及关联归档产物，在融合版表现为带事件号的原生交付回执和逐文件哈希。核对结果为 CXQ 11/11 份运行清单哈希一致、融合版 49/49 个交付文件与回执一致。CXQ 清单哈希覆盖运行指纹，交付文件证据强度按归档记录列示。**质量通过**只数完全通过项，十项全通过另在逐题 CSV 标出。 [CXQ 运行清单示例](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/10_clinic_cost_briefing/manifest.json) · [融合版逐文件回执](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/receipts.csv)

## 两个案例

**05 模拟投资组合调整。** CXQ 首轮 44 次调用、736.3 秒，流空闲保护在研究与恢复研究两次触发（#129、#282），产出分析与提案后整题仍为部分完成。新工作区补跑 69 次调用、1,162.5 秒，首次风控超时（#314）后重新规划（#391），最终根任务完成（#898）。融合版首轮 85 次调用、397 秒，由 #1221 交付三件文件。两边交易费都能按 0.1% 复算。CXQ 方案 B 扣费后现金 199,600 港元，交学费须净卖出补足 100,400；融合版方案 B 扣费后现金 300,501。CXQ 终稿将固定港币学费表述成可能随汇率改变。两套方案都应把汇率风险落在美元资产换算后的港币价值上。 [CXQ 首轮时间线](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/05_portfolio_adjustment/timeline.json) · [CXQ 补跑时间线](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/retry/05_portfolio_adjustment/timeline.json) · [CXQ 客户提案](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/retry/05_portfolio_adjustment/artifacts/client_proposal.md) · [融合版客户提案](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/05/proposal_client.md)

**10 校园诊所收费。** CXQ 时间线显示记者、核查员和编辑读到了已确认的受众回复，终稿面向非本地全日制新生。融合版的这次运行没有记录澄清提问，面向一般新生。按第 10 题冻结量表，计同级完整标题段与段内注记，CXQ 简报／短帖为 **514／130**，融合版为 **502／114**，两边 C02 均未通过。剔除字数注记和分隔线、仍保留标题时，两边分别为 495／117 和 464／100，说明结果对计数边界敏感。发布质量表采用完整标题段口径。 [CXQ 时间线](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/10_clinic_cost_briefing/timeline.json) · [CXQ 终稿](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/10_clinic_cost_briefing/artifacts/briefing.md) · [融合版终稿](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/10/health_service_briefing.md) · [第 10 题量表](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/docs/final-report/experiments/final-retest/rubric.json)

## 复核范围

逐题匹配的 10 个任务正文 SHA-256 全部一致。两边记录使用同一模型标识和温度 0。CXQ 首轮为每题 120 次／每角色 30 轮、32,768 上下文、30 秒流空闲保护，且四路并发；融合版首轮为 100 次／24 轮、65,536 上下文，运行器关闭流空闲中止，失败题补跑提高到 200 次／48 轮。两边每角色时间上限均为 600 秒。CXQ 归档提交为 `5e3607f`，实际运行记录的基准为 `aabf566` 并带当时工作树差异；融合档案运行基于 `a97d231`。原始题包及完整流日志未包含在审阅材料中，新闻与模拟材料核验以归档来源摘录、终稿和可用时间线为证据。以上适合报告两套配置下的观察结果；要验证融合机制的独立影响，需固定运行条件后做配对复跑。 [CXQ 运行设置](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/results.json) · [融合版运行设置](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/evaluation/final/README.md)
