# FinalExam 2 · 2026-12-19 汇总

[逐项依据及测试链接](checks.md) · [100 项评分 CSV](checks.csv) · [14 次运行 CSV](runs.csv) · [49 个交付文件与哈希](receipts.csv) · [运行方法](../../evaluation/final/README.md)

## 可用于小组报告的结果

> 融合框架首轮完成 6/10 题交付。针对其余四题，放宽模型调用预算后独立复跑，4/4 交付。两轮合计覆盖 10/10 题，49 个交付文件与回执哈希相符。对每题已交付版本进行离线复核，100 个检查项中 93 项通过、5 项部分通过、2 项未通过。教师未给出固定评分权重，93% 为组内检查项通过率。

> The fusion framework delivered 6 of 10 tasks on the first attempt. All four previously undelivered tasks produced verified submissions in separate runs with higher call limits. Across both rounds, all ten tasks had a delivery. Of 100 internal checks on the delivered versions, 93 passed, five partially passed and two failed. These counts describe an internal review and do not represent instructor grades.

请保留两个批次的分母。首轮 754 次模型调用，复跑 501 次。每题仅选一次成功交付，按题号连接三份 CSV。计算检查项通过率只统计“通过”。运行耗时按题计秒，含澄清等待；复跑只选失败题，无法据此推断模型提升幅度。

| 题目与交付目录 | 选用版本 | 模型调用 | 回执文件 | 通过项 |
|---|---|---:|---:|---:|
| [01 设备借用](deliveries/01/) | 复跑 | 126 | 7 | 10/10 |
| [02 报销审批](deliveries/02/) | 首轮 | 88 | 7 | 10/10 |
| [03 校园无障碍报道](deliveries/03/) | 首轮 | 95 | 5 | 9/10 |
| [04 宿舍保证核查](deliveries/04/) | 首轮 | 87 | 3 | 10/10 |
| [05 模拟投资组合调整](deliveries/05/) | 首轮 | 85 | 3 | 9/10 |
| [06 模拟退休提款](deliveries/06/) | 复跑 | 134 | 3 | 10/10 |
| [07 工作坊报名](deliveries/07/) | 复跑 | 103 | 5 | 9/10 |
| [08 失物招领](deliveries/08/) | 复跑 | 138 | 11 | 9/10 |
| [09 可重复用杯核查](deliveries/09/) | 首轮 | 70 | 3 | 8/10 |
| [10 校园诊所收费](deliveries/10/) | 首轮 | 49 | 2 | 9/10 |

软件 38/40，新闻 36/40，模拟投资 19/20。03 请用 final 前缀的两份稿件，04 用 factcheck_final.md，05 用 proposal_client.md，06 用 client_explanation.md，09 用 factcheck_reusable_cups.md，10 用 health_service_briefing.md。原交付中包含的草稿和审核稿按原样保留。

## 汇总时需要说明的七项

- **03 C08（部分）** 终稿只保留 41 份自选回答和 7 位行动不便者，遗漏其中 5 人曾迟到或缺课。该数字见题面 MOCK 6 和初稿，不能由初稿补分。
- **05 C04（部分）** 客户稿 A12 注明了假设，但分析附件把宽基按市值加权、最大成分和重叠持仓当作事实。题面未给成分表。
- **07 C10（部分）** 标准 unittest 26/26 通过，但 README 的 python test_rules.py 在汇总阶段遍历已清空的套件，触发 AttributeError。
- **08 C10（部分）** Python 3.12 下 33/33 通过，3.9 下 32 通过、1 跳过。README 声称 3.8+ 每项均显示 ok，与版本分支不符。
- **09 C02（未过）** 沿用组内完整标题段口径，核查段 517 词，超过 500，短帖 114 词。只计正文则为 497、103。
- **09 C10（部分）** 短帖用 beat disposables 语境描述 60、120，容易把持平误当更低。应分别写 61、121 次才更低。
- **10 C02（未过）** 按旧脚本重算简报 502 词、短帖 114 词。简报超 2 词，去掉分隔线仍为 501。仅正文为 461、95。

## 复核方法

这是本次内部复核。老师未给统一分值或权重。第 10 题按组内原量表，第 01–09 题由本次复核按题面补建，每题十项。93/100 表示完全通过的检查项占比。部分、未过及证据不足均不计入分子，未另设半分。这不是教师成绩，也不是框架自动评分。

用空白分词。独立稿件含标题，合并稿只取对应的完整交付分区。04 按分隔线拆分两件读者作品，05 排除表格、表注和计数尾注，06 取单列的客户说明第 1 节，09、10 按组内旧脚本从标题到下一个同级或上级标题前，保留字数注记和分隔线。05、06 的范围存在解释空间，建议把资料附录单列。

协作与澄清单列观察。每题都有四个角色的实际模型调用，未发现 web_search 或 web_fetch 调用。06 审核纠正了先计收益再提款的错误。只有 08 使用 ask_human 询问可否代跑 Python，答复要求按既有备选流程标明未执行，不提供外部测试结果。题目允许提问，未把提问次数当成分数。

[第 10 题旧量表](../../docs/final-report/experiments/final-retest/rubric.json) · [原分段算法](../../docs/final-report/experiments/final-retest/summarize.py)。第 09、10 题若改成只数正文，分别为 497、461 词。请勿混用统计范围。仅第 10 题可与历史同题直接对照，12 月 7 日按角色复跑用时 271.4 秒、58 次模型调用，本次 128.9 秒、49 次。模型和上下文窗口有变化，参见[历史复验](../../docs/final-report/experiments/final-retest/README.md)。

## 实验条件与证据

基于 main 的 a97d231，使用 t2_deepseek-v4-1-flash-1017_fp8_1m，温度 0，上下文 65,536。每题新建四角色团队、黑板、共享上下文池和工作区。首轮每题 100 次、单角色每阶段 24 次，补跑分别 200、48 次，阶段超时固定 600 秒。01、08 首轮到达阶段上限，06、07 用尽单题总额度。06 首轮应询采用约 15% 的假设，复跑没有追问，未注入首轮回答。Windows 启动器首次只识别了 01，剩下三题另启批次。本分支包含多题参数修复。

[evidence](evidence/) 是交付后用副本独立核验的记录，临时目录路径已脱敏。01 的命令行版 8/8，02 的测试 28/28，07 请使用 python -m unittest -v test_rules，26/26 通过。08 使用 Python 3.12 时 33/33。06 按年初提款重新计算，40 个年末余额与技术表相差均不足 0.02 港元。以上复核与运行中的模型自述分别保留。原始对话、完整日志和课程题包仅保留在本地，可通过 runs.csv 的 run_id 和事件号追溯。

在仓库根目录运行 python reports/final-exam-20261219/verify.py 即可离线核对清单及计数，不会调用模型或重新评分。平台构建和离线 demo 通过，Windows 本机平台测试 134/135，余下一项创建符号链接时遇到 EPERM。
