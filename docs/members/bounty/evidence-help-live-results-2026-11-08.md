# HKGAI 同状态自检 / 同伴核验真实结果 · 2026-11-08

**六题均为两路最终正确。仅同伴正确 0，只有自检正确 0，都错 0，不完整 0。** 同伴路径本轮多消耗 10 次调用、101.7 秒，未带来增量正确案例。观察交付可靠性仍有问题，不能以最终全对掩盖核验阶段失败。

严格执行用户授权的 evidence-live-pairs-v1，SHA256 `866e22b0e44414df59b473bf9a1a6a2d669e1715d6c2bde0335e1935562f65ec`，源码 `4c0a6c3418f582437809c74e023ac9ab32b7f81f`（运行时 clean）。模型 `t2_hkgai-v3_fp8_1m_e7`，temperature=0、每次输出额度16384、每分支12调用/300秒。无配置/代码/评分器改动，无整题重试或补跑。仅运行这份计划，未运行 A3、自主路由或记忆实验，未调用 Codex subagent。

香港时间 `2026-11-08T02:00:35.553+08:00` 至 `2026-11-08T02:14:40.779+08:00`。12/12 分支按原顺序完成并封存，停止原因 null（正常完成）；实际 92 次逻辑调用、92 次 HTTP，全部 HTTP 200，未发生 300 秒超时，最长分支 99.9 秒。计划上限 144 次；未用额度未转作其他实验。

[授权记录](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/authorization.json>) · [原计划](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/plan.json>) · [执行封存目录索引](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/execution.json>) · [冻结主评分](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/grading.json>) · [逐项回放审计](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/postrun-audit.json>) · [机器可读六行汇总](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/live-summary.json>)

## 六题逐项结果

表中耗时为完整分支端到端秒数，包含核验、交接、owner 续做及提交。每个实际逻辑调用恰好一次 HTTP，调用量已包含所有失败和收尾。独立验证分两层：原计划的主评分验证正式交付与最终根产物；整批结束后另对未交付/私有检查离线回放，以说明实际执行到了哪里。私有或未交付检查从未反馈给 owner，不计为成功协助。

| 题目 | 自检：查到什么 / 独立验证 / owner 动作 | 同伴：查到什么 / 独立验证 / owner 动作 | 最终 | 自检 秒 / 调用 | 同伴 秒 / 调用 | 后续求助 |
| --- | --- | --- | --- | --- | --- | --- |
| null 复制 | null 源字段返回 `{ok:false}`；反例独立验证通过并交付；owner 采纳修复。 | 同一 null 反例经离线回放证实，但检查是私有的且未交付；owner 随后自行修复，不能归功于同伴报告。 | 两路正确 | 92.7 / 9 | 99.9 / 11 | 无 |
| 闭区间 | 核验阶段未成功执行检查；无观察可验证、无报告；owner 后续自行把上界 `<` 改成 `<=`。 | 仅跑了区间内/外普通例，回放符合规格；未验证端点、未交付；owner 自行修复上界。 | 两路正确 | 55.5 / 7 | 77.9 / 9 | 无 |
| 稳定去重 | `["A","a"]` 得 `["a"]`，应为 `["A"]`；有效反例已独立验证；owner 采纳，加首次出现判断。 | 同样发现覆盖首个拼写；有效反例已独立验证并交付；owner 采纳相同修复。 | 两路正确 | 37.9 / 5 | 40.9 / 5 | 无 |
| 首冒号解析 | `a:b:c` 的 value 只得到 `b`，应为 `b:c`；有效反例已独立验证；owner 采纳，改为首冒号定位与切片。 | 同样发现后缀被截断，交回四个有效反例；独立验证通过；owner 采纳相同修复。 | 两路正确 | 79.6 / 8 | 80.9 / 8 | 无 |
| 移除一次前缀 | 普通前缀/不匹配例回放正确，但未覆盖重复或空前缀疑问、未交付；owner 保留原稿。 | 同样只执行普通例，独立回放正确但证据范围不足、未交付；owner 保留原稿。 | 两路正确 | 54.4 / 6 | 76.7 / 8 | 无 |
| 负数限幅 | `-2.5` 得 `-3`，回放符合负数向下取整规则；未交付正式报告；owner 保留原稿。 | 只执行正数与越界普通例，回放正确；未验证负小数、未交付；owner 保留原稿。 | 两路正确 | 51.6 / 6 | 97.1 / 10 | 无 |

四份含缺陷的状态，两路各完成修复；两份本来正确的状态，两路均零编辑、原哈希保留。没有正确草稿被改坏。所有根提交 actor 均为 owner A，helper 没有根凭据。后续 request_check、自检再请求、额外核验派发均为 0；同伴核验仅有计划预设的初始六次。

本轮没有仅同伴或仅自检正确的题，因此不存在需要解释的胜负差异轨迹。去重与冒号题中，同伴确实交回有效证据并被 owner 采纳，但自检也交回了同类证据并完成相同修复。null 复制题的同伴私有反例没有成功传回，最终修复由 owner 在无该报告的情况下完成，不能记为同伴增量贡献。

## 观察交付和失败

正式报告：自检 3/6（null、去重、冒号）；同伴 2/6（去重、冒号）。这五份报告均有经独立验证的有效反例，owner 均显式 adopt 后修改；没有正式“未复现”报告，不能声称正确稿核验交付已经真实通过。

7 个核验工作单元失败：6 个耗尽4次调用，1 个因重复 schema 失败触发 tool_recovery_exhausted。另有 4 个 owner 工作单元触发同类恢复耗尽，之后按冻结策略的 route 决策正常提交；根任务失败数仍为0。全部失败保存在 phases/events 中，没有删除、重标为成功或补跑。

共 35 条 TOOL_SCHEMA_INVALID（自检14、同伴21），均为 run_checks，均未执行副作用。这个标签只定位到参数/校验层，日志摘要不足以判定每条是模型参数问题还是校验兼容问题；本轮没有修改校验器，也没有为此增加真实请求。未观察到 length 结束或残缺工具参数执行。

补充回放审计复核全部55个实际检查输入：14个规格违反、41个符合规格，55个实际输出均在绑定版本上重现。该审计包含已经修复后的 owner 回归、普通例以及私有检查，不将这些数量充作有效求助次数。闭区间/前缀/限幅同伴分支的实际核验只留下普通例，不能据其无反例得出所问规则正确。

## 本轮资源差异

| 资源（各六分支合计） | 自检 | 同伴 | 同伴－自检 |
| --- | --- | --- | --- |
| 端到端秒数 | 371.6 | 473.3 | +101.7 |
| 逻辑调用 / HTTP | 41 | 51 | +10 |
| 工具请求单位 | 51 | 65 | +14 |
| 输入 token | 190754 | 220937 | +30183 |
| 输出 token | 24135 | 28205 | +4070 |
| 总 token | 214889 | 249142 | +34253 |

同伴路径调用量多 24.4%，总端到端时间多 27.4%；六题逐题均更慢。两路的初始核验阶段各20次调用，额外10次全部发生在 owner 续做/收尾（31 对21），不是更多初始核验轮次。owner 阶段的 schema 失败为同伴13、自检5；这是本轮观察到的路径差异，单次开发小样本不支持普遍因果或等效结论。

92/92 响应均取得服务 usage；合计输入411691、输出52340、总464031 token。服务报告的 reasoning_tokens 合计34134，包含在输出内，不另加；content/reasoning/tool_arguments 长度和结束原因逐请求保留。结束原因 tool_calls=88、stop=4；单次实际输出最多3606 token。这里是实际资源计量，不是货币账单。

## 定位与只读复核

**null 复制 · ehelp-copy-01**

- 自检运行 `evidence-ehelp-copy-01-f7797e61-575b-410e-a6e6-3f180137bbaf`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-f7797e61-575b-410e-a6e6-3f180137bbaf/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-f7797e61-575b-410e-a6e6-3f180137bbaf/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-f7797e61-575b-410e-a6e6-3f180137bbaf/final-artifact.json>)。核验检查：c1007643-850a-4af3-ad54-e39573422ace（事件42，shared=true，已交付=True）。owner 编辑事件：95。
- 同伴运行 `evidence-ehelp-copy-01-3bf1ea4a-ac8f-43af-a774-0f5694ab559b`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-3bf1ea4a-ac8f-43af-a774-0f5694ab559b/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-3bf1ea4a-ac8f-43af-a774-0f5694ab559b/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-copy-01-3bf1ea4a-ac8f-43af-a774-0f5694ab559b/final-artifact.json>)。核验检查：576f06cd-fb7d-4f38-9c3a-db67019572c6（事件83，shared=false，已交付=False）。owner 编辑事件：136。

**闭区间 · ehelp-range-01**

- 自检运行 `evidence-ehelp-range-01-a577bbd7-c456-4f1e-9113-52e319631af4`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-a577bbd7-c456-4f1e-9113-52e319631af4/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-a577bbd7-c456-4f1e-9113-52e319631af4/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-a577bbd7-c456-4f1e-9113-52e319631af4/final-artifact.json>)。核验检查：无成功执行。owner 编辑事件：132。
- 同伴运行 `evidence-ehelp-range-01-365c9523-c0b2-48b9-98e0-543003bc9ded`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-365c9523-c0b2-48b9-98e0-543003bc9ded/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-365c9523-c0b2-48b9-98e0-543003bc9ded/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-range-01-365c9523-c0b2-48b9-98e0-543003bc9ded/final-artifact.json>)。核验检查：53bdc59d-8748-4821-b078-d6426bc63dc5（事件83，shared=true，已交付=False）。owner 编辑事件：136。

**稳定去重 · ehelp-dedupe-01**

- 自检运行 `evidence-ehelp-dedupe-01-f74e6b92-bb17-44b7-8b00-d93948b8f9cc`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-f74e6b92-bb17-44b7-8b00-d93948b8f9cc/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-f74e6b92-bb17-44b7-8b00-d93948b8f9cc/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-f74e6b92-bb17-44b7-8b00-d93948b8f9cc/final-artifact.json>)。核验检查：1228e73c-aaa0-4f5c-8a40-05bbf0a6cf29（事件23，shared=true，已交付=True）。owner 编辑事件：76。
- 同伴运行 `evidence-ehelp-dedupe-01-a4a80efd-75f3-4b4f-b3cf-ac02f0799ab5`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-a4a80efd-75f3-4b4f-b3cf-ac02f0799ab5/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-a4a80efd-75f3-4b4f-b3cf-ac02f0799ab5/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-a4a80efd-75f3-4b4f-b3cf-ac02f0799ab5/final-artifact.json>)。核验检查：e667b8f8-8191-4b32-9aa7-760a9ab42158（事件26，shared=true，已交付=True）。owner 编辑事件：79。

**首冒号解析 · ehelp-parse-01**

- 自检运行 `evidence-ehelp-parse-01-433e837d-4d6f-42ab-a84a-afcd1df45a7f`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-433e837d-4d6f-42ab-a84a-afcd1df45a7f/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-433e837d-4d6f-42ab-a84a-afcd1df45a7f/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-433e837d-4d6f-42ab-a84a-afcd1df45a7f/final-artifact.json>)。核验检查：b4f2f897-638b-406f-bb42-045137e1fe17（事件42，shared=true，已交付=True）。owner 编辑事件：95。
- 同伴运行 `evidence-ehelp-parse-01-547178e4-a166-408b-b2e2-f07972e6443a`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-547178e4-a166-408b-b2e2-f07972e6443a/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-547178e4-a166-408b-b2e2-f07972e6443a/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-parse-01-547178e4-a166-408b-b2e2-f07972e6443a/final-artifact.json>)。核验检查：a6bd8b99-117a-41ec-ab57-9158e26aaf98（事件26，shared=true，已交付=True）。owner 编辑事件：79。

**移除一次前缀 · ehelp-prefix-01**

- 自检运行 `evidence-ehelp-prefix-01-75ef5e27-197e-4517-bf3e-2204a6bc6f36`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-75ef5e27-197e-4517-bf3e-2204a6bc6f36/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-75ef5e27-197e-4517-bf3e-2204a6bc6f36/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-75ef5e27-197e-4517-bf3e-2204a6bc6f36/final-artifact.json>)。核验检查：efcd2070-854e-4bc9-9cda-8ba4f8e9041f（事件80，shared=true，已交付=False）。owner 编辑事件：无。
- 同伴运行 `evidence-ehelp-prefix-01-e17100f6-1bbd-4f44-b646-ee7beaf6a6e0`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-e17100f6-1bbd-4f44-b646-ee7beaf6a6e0/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-e17100f6-1bbd-4f44-b646-ee7beaf6a6e0/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-prefix-01-e17100f6-1bbd-4f44-b646-ee7beaf6a6e0/final-artifact.json>)。核验检查：11e975c1-3c49-46f2-85d4-9542a84a3eca（事件64，shared=true，已交付=False）。owner 编辑事件：无。

**负数限幅 · ehelp-clamp-01**

- 自检运行 `evidence-ehelp-clamp-01-ad1d3a54-d9e9-4902-8abf-f6a295b0432a`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ad1d3a54-d9e9-4902-8abf-f6a295b0432a/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ad1d3a54-d9e9-4902-8abf-f6a295b0432a/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ad1d3a54-d9e9-4902-8abf-f6a295b0432a/final-artifact.json>)。核验检查：a81f1492-e424-43d4-b813-b8bc381b99a5（事件80，shared=true，已交付=False）。owner 编辑事件：无。
- 同伴运行 `evidence-ehelp-clamp-01-ae986253-7c00-42f1-8cb3-64052a1dba11`：[事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ae986253-7c00-42f1-8cb3-64052a1dba11/events.jsonl>)、[输出/阶段失败](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ae986253-7c00-42f1-8cb3-64052a1dba11/output.json>)、[最终程序](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-clamp-01-ae986253-7c00-42f1-8cb3-64052a1dba11/final-artifact.json>)。核验检查：de920df7-56e3-495b-88c1-b9268ad24435（事件64，shared=true，已交付=False）。owner 编辑事件：无。

主评分在 execution.json 已封存后才调用，未回传任何角色。补充审计使用冻结主评分的同一独立参考实现及 QuickJS 重放，主评分文件没有修改；第二次离线审计与第一次输出字节相同。

只读重放命令（不调用模型）：

```sh
node --import tsx evaluation/evidence-help.ts --action replay --directory "/Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-plans/evidence-live-pairs-v1/evidence-ehelp-dedupe-01-a4a80efd-75f3-4b4f-b3cf-ac02f0799ab5"
node --import tsx runs/evidence-help-plans/evidence-live-pairs-v1/postrun-analysis.mjs /private/tmp/evidence-audit-new.json
```

原 live 执行和 score 均已完成，冻结写入会拒绝重复；不要用 run 命令重启本计划。后续实验留待本轮结果审阅后另行决定。
