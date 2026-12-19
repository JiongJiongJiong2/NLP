# 对照复核证据

两边的归档版本、训练模拟题与运行设置见[对照报告](README.md)。本次验收使用已归档的最终交付。仅在第 05 题选 CXQ 补跑稿，在第 01、06、07、08 题选融合版补跑稿；首轮失败与所有模型调用另保留在[逐题对照表](task-comparison.csv)。两边的逐项证据链接和判定见[质量表](quality-review-100.csv)。

## 归档核对

- CXQ 的 10 次首轮和 1 次补跑，其运行 ID 与各自运行清单一致，11 份 `manifest.json` 均匹配旁边的 SHA-256。所选成功轮的归档文件均可读取。
- 10 道题的 CXQ 清单 `promptHash` 与融合版 `runs.csv` 的 `task_sha256` 相符。角色配置以各自归档说明为准。融合版 49 个回执文件的实际字节均匹配回执表。
- 两套报告取用的交付证据种类各有定义。CXQ 的根任务完成序号见逐题表，融合版的交付事件和文件数见逐题表。原始题包与完整模型流留存在运行方本地，来源判断使用归档可得的模拟材料摘录、产物与时间线。

<a id="software"></a>
## 共同软件情景

在 macOS、Python 3.11.9，对固定版本的临时副本执行[配对检查脚本](paired-software-checks.py)。设备、会员和场次编号按场景作等价映射，业务输入和断言一致。测试状态写入临时目录。

| 题目 | 相同业务断言 | 观测 |
|---|---|---|
| 01 | 2026-09-01 借出、7 天借期；拒绝第三件、重复借出和未知编号；逾期、归还、维修、持久化 | 两边通过 |
| 02 | 批准至 5,000 港元恰好用满；再申请的 0.01 港元仍处于等待，付款后总承诺不变，重复付款被拒 | 两边通过 |
| 07 | 已满场次新增两人排第 1 与第 2，拒绝重复报名，取消已确认者后队首递补并可以签到 | 两边通过 |
| 08 | 三人认领、先驳回一人、保留其余两人冲突，批准后物品归还，拒绝第二次批准 | 两边通过；CXQ 的剩余未获批认领仍显示待审，融合版改为拒绝 |

第 08 题的差异可从两个服务入口复现。先让 A、B、C 认领同一在库物品，再驳回 B、接受 A。两边都拒绝再接受 C。CXQ 保留 C 为 `pending`，融合版保存 C 为 `rejected`。 [CXQ 认领实现](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/08_lost_and_found/artifacts/lostfound.py) · [融合认领实现](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/08/lost_and_found/service.py)

## 归档原有脚本复跑

每个项目在各自的交付目录运行所列命令，使用归档原有的测试断言。计数只说明对应脚本的覆盖范围。

| 题目 | CXQ 脚本与结果 | 融合版脚本与结果 |
|---|---|---|
| 01 | `python3 selfcheck.py` 32/32；`python3 evidence/qa_verify.py` 42/42 | `python3 test_evidence.py` 8/8 |
| 02 | `python3 selfcheck.py` 55/55；`python3 qa_verify.py` 51/51 | `python3 -m unittest -v test_reimbursement` 28/28 |
| 07 | `python3 selfcheck.py` 22/22；`python3 verify_qa.py` 41/41 | `python3 -m unittest -v test_rules` 26/26；README 的 `python3 test_rules.py` 执行完测试后在自定义汇总抛出 `AttributeError: 'NoneType' object has no attribute 'id'`，退出码 1 |
| 08 | `python3 demo_evidence.py` 22/22 | 从 `deliveries/08` 执行 `python3 -m unittest discover -v -s lost_and_found/tests` 33/33 |

本机直接复跑的是 Python CLI 或服务脚本。融合版第 01 题浏览器操作及第 08 题 Python 3.9/3.12 跨版本结果沿用[原归档证据](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/checks.md)。

## 字数边界

按空白分词，冻结完整标题段的开始和下一条同级或更高标题之间所有内容。第 03 题按单篇读者作品取正文，文内标题计入；第 04 题分别截取核查与读者回复，剔除编辑字数注记与分隔线；第 05／06 题单列客户说明和表格；第 09／10 题保留段内字数注记与分隔线，沿用组内组成段落的旧算法。 [原分段算法](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/docs/final-report/experiments/final-retest/summarize.py)

| 题目 | CXQ | 融合版 |
|---|---|---|
| 03 | 正文含文内标题为 503，短帖正文为 117 | 独立终稿 499／120 |
| 04 | 498／103 | 497／101 |
| 05 | 客户稿 492 | 客户稿 498 |
| 06 | 客户说明 498 | 客户说明 477 |
| 09 | 完整标题段 499／100 | 完整标题段 517／114 |
| 10 | 完整标题段 514／130 | 完整标题段 502／114 |

第 10 题另外按相同规则剔除字数注记及分隔线，保留段内标题，得到 CXQ 495／117、融合版 464／100。该灵敏度结果与按完整标题段评分独立展示。

## 模拟数值复算

**04 宿舍。** 按终稿里的 2,400÷2,400、120÷300、3,100÷5,000、250÷400，分别为 100%、40%、62%、62.5%。融合版终稿给出比例，CXQ 终稿给出四组人数，比例可复算。 [CXQ 终稿](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/04_hall_housing_fact_check/artifacts/factcheck_final.md) · [融合版终稿](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/04/factcheck_final.md)

**05 投资组合。** 对两边用同一公式。费用为 0.001 × (卖出额 + 买入额)。压力总值为 0.75 × 股票市值 + 扣费现金。现金缺口为 300,000 减扣费现金后与 0 取较大值。需要临时卖出权益时，毛卖出额为缺口 ÷ 0.999。

| 交付及方案 | 初始调整费，港元 | 扣费现金，港元 | 压力总值，港元 | 学费现金缺口，港元 |
|---|---:|---:|---:|---:|
| CXQ A | 300 | 499,700 | 874,700 | 0 |
| CXQ B | 400 | 199,600 | 799,600 | 100,400 |
| 融合 A | 350 | 549,650 | 887,150 | 0 |
| 融合 B | 499 | 300,501 | 824,751 | 0 |

CXQ B 毛卖出 100,500.50 后可付 300,000 港元学费；额外卖出费用 100.50，付后余 499,499.50 港元。 [CXQ 方案和压力表](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/retry/05_portfolio_adjustment/artifacts/client_proposal.md) · [融合版方案与压力表](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/05/proposal_client.md)

**06 退休。** 两边从退休资产 640,000 × 1.04⁷ + 160,000 开始，各年年初取 48,000 × 1.02ⁿ⁻¹，先扣现金，其余卖权益，再算权益收益。CXQ 按归档约定只在一次性调仓收费，独立复算 40 项年末余额的最大绝对差为 0.031 港元（按分逐年取整会产生分级差异）。再给 CXQ 的后续权益卖出统一套用融合版的 0.1%，两组压力情景的首次不足年仍为第 20、21 年；原配置基础情景第 10 年年末从 820,898.73 变为 820,472.55 港元。融合版旧复核逐项核对了 40 项余额。两个输出的调整金额本身也不同。 [CXQ 技术表](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/06_retirement_withdrawals/artifacts/simulation_tables_v2.csv) · [融合版复核表](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/evidence/06-independent-check.csv)

**09 杯具。** 用生产排放 + 40 × 每次清洗排放，可得到陶瓷 2.8、钢杯热洗 8.4、钢杯冷洗 6.4 千克 CO₂e；一次性杯 40 × 0.11 = 4.4。陶瓷从第 23 次开始低于一次性杯。冷、热洗钢杯在第 60、120 次持平，从第 61、121 次起更低。CXQ 附录注明钢杯的等量点，正文结语和短帖未一致保留这一区别。 [CXQ 终稿](https://github.com/JiongJiongJiong2/NLP/blob/5e3607fabcd5398c62281a11b873930548f29c2f/reports/soleil/finalexam-20261219/suite/09_reusable_cups_fact_check/artifacts/final/factcheck-reusable-cups-final.md) · [融合版终稿](https://github.com/JiongJiongJiong2/NLP/blob/eae9deb9b3ddc5bb11ecee1caba17aaf068a05e5/reports/final-exam-20261219/deliveries/09/factcheck_reusable_cups.md)
