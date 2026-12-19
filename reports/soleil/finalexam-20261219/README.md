# Blackboard Orchestrator FinalExam 测试汇报

**测试日期** 2026 年 12 月 19 日（UTC+8）  
**测试范围** FinalExam 第 1–10 题、首轮失败题补跑、仓库离线回归

## 结论

首轮从独立工作区执行全部 10 题，**9 题运行成功，1 题部分交付后标记失败**。四路并发批次总用时 **34 分 15 秒**。失败的第 5 题随后单独补跑，恢复后成功，用时 **19 分 22 秒**。11 次已记录的尝试中有 10 次运行成功，覆盖全部 10 道题。首轮结果按 **9/10** 保留。 [逐次记录](results.csv)

用户回复交接修复在第 10 题得到验证。主编取得已确认的读者偏好后，记者、事实核查员和编辑都能从任务上下文或黑板读取该回复。交付稿始终以**非本地全日制新生为主**，简报 492 词，社媒帖 112 词，均在题设范围内。 [最终稿](suite/10_clinic_cost_briefing/artifacts/briefing.md) · [交接记录](suite/10_clinic_cost_briefing/timeline.json)

## 运行条件

每题分别加载题包的四个原始角色和任务正文，通过 Blackboard 共享运行时规划、派发、交接和交付。首轮每题从空工作区开始，批次最多同时执行四题。第 5 题补跑使用单独的新工作区，沿用相同任务、角色、模型和预算。模拟资料题均按题设使用所给材料。

| 项目 | 设置 |
| --- | --- |
| 分支与基准提交 | `feature/soleil/blackboard`，`aabf566`，运行时工作树含未提交修改 |
| 模型与环境 | UST，`t2_deepseek-v4-1-flash-1017_fp8_1m`，Node.js `24.22.2` |
| 每题预算 | 120 次逻辑模型调用，每次角色执行最多 30 轮、600 秒 |
| 输出和流保护 | 单次输出上限 16,384 tokens，最多 2 次输出续接，连续 30 秒无流进展时触发空闲保护 |
| 配置与输入指纹 | [运行参数与逐题索引](results.json)，各次运行的 `manifest.json` 记录题目、角色和部分运行时文件的 SHA-256 |

## 逐题结果与产物

时长按运行报告四舍五入到秒。首轮各题时长相加约 **1 小时 54 分 05 秒**，批次总用时按并发运行的墙钟时间计算。下表给出主要交付物，各目录另含对应运行报告、阶段时间线及已保存的辅助产物。

| 题号 | 任务 | 首轮状态 | 用时 | 主要交付物 |
| --- | --- | --- | --- | --- |
| 01 | 设备借用系统 | 成功 | 12:27 | [程序与运行说明](suite/01_equipment_lending/artifacts/equipment-lending/README.md) |
| 02 | 报销申请系统 | 成功 | 11:57 | [交付清单](suite/02_reimbursement_claims/artifacts/DELIVERY.md) |
| 03 | 校园无障碍报道 | 成功 | 06:36 | [报道和社媒摘要](suite/03_campus_accessibility/artifacts/article_final.md) |
| 04 | 学生宿舍保障事实核查 | 成功 | 03:54 | [核查稿和读者回复](suite/04_hall_housing_fact_check/artifacts/factcheck_final.md) |
| 05 | 模拟投资组合调整 | 失败，保留部分交付 | 12:16 | [首轮提案](suite/05_portfolio_adjustment/artifacts/proposal.md) · [首轮运行报告](suite/05_portfolio_adjustment/report.json) |
| 06 | 退休提款模拟 | 恢复后成功 | 23:43 | [客户说明](suite/06_retirement_withdrawals/artifacts/client_explanation.md) · [修订版模拟表](suite/06_retirement_withdrawals/artifacts/simulation_tables_v2.csv) |
| 07 | 工作坊报名系统 | 成功 | 15:10 | [程序与运行说明](suite/07_workshop_registration/artifacts/README.md) |
| 08 | 失物招领系统 | 成功 | 16:00 | [程序与运行说明](suite/08_lost_and_found/artifacts/README.md) |
| 09 | 可重复使用杯具事实核查 | 成功 | 05:25 | [定稿、对比表和社媒摘要](suite/09_reusable_cups_fact_check/artifacts/final/factcheck-reusable-cups-final.md) |
| 10 | 校园诊所费用简报 | 成功 | 06:36 | [简报、费用表和社媒帖](suite/10_clinic_cost_briefing/artifacts/briefing.md) |
| 05 补跑 | 模拟投资组合调整 | 恢复后成功 | 19:22 | [最终提案](retry/05_portfolio_adjustment/artifacts/client_proposal.md) · [风控分析](retry/05_portfolio_adjustment/artifacts/risk_alternatives.md) |

## 第 5 题失败与恢复

首轮研究步骤和对应的恢复步骤均遇到模型流空闲超时，依赖它们的风控与撰稿被跳过。系统保存了末端交付 Agent 生成的分析和提案，并将整题记为部分交付、运行失败。 [首轮时间线](suite/05_portfolio_adjustment/timeline.json)

补跑中研究正常完成。首次风控生成过程触及输出上限，续接和重试两次出现约 30 秒无新增流内容，导致该步骤超时。黑板保留了研究结果，并重新派发风控与撰稿。两个恢复步骤均完成，最终交付提案正文 **492 词**、五张表；学费支付方式和可接受回撤按请求者回复保持未确认。两种方案的交易费、压力情景下需卖出的权益和剩余余额已经复算。 [补跑报告](retry/05_portfolio_adjustment/report.json) · [补跑时间线](retry/05_portfolio_adjustment/timeline.json)

| 补跑耗时构成 | 用时 |
| --- | --- |
| 首次规划与研究 | 1:34 |
| 首次风控及续接、重试 | 6:44 |
| 恢复规划与风控 | 3:17 |
| 客户提案撰写与修改 | 5:18 |
| 最终核对与交付 | 2:29 |

补跑执行了 **69 次逻辑模型调用**，请求从发出到结束的累计耗时约 **19 分 09 秒**。日志记录了空闲保护触发的时刻，服务端计算、网关和传输各自造成的停顿无法从本地日志中区分。

## 实测范围与已发现的问题

- **仓库工程回归。** `npm run check` 完成类型检查、182 项测试和构建，182 项全部通过，用时 6.43 秒。离线 `npm run demo` 执行成功 2/2，用时 0.39 秒。 [记录](offline-validation.json)
- **软件产物。** 本机用临时数据执行随产物交付的自检和 QA 脚本。第 1 题自检 32 项、QA 42 项通过，第 2 题自检 55 项、QA 51 项通过，第 7 题自检 22 项、QA 41 项通过，第 8 题自检 22 项通过。第 8 题另复现了存档缺少 `id` 时抛出 `KeyError` 的异常。 [第 8 题实测](suite/08_lost_and_found/artifacts/host-cli-verify.txt)
- **内容抽查。** 第 3 题正文按不含小标题口径为 486 词，含小标题为 503 词，交付说明误写为两种口径均符合 500 词上限。第 5 题补跑稿有一处汇率表述不准确。题设学费以 HKD 固定，汇率变动影响的是美元 ETF 折算后的港币价值。 [第 3 题定稿](suite/03_campus_accessibility/artifacts/article_final.md) · [第 5 题补跑稿](retry/05_portfolio_adjustment/artifacts/client_proposal.md)

本汇报记录运行状态、本机执行证据和内容抽查。正式课程评分在 [结果清单](results.json) 中留空。包内运行报告和时间线为脱敏副本，逐题原文件与完整事件流保留在本地运行目录，可通过各次 `runId` 对照。
