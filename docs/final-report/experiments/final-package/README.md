# 现场 Final 题包与交付物核对

本页的单个文件名从当前目录查找，跨目录路径从提交包根目录查找。

用户指定的 `nlp final test.zip` 是本组的现场 Final，包名为 **Task Package 10: Campus Clinic Cost Briefing**。ZIP 只有一个任务，内含使用说明、四个编辑部角色的初始化文本和一份任务提示。三份文本依包内顺序（README、角色、任务）各去除首尾空白，再用两个换行连接，逐字符等于 11 月 25 日课堂运行 `workspace-task-13a588c5-cafacd69` 的根任务提示。报告应将该次课堂运行计入 Final 单题一次。该包未提供教师评分或其他组的任务。已封存的完整输入（`output/final-report-sources/campus-clinic/tasks.json`） · ZIP 及每个成员文件的 SHA-256（`verification.json`）

## 下载文件与系统回执

归档中保留了用户指定的原始现场 ZIP（`nlp-final-test.zip`），与核对时读取的下载文件字节相同。

现场任务指定三个交付物。事件 #949 的发布角色 `worker-c` 提交了全部三项，另外附上记者的事实表。下表中的文件大小与哈希均已用下载文件、原运行归档与 #949 比对。原始交付事件（`output/final-report-sources/campus-clinic/events.jsonl`） · 可复核的四份系统交付（`output/final-report-sources/campus-clinic/submitted/`）

| 现场交付文件 | 与回执相符的下载文件 | 字节 / SHA-256 前八位 | 第一次保存该版本的系统 Agent 和事件 |
| --- | --- | --- | --- |
| 指定的 `briefing.md` | 本次指定的四个下载文件中缺少，从原运行归档取得 | 2,657 / `4f407eb1` | `worker-c`，#273 |
| 指定的 `fee_table.md` | `fee_table.md` | 2,489 / `0f4c4d6f` | `worker-c`，#320 |
| 指定的 `social_post.md` | `social_post.md`、`social_post (1).md` 完全相同 | 588 / `fc10ae69` | `worker-c`，#394 |
| 附件 `source_fact_sheet.md` | `source_fact_sheet.md` | 4,945 / `cd8b6ad3` | `worker-a`，#156 |

因此，四个下载文件对应三份不同内容，涵盖指定交付物中的两项。原系统回执和按哈希保存的归档涵盖指定交付物 **3/3**。原短帖在 #364 曾有一个 71 字节版本；`worker-c` 在 #379 读文件、#394 写入 588 字节最终版。两份下载短帖都对应最终版。

## 要求、观察与证据范围

| 题面要求 | 当时的系统行为与现存交付 |
| --- | --- |
| 为新生写 400–500 词简报和 80–120 词短帖，提供费用表 | 核查者 `worker-b` 在 #540、#547 调用 `text_stats`，#708 登记 447 词、98 词。该登记引用 #680 的求和凭证，两个输入来自核查者转录的计数。审计对最终文件按空白分词、含标题重算，确认为 447 词和 98 词。 |
| 使用四份模拟材料，费用不得冒充真实公布值 | 三项指定成品均明示模拟性质。简报第 6、9、12 行及“未知项”一节分别对应四组资料。发布事件前记录的 84 次工具调用中，网络搜索与抓取均为 0 次。资料核对为限定样本的文本对照。 |
| 说明收费、保险覆盖和缺失信息 | 简报及费用表列出两种学生身份的模拟诊金、三日基础药、其他药与化验、参保条件、80% 报销、每学年 HKD 2,000 上限和 90 日申报期。#710 的来源核查登记引用 #694 的算术凭证。凭证里的来源标签由 Agent 输入，其中 `80 ÷ 2,000 = 0.04` 不能验证报销比例。逐项事实须回到模拟材料核对。 |
| 妥善处理模拟材料的内部冲突与缺口 | 简报和费用表保留 2023 年 FAQ 与 2026–27 年收费表的分歧。短帖提醒核实当期收费。三份成品均列出牙科、物理治疗尚未定价；简报与表格还指出化验最高费用等缺口。该措辞反映系统对模拟材料的处理。 |
| 四个角色与真人请求者协作 | 四个可追踪执行身份为调度员、记者 `worker-a`、事实核查员 `worker-b`、撰写与交付者 `worker-c`。#40 和 #53 为两次真实 `ask_human` 调用，回应分别要求使用中文、确认受众为所有新生。原协议要求逐个初始化角色，再单独发送任务正文；本次实际将包括标题和角色在内的整包作为一条请求，由调度员在 #66 指派三项工作。此处存在输入与角色初始化协议偏差。 |

以上内容对照来自已提交文件，不能替代教师的编辑质量评阅。简报（`output/final-report-sources/campus-clinic/submitted/briefing.md`） · 费用表（`output/final-report-sources/campus-clinic/submitted/fee_table.md`） · 短帖（`output/final-report-sources/campus-clinic/submitted/social_post.md`） · 问答与待审状态（`output/final-report-sources/campus-clinic/workspace-excerpt.json`）

## 性能与复现

根任务执行及交付 **1/1**，计划子任务 **3/3**，计入规划和最终交付共完成 **5/5** 个角色执行段。从运行开始至结束 **262.405 秒**，58 次逻辑模型调用、84 次工具调用，含真人澄清时间。题包中的“约十分钟”描述预期规模。本包只有一个题目，无法由单题估计普遍成功率。运行后工作区为 `awaiting_review`，统一自动评估 `checked=0, passed=0, successRate=null`，本次材料没有教师给出的正式质量分。系统运行报告（`output/final-report-sources/campus-clinic/report.json`）

交付回执 #949 有三个可复算的起点。从 `report.json` 的运行起点计为 262.346 秒，从 `run.started` 事件 #1 计为 262.345 秒，从黑板开始规划的 #2 计为 262.326 秒。前述 262.405 秒包含收尾，取自运行器的总耗时字段。

调度员在 #24、#30 两次搜索显式记忆，全程没有 `memory_write` 调用。运行内上下文池发布了 12 条记录，包括两条真人答复、六条产物记录和四条交接记录。记者 `worker-a` 在 #114、#115 取回 #41、#54 发布的两条答复，随后发布事实表和交接信息（#158、#170）。六次上下文读取中，另外四次按观察编号取回记录。上述证据限定在同一场次。

系统共尝试登记检查 10 次。#708、#710、#914 获得登记，另外七次因本次角色执行缺少有效的检查凭证而被拒。三个成功登记分别引用 #680、#694、#900 的算术凭证。原始输入、运算与结果保存在 `verification.json` 的 `checkRegistrations` 项；“登记成功”记录了工具对凭证的接受，任务质量仍须按对应要求验证。

解压提交包后，可以从包根目录核对归档题包与现场输入、所有交付文件的哈希，并复算计时、记忆和检查登记。只需 Python 标准库。

```sh
python -X utf8 docs/final-report/experiments/final-package/verify.py --archive-only
```

校验脚本需要 Python 标准库、本仓库保留的原运行副本，以及用户指定的 ZIP 和四份下载文件。脚本只读这些文件，不调用模型或执行教师任务。归档校验已实际运行。原始 ZIP 的 SHA-256 为 `1adf0d5183d9795c53950c9178004da7d301384317f978323bca079c0f6c7839`。校验脚本（`verify.py`） · 逐文件校验结果（`verification.json`）

```sh
python docs/final-report/experiments/final-package/verify.py --downloads "<folder containing the ZIP and four downloads>"
```
