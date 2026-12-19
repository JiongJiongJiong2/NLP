# FinalExam 2 融合版修订验收

融合版人工修订后，组内原有 **100/100 项全部通过**。原始模型交付的验收记录为 **93/100**。本次修订按原检查表重验 7 项缺口，保留此前 93 项的原始证据，并对受影响的篇幅、数值和软件检查做了回归。结果对应人工修订后的交付，也有别于教师评分。[原验收表](https://github.com/JiongJiongJiong2/NLP/blob/bed9a5ef138bd0d04fbbf14988c10f971fdfc21f/reports/final-exam-20261219/checks.md)

[100 项逐条验收 CSV](checks.csv) · [修订前后 SHA-256 清单](manifest.csv) · [复验输出](evidence/validation.txt) · [复验脚本](verify.py)

| 项目 | 完成的修订及复验 |
|---|---|
| 03 C08 | 在[校园无障碍终稿](deliveries/03/final-article.md)补回 MOCK 6 的调查结果。41 份自选答复中有 7 位行动不便者，5 位报告在这栋楼迟到或缺课。文章与短帖仍符合篇幅要求，为 492／120 词。 |
| 05 C04 | [分析](deliveries/05/01_analysis.md)与[客户提案](deliveries/05/proposal_client.md)均将持仓重叠标明为可能性，把已知的 50% 直接配置与未知的实际科技敞口分开。重新核算两案交易费用、压力总值与可用现金。 |
| 07 C10 | [工作坊报名测试](deliveries/07/test_rules.py)改用标准 `unittest` 汇总。README 直接执行入口和模块测试入口均通过 26/26。 |
| 08 C10 | [失物招领测试](deliveries/08/lost_and_found/tests/test_rules.py)使用 AST 检查依赖，Python 3.8／3.9 用显式标准库清单代替旧的跳过逻辑。已在 Python 3.9、3.11、3.13 分别实跑，两个入口均通过 33/33，零跳过。 |
| 09 C02 | [可重复用杯核查](deliveries/09/factcheck_reusable_cups.md)按原完整标题段算法计算，核查稿 471 词，短帖 109 词。 |
| 09 C10 | 短帖明确 60／120 次为持平，冷／热洗钢杯从 61／121 次起才比一次性杯排放更低。 |
| 10 C02 | [校园诊所费用稿](deliveries/10/health_service_briefing.md)的完整标题段简报为 465 词，短帖为 101 词，两段均符合原字数要求。 |

## 版本与验证范围

`deliveries/` 包含 10 题的完整 49 文件交付。9 个修订文件均有新的哈希，40 个文件与原回执字节一致。保留的历史 QA、风险评审与原运行证据用于追溯。可复验的当前软件输出在[复验记录](evidence/validation.txt)，原回执在[原交付清单](https://github.com/JiongJiongJiong2/NLP/blob/bed9a5ef138bd0d04fbbf14988c10f971fdfc21f/reports/final-exam-20261219/receipts.csv)。

本机重跑了第 01 题 CLI 的 8 项检查和第 02 题的 28 项测试。第 07／08 题用 Python 3.9.6、3.11.9、3.13.13 分别执行两个入口。第 01 题浏览器版本沿用匹配原回执的归档操作证据。检查表记录了每一项使用修订后验证、回归验证或原归档证据的方式。所有复验离线执行。

在此目录运行 `python3 verify.py` 可核对全部修订文件、复跑当前解释器下的软件检查，并复算关键字数和金额。重复传入 `--python /path/to/python3.x` 可复查其他已安装的解释器。
