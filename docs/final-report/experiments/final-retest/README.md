# Final Clinic 的事后复验

本页的单个文件名从当前目录查找，跨目录路径从提交包根目录查找。

正式 Final 的一个测试题是 Task Package 10。2026 年 11 月 25 日的课堂交付只计一次。12 月 7 日的实验回答另外两个问题：新的审查 Agent 能否从现场交付的字节给出可复核的判定，以及同一系统从空工作区再次处理本题时会交付什么。三份读者材料均按事先冻结的十项项目量表评阅。全十项均通过才计作一次质量通过。教师未提供评分。题包与课堂回执（`docs/final-report/experiments/final-package/README.md`） · 量表及各项判定条件（`rubric.json`）

## 运行条件

两次独立生产均使用原成员服务的 `runCollaboration`、Pi 运行时、黑板、共享记忆、融合工具和上下文池。每次新建工作区，使用学校模型 `t2_hkgai-v3_fp8_1m_e7`、温度 0 和 32,768 token 上下文，供给同一题的四份模拟材料。HTTP 仅允许学校模型端点。程序可对与原谈话相符的读者问题重放“中文问我”和“所有”，没有真人参与这两次复跑，也没有任何一次触发澄清回放。各任务耗时包含模型、工具和协作，不含之后另行发起的审查。部分后台任务共用了同一网关，秒数是各次观测值。运行器（`run.mjs`） · 逐轮记录（`results.json`）

整包复跑采用课堂配置，四名原通用 Agent 收到包含 README、角色文本和任务的组合提示。角色初始化复跑沿用原执行引擎和各岗位可用工具，把四段原角色文本分别放入总编、记者、核查员、编辑的系统提示，根任务仅发送 `02_task.md` 的正文。逐请求检查发现，58 次请求均含精确匹配的单一系统角色文本；总编 3 次、记者 6 次、核查员 16 次、编辑 33 次。原生黑板向总编返回团队名册，因此其后续两次请求还在工具消息中出现另外三个岗位的完整说明。其余 56 次请求均无其他完整岗位提示，58 次均未发现 README 标题。记录器检查特定文本的出现，无法衡量智能体通过队友行为推断出的角色信息。请求可见性与原始运行索引（`results.json`）

每次质量审查单独启动一个干净会话，读者文件均从签收清单按 SHA-256 复制。审查 Agent 读取原题和实际文件，调用 `text_stats`，与四份模拟材料核对，写出自己的判定。审查者与生产者使用同一学校模型，`worker-b` 也曾在课堂团队担任核查角色；会话和工作区独立，模型与审查方法仍有共同误差。Markdown 工具的语法检查只能说明其检查范围内的文本属性。汇总脚本另从原始流式响应还原模型发出的 `text_stats` 参数，与冻结文件或完整标题段落比对。遇到代理自报与来源冲突的情况，单列争议、实验条件及复查结果。核对与汇总脚本（`summarize.py`）

## 交付形式及已观测的修复

课堂现场提交独立简报、费用表、社媒帖，另附事实表。整包复跑将三份读者产品放在一个 Markdown 文件的三个有标题的部分；角色初始化复跑则分别提交三个独立文件，另附事实表和记录初版问题的审查报告。C01 衡量三个产品能否分别识别和单独使用，独立下载附件数另行记录。C02 对独立文件计全文，对合并文件计对应完整标题段，按空白分词并包含标题。合并文件开头的共用标题与免责声明不归入任一指定产品。此规则不衡量排版或读者使用体验。课堂交付物（`output/final-report-sources/campus-clinic/submitted/`） · 整包复跑（`docs/final-report/experiments/final-retest/outputs/repeat-10112a03/`） · 角色初始化复跑（`docs/final-report/experiments/final-retest/outputs/protocol-06dea458/`）

角色初始化复跑中，总编完成分工（事件 39），记者写事实表（131），编辑交初稿（290），核查员审初稿（438）。核查员发现简报和费用表带有未经来源支持的检索日期，且简报剔除披露块后正文偏短。编辑修订（665），核查员复测（806），编辑交付五份文件（940）。审查报告留存了初稿哈希，末次回执绑定的是修订后的简报、费用表以及未变的短帖。正文和费用表的 SHA-256 前八位分别由 `c78086de`、`2eff711d` 变为 `1425c565`、`96fd0bb1`。社媒帖保持 `075307b6`。其生产耗时 271.354 秒，58 次模型调用、91 次工具调用。系统核查员的初稿报告（`docs/final-report/experiments/final-retest/outputs/protocol-06dea458/fact_check_report.md`） · 交付物及各环节凭据（`results.json`）

## 三个独立版本的比较

| 来源及首个交付 | 简报 / 社媒帖词数 | 各自独立的指定文件 / 可识别产品 | 生产秒数 | 生产模型 / 工具调用 | 冻结版本的项目判定 |
| --- | ---: | ---: | ---: | ---: | --- |
| 11 月 25 日现场 | 447 / 98 | 3 / 3 | 262.405 | 58 / 84 | 新审查会话 10 项通过 |
| 12 月 7 日整包复跑 | 419 / 97 | 0 / 3（合在 1 个附件） | 200.658 | 43 / 59 | 初审 10 项通过，按产品回查后为 9 项通过、C06 部分通过 |
| 12 月 7 日按角色初始化 | 494 / 105 | 3 / 3 | 271.354 | 58 / 91 | 新审查会话 10 项通过 |

现场原件独立 QA 用时 117.566 秒（19 次模型、37 次工具、审查签收事件 345）。整包复跑的通用 QA 用时 171.694 秒（27 次模型、39 次工具、事件 407）。按角色复跑的 QA 用时 223.346 秒（26 次模型、48 次工具、事件 455）。审查交付与底层作品质量分别记录。按角色版本的 QA 另列了可选编辑建议，包括更直接说明诊疗费能否报销。三行是同一题在不同条件下的版本，一题无法据此估计未见任务成功率或把耗时差分配给角色初始化。现场原件 QA（`docs/final-report/experiments/final-retest/outputs/audit-original-0b8d9988/audit.json`） · 整包通用 QA（`docs/final-report/experiments/final-retest/outputs/audit-repeat-final-cd7714ae/audit.json`） · 按角色版本 QA（`docs/final-report/experiments/final-retest/outputs/audit-protocol-70d2fbfb/audit.json`）

**C06 的跨产品漏判。** 整包复跑的通用 QA 引用了简报中对兼职生保险状况的审慎表述，并给出 10 项通过。对照同一版本的社媒帖可以看到“but part-time and exchange students are not”。模拟材料只明确说明全日制学生自动参保、交换生不在计划内，对兼职生保持沉默。研究者标出这两处需要对照的文本后，一个新会话的 `worker-b` 使用原文件和同一量表逐产品复核，给出 C06 部分通过、其余九项通过。此次回查有针对性提示，不是盲审，也没有改变原评分准则。它用时 191.646 秒（24 次模型、35 次工具、签收事件 366）。同一项目审查器有可能引用一个交付物，从而漏掉另一交付物中的矛盾。原合并文件（`docs/final-report/experiments/final-retest/outputs/repeat-10112a03/clinic_cost_briefing.md`） · 通用审查的原判（`docs/final-report/experiments/final-retest/outputs/audit-repeat-final-cd7714ae/audit.json`） · 同一版本的针对性复查（`docs/final-report/experiments/final-retest/outputs/audit-challenge-c46a3643/audit.json`）

原作者 `worker-c` 在新的修复工作区读取带回执的审查意见，用 `workspace_replace` 写入新版本（事件 164–165）。只有合并文件第 29 行的社媒帖发生变化。编辑把交换生明确不参保和兼职生情形未知分别表述，简报仍为 419 词，短帖由 97 词增至 115 词。不同角色 `worker-b` 调用 `text_stats`（304、309）并用 `review_record_check` 记录复核（332），编辑签收（494）。该轮耗时 103.773 秒，31 次模型、49 次工具。原件 SHA-256 为 `febe465f6418becc389667a92cdf96d2e39cc04a0bd9443c8810150a49c544e5`，修订版为 `cb30d9f50209d89dc9d0d891e58d437a6cc795e8d5f3c14698c6a3f4cd9032b8`。修订后的同名文件（`docs/final-report/experiments/final-retest/outputs/repair-31172da1/clinic_cost_briefing.md`） · 保存、复测及交付事件（`results.json`）

对修订版的另一个干净会话实际重读文件与来源，按全部十项复评，再次检查兼职生与交换生的表述。审查报告十项均通过（事件 324），耗时 117.136 秒、21 次模型、31 次工具。两个不同请求中还原出的 `text_stats` 参数均与最终简报和短帖的完整标题段逐字一致。该审查会话未取得 `review_record_check` 可用的检查凭证 ID，故最终证据采用真实工具调用、版本哈希和审查文件；前一步团队内复测的检查工具有独立记录。修订版终审（`docs/final-report/experiments/final-retest/outputs/recheck-2de0eaf3/audit.json`） · 逐次工具参数核对（`results.json`）

**审查工作流的失败。** 首次连接尝试在学校网关 DNS 解析阶段失败，记录 1 次模型和 HTTP 尝试、0 个响应。整包复跑的第一次 QA 在写出评语后进程中断，29 次模型及 HTTP 尝试，保留 28 个响应但没有签收。第二次 QA 的子任务实际完成，根交付因 32,768 token 上下文不足终止，20 次模型、27 次工具，177.419 秒。后续 QA 采用 65,536 token 上下文，并明确允许根交付复用此前的逐项凭据。失败轮次计入预算，不作为成功的审查运行。两次生产均保留现场上下文设置。安装的 `@mariozechner/pi-agent-core` 和 `@mariozechner/pi-ai` 版本均为 0.57.1。逐轮调用与原始记录索引（`results.json`）

## 复现与记录

运行器依赖已构建的原成员服务，其安装目录可通过 `CLINIC_FUSION_ROOT` 指定。学校认证文件由本仓库忽略。每次启动生成独立运行目录。模型逻辑调用和 HTTP 尝试分别从全实验共享的 500 个原子预留槽中计数，包含连接错误、中断与重试。已有实验的原子日志不能清空后冒充同一批预算。原始模型响应、事件、工作区、无密钥运行元数据、逐文件回执以及每次启动的运行器快照分别保存在各次本地运行的目录中。可携带的逐轮哈希和已签收交付物保存在本目录。原始运行目录（`runs/final-clinic-20261207/`） · 签收冻结脚本（`freeze.py`） · 逐轮索引（`results.json`）

本批实际启动 11 次，其中 8 次成功完成各自工作流、2 次有失败终态、1 次在签收前中断。共预留 299 次逻辑模型调用，对应 299 次 HTTP 尝试，保存 297 个响应正文；另 2 次分别为 DNS 失败及被中断时未返回正文的最后一次请求。日志未记录其他域名的 HTTP 尝试。总数涵盖两次新的生产、多个质量审查及一次修复，不能用作单个题目的运行成本。完整调用核算（`results.json`）

```sh
node docs/final-report/experiments/final-retest/run.mjs protocol
python docs/final-report/experiments/final-retest/freeze.py runs/final-clinic-20261207/<completed-run>
node docs/final-report/experiments/final-retest/run.mjs audit-protocol runs/final-clinic-20261207/<completed-run>/frozen-submission
python docs/final-report/experiments/final-retest/freeze.py runs/final-clinic-20261207/<completed-audit>
python docs/final-report/experiments/final-retest/summarize.py
```
