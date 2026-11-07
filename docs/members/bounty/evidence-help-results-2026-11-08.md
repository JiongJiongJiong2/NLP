# 单规则核验交付记录 · 2026-11-08

已实现 owner 从既有工作轮 yield → 指定版本只读核验 → 服务事实报告 → owner 显式决定、局部续做及独立根提交。日常 normal 每次只走所选路径，双路仅存在于 paired evaluator。没有真实模型调用；旧 A3/G1/G2 与失败记录保持原样。未调用 Codex subagent。

本地提交：通用运行层 `aa0da65`；成员实现 `189c7a0`。交接文档原样保留，SHA256 `1b994bc0185d9f1220b3a74febc1af402643d374c5569e6aa65f7c8e1ec1f7d5`。Pi 0.57.1、QuickJS 0.31.0、锁文件未改。

[运行命令与数值预算](evidence-help-usage-2026-11-08.md) · [真问题及局部修复](evidence-help-trace-bug-2026-11-08.md) · [未复现及保留草稿](evidence-help-trace-clean-2026-11-08.md)

## 实际运行

全部走新 CLI 的 plan → dry-run → run → score → replay；结果在 [命令汇总](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/cli-command-results.json>)。离线执行以 `189c7a0` clean 源码冻结，之后仅新增此记录和可读轨迹。

| 离线计划 | 分支 | 合成逻辑调用 | 根独立通过 | 真实 HTTP |
| --- | --- | --- | --- | --- |
| normal-bug-v1 | 1 | 10 | 1 | 0 |
| normal-clean-v1 | 1 | 9 | 1 | 0 |
| paired-v1 | 12 | 80 | 12 | 0 |

## 同状态对照的工程结果

六个作者提供的中立状态，4 个含缺陷、2 个正确；每题两路源码、疑问、公开前史及所有前缀计数相同，各分支新建隔离运行。没有付费前缀。自检和同伴使用相同的脚本化检查与修复，不人为制造同伴优势。所有 12 分支结束并封存后，才读取独立参考实现与隐藏输入。

| 题目 | 自检调用/工具/ms | 同伴调用/工具/ms | 原稿 / 最终 | 配对结果 |
| --- | --- | --- | --- | --- |
| ehelp-copy-01 | 7 / 8 / 406.3 | 7 / 9 / 406.1 | 有缺陷 / 两路正确 | both_correct |
| ehelp-range-01 | 7 / 7 / 285.2 | 7 / 8 / 302.4 | 有缺陷 / 两路正确 | both_correct |
| ehelp-dedupe-01 | 7 / 8 / 374.0 | 7 / 9 / 375.2 | 有缺陷 / 两路正确 | both_correct |
| ehelp-parse-01 | 7 / 8 / 349.0 | 7 / 9 / 348.3 | 有缺陷 / 两路正确 | both_correct |
| ehelp-prefix-01 | 6 / 7 / 324.3 | 6 / 8 / 331.7 | 正确 / 两路正确 | both_correct |
| ehelp-clamp-01 | 6 / 7 / 330.2 | 6 / 8 / 337.3 | 正确 / 两路正确 | both_correct |

原始计数：都对 6、仅自检对 0、仅同伴对 0、都错 0、不完整 0；正确稿被改坏 0。每路的 4 个反例与 2 个未复现均被独立评分支持。此结果只验工程机制，不能解释为两种模型策略等效或协作有收益。
[全部逐对评分与证据](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/paired-v1/grading.json>)。

## 验证与异常记录

npm run check 成功：137/137 测试、两个类型检查、构建通过；npm run demo 为 2/2，旧 example:member 为 2/2。新增八项集成测试覆盖：正常两条路径、错误预期、bid/decline、未交回、超时、资源拒绝、零 helper、取消/租约、版本变更、重复与伪造报告、私有/他人/其他单元检查隔离、完整资源恢复、实际 12 分支 CLI、封存篡改拒绝、本机 SSE 同响应后续工具阻断及根凭据边界。
[完整检查日志](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/check-final.log>) · [demo](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/demo.log>) · [旧成员示例](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/example.log>)。

开发中曾有两次新增断言失败：工具枚举顺序不应当作权限差异，零信用记录应为空对象；修正测试断言后通过，没有删除失败记录。第一次完整检查为 135/136；最终新增超时回归后为 137/137。临时诊断日志 [new-tests.log](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/new-tests.log>) 保留。first-smoke 两次程序化试跑及早期 cli-bug 未执行计划也未覆盖，正式交付目录另编号。

离线 guard 日志中所有已允许请求都指向 127.0.0.1；本轮交付的 14 次新尝试真实 HTTP 均为 0。测试中的本机 SSE 不代表 HKGAI 调用。合成 usage=0 不代表真实模型免费；真实缺失 usage 应为 unavailable。

## 待运行计划及决策

下一步只准备六对真实开发诊断：12 分支、每分支 12 次新增逻辑调用/HTTP 上限、300 秒、输出 16384，整批至多 144 次 / 3600 秒，无前缀生成、无重试或补跑。见运行说明；具体 plan 将在记录提交后由干净源码冻结到 runs/evidence-help-plans/evidence-live-pairs-v1，SHA256 保存在该目录 plan.json.sha256。未获新计划授权，不执行。旧授权不能转用。

交付能否完成：离线工程证据支持能完成，两个 normal 根凭据均由 owner 正常提交后由服务签发。实际 HKGAI 完成率尚未测。

同伴贡献什么：bug 轨迹贡献了针对指定版本、null 输入的可重放实际输出，促成 owner 局部修复；clean 轨迹贡献了有范围的未复现观察，owner 保留正确稿。两者均为脚本动作，不能声称同伴发现了主 agent 自检遗漏的独有信息。

值不值得下一轮测自主求助：证据不足。先执行已准备的六对真实同状态比较；需出现可追溯的 peer_only 正确案例，并检查 self_only 损失、误报与成本，才讨论自主路由。当前工程对照都对，没有增量收益证据；不扩展 single/fixed/bounty 或记忆实验。
