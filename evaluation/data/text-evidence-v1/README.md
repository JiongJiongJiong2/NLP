# 本地 RFC 文本资料小集 v1

这是开发者整理的封闭资料试点，不是新 benchmark，也不是 HoVer adapter。`dataset.json` 登记开发与留出各 12 题、各 6 family、每 family 2 题。四个 family 采用可分别收集证据的结构，两个采用 URI/条件处理等顺序约束作为对照；这种结构标签不保证协作有效，也不构成难度校准。

每 family 的 corpus 有 6 份短摘录文档，题目有 2–3 个公开目标。采用短摘录以控制第一轮规模；同 family 两题共享材料，不能把它们视为独立 family。开发集包含 2 道资料不足题；JSON 两题均含旧/新版本干扰，公开规则预先定义优先级。所有入选题在任何模型预跑前固定，未按 S/F 结果筛题。

`raw/` 保留 25 份 RFC 官方完整原始文件及获取清单，所有作者、版权、法律声明保留。`extraction-manifest.json` 记录原始 SHA256、规范化后的一基行范围及段落哈希。摘录只去掉文件首 BOM、将 CRLF 规范为 LF，再选取连续原文；不改写原文。每份公开文档标注 IETF/RFC 编号、URL 和使用依据；IETF Trust [TLP 3.c.iii](https://trustee.ietf.org/documents/trust-legal-provisions/tlp-5/) 允许按其归属及通知条件使用未修改的片段，旧 RFC 以原文声明为准。原始 RFC 信息入口为 [RFC Editor](https://www.rfc-editor.org/)。

公开任务和 corpus 在 `public/`；gold、一次性准备程序和数据审计程序在 `private/`。这是模型工具与程序加载路径的隔离，不是对宿主用户的文件系统安全隔离。plan/dry-run 只哈希隐藏文件，不解析期望；run 不导入 scorer/gold。score 在阶段结束后加载 gold。

数据由同一实现 Agent 在独立的数据准备步骤中创建并作第二遍来源核对，标记 developer-verified。没有独立人工审核，没有伪造审核人。留出组与开发组的 family、主要 RFC sourceId 不重叠；同一准备者接触过留出标注，因此不能声称双盲或完全未受人工/实现者知识影响。通用技术概念仍可能重叠。此后没有用留出期望调策略；R1 不运行留出题，R2 需要新计划。

评分要求正确标签和必要证据包；一个目标可能有多个可接受包。复合支持需要覆盖全部前提，复合反驳可以由矛盾前提成立；不足只相对于选定摘录，不能解释成现实世界没有相关机制。公开题目不附 gold 段落位置、真值或正确求助请求。摘要、relation 和 explanation 仍是模型判断。评分器没有通用自然语言蕴含判官，未标注的新证据不会被临时算作通过。

离线准备审计：`python3 evaluation/data/text-evidence-v1/private/audit-data.py`。该程序会读标注，只能作为数据准备/离线审核使用，不能导入执行依赖图。它核对 24 题结构、所有证据引用、连续摘录字节与来源拆分；语义正确性来自额外的开发者阅读，不能把结构审计脚本当成语义真值来源。

本目录的 `.gitattributes` 对 raw/*.txt 关闭文本换行转换及 whitespace 检查，保留上游原始字节和原有空格；不通过修剪 RFC 原文来使格式检查通过。
