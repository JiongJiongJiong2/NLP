# 共享底座后续修复：G0 离线验收

本轮执行[用户交接任务书](foundation-repair-next-handoff-2026-11-05.md)，只修复 R1/R2/R3、离线验证并准备新的待授权计划。**真实模型请求为0，没有新真实成绩。** 未调用 subagent、创建额外对话、push 或合并，分支保持 ZiruiHuang。公共改动单独提交 `e6c01fc`，成员接入/评测/测试提交 `5a7c895`；依赖与锁文件未变，Pi0.57.1、QuickJS0.31.0保持固定。

## 实际改动

| 修复 | 函数与调用路径 | 可观察行为 |
| --- | --- | --- |
| R1 工具错误恢复 | PiRuntime 的 integrity authorize → schemaDiagnostic → 受保护包装器 → ToolDiagnostics；ArtifactRuntime连接服务显式状态 | 在副作用前识别原始不完整参数、实际schema错误/类型强转、未知工具和预算拒绝；执行后区分旧hash、operation冲突、取消/执行错误；后续真实请求得到有界反馈 |
| R2 整合版本绑定 | ArtifactService.verifiedDelivery → buildIntegrationInput/integrationPrompt → parseArtifactIntegration → 再校验 → import/submit | owner草稿与候选按角色/哈希分开；候选事实来自真实服务；错误hash/凭据/协议不导入、不追加决策；合法拒绝保留；fixed/bounty/snapshot共用 |
| R3 不提交检查 | ArtifactService.tools注册run_checks → runChecks → 原QuickJS checkSyntax/executeCode | public/custom只读检查后仍能编辑；没有receipt/发布/结算；来源标识、null/缺期望、版本变化和根case计量均明确 |

新profile `artifact-foundation-repair-v3`；提示 `artifact-code-v3`；诊断 `tool-recovery-v1`（hintAfter2、stopAfter3、最近8条）；检查 `artifact-checks-v1`（每次1–8 custom cases、根累计64、批次输入/期望1MiB、整次检查含编译/执行最多2000ms并受剩余资源限制）；整合 `artifact-integration-v1`。代码阶段仍可直接check_submit，不强制先检查或求助。

Pi参数预检复用固定SDK的实际validator，并拒绝隐式类型转换；TypeBox用于字段路径。相同工作单元、版本、工具、错误和字段指纹重复两次后，下一请求收到一次恢复提示；第三次结束为tool_recovery_exhausted。get_state、正常检查、换callId/operationId不解除故障；实际有效编辑改变版本后清除计数。每个请求按workUnit/logicalCall/toolCallId去重，记录参数长度/哈希/字段名，不默认保留完整参数代码。wire占位{}与原始字节真正{}分开。

custom case计数跨actor/工作单元共享，预留后取消/失败不退款。跨实例恢复须携带完整CustomCaseUsage，缺字段明确拒绝，不能补成零消耗；状态中的remaining/limits不会覆盖计数。未知中断批次执行数用unknownExecutionBatches表达，不伪造完成数。默认检查私有，shareEvidence=true才显式把对应哈希证据交给owner，且保留自拟期望来源。

ArtifactReceipt v2、TaskResult完成语义、旧IntegrationSchema及其旧调用方保留；事件外层仍为1。toolCalls仍是请求/协调单位，不改为成功次数。没有改QuickJS隔离器的宿主能力，也未修改node_modules。当前公共契约见[执行说明](../../artifact-foundation-v2.md)。

## 最终验证结果

[最终机器验收](../../../runs/foundation-repair-validation-2026-11-05-release/validation.json)及其sha256保存命令日志、代码哈希、网络证据和历史核验。`npm run check`退出0：类型检查、evaluation类型检查、**121/121测试，零失败、零跳过**、构建通过。[完整日志](../../../runs/foundation-repair-validation-2026-11-05-release/check-final.log)。这是本轮最终源码的结果，不引用旧106项替代。

`npm run demo`与`npm run example:member`均退出0，各完成2题/4次离线逻辑调用；最终日志在同一验证目录的demo.log/member.log。tsx的本机IPC及合成SSE监听曾被沙箱拒绝，允许本机测试后完成；没有改用真实服务。早期schema复用问题由实际Pi工具循环发现并修复，最终三方法注册同一份schema。

| 实际CLI，三道开发题 | 独立夹具验收 | 合成调用 | run_checks | 绑定整合决策 | HTTP |
| --- | ---: | ---: | ---: | ---: | ---: |
| single | 3/3 | 11 | 6 | 0 | 0 |
| fixed | 3/3 | 26 | 12 | 3 | 0 |
| bounty | 3/3 | 59 | 6 | 3 | 0 |

目录分别为 `runs/foundation-repair-offline-2026-11-05-{single,fixed,bounty}-release`，各有manual-plan、execution、grading、repair-summary及全部封存产物。每题独立根预算，bounty的59是三题之和，单题未超过32。夹具刻意覆盖首次helper失败、第二helper执行及整合；不代表真实模型自主合作。最终入口记录的全部TypeScript/包配置哈希与交付代码一致。

新六单元CLI完整夹具计划在 [foundation-repair-offline-matrix-2026-11-05-release](../../../runs/foundation-repair-engineering/foundation-repair-offline-matrix-2026-11-05-release)：实际6单元，13次合成调用、0HTTP；A组四次是脚本语义拒绝，不算解题成功；B组独立夹具验收2/2。错误候选hash、停在A组、人工复核绑定/拒绝/继续及禁止重复执行均有回归。所有评分均在对应产物冻结后执行，没有反馈给Agent。

共享模型传输的fetch被[离线守卫](../../../evaluation/analysis/offline-network-guard.mjs)限制为loopback，最终记录45个本机SSE请求，**外部尝试0、真实provider请求0**。[请求日志](../../../runs/foundation-repair-validation-2026-11-05-release/network-final.jsonl)只记录origin/允许状态，不含认证头。mock矩阵及三方法均无HTTP；其计量不能当作付费模型用量或正确率。

## T1–T14 对应证据

回归主体在 [foundation-repair.test.ts](../../../tests/foundation-repair.test.ts)，提交前后取消等保留测试在 [foundation.test.ts](../../../tests/foundation.test.ts)。下表对应完整TAP名称及上述日志，不以直接service调用替代Pi接入。

| 编号 | 已完成的离线观察 |
| --- | --- |
| T1 | 本地HTTP SSE正常tool_calls/DONE但原始JSON残缺：WIRE_ARGUMENTS_INVALID、schema不可用、无编辑；usage保留 |
| T2 | 同一真实Pi循环收到edit_file({})：TOOL_SCHEMA_INVALID含baseHash/mode/operationId/text，与logicalCall关联，无副作用 |
| T3 | 检查下一次实际HTTP请求中出现恢复字段和提示；之后合法短编辑、正式提交成功，5逻辑调用=5本机请求，无重试 |
| T4 | 重复空/仅换operationId，穿插get_state：指纹计数1/2/3，第5个请求后停止，无第6个HTTP/预算重置 |
| T5 | 正常public/custom检查与不同错误期望不会被当成无效参数循环；合法编辑后该故障计数重置 |
| T6 | 旧owner非法、新helper有效：完整序列化输入角色/hash/source/语法分别绑定，无旧pending指令混入bound布局 |
| T7 | 错误candidateHash、假签名、旧版本、过期/错goal凭据均拒绝；合法语义拒绝保持owner原文；snapshot实际分支覆盖 |
| T8 | 合法整合root凭据绑定新hash；决策期间取消无导入/根凭据；原提交前后取消及同批晚到工具保护仍通过 |
| T9 | public/custom通过、失败、缺expected和expected:null分开；检查无receipt仍可编辑，最终提交仍走服务 |
| T10 | 旧hash、取消、短时限、过大输入、64case耗尽、跨actor/工作单元/实例恢复、检查中改版均覆盖；非当前结果不冒充当前 |
| T11 | 检查不改文件、原输入、公开样例、其他actor；无process/require/fetch/Deno/Bun；测试证据仅显式共享 |
| T12 | single/fixed/bounty真实入口注册相同五工具schema、限制与预算；固定/普通悬赏实际整合，snapshot合法拒绝/错hash/取消/整合均覆盖 |
| T13 | 核验封存后重跑公开规格复核，四份旧产物已知错误及原no-op seed环境对照均复现，没有读取隐藏用例 |
| T14 | 无绑定live opt-in、源码/config/输入seal不符、重复运行/继续、无人工复核均在请求前拒绝；无真实密钥可dry-run；服务归因不读取模型自然语言理由 |

## 历史记录和补充诊断

旧时间矩阵30次/367个封存文件、新底座旧校准12次/268个封存文件及其plan/grading/summary锚点均未改写，原成绩保留。最终机器验收保存了核验摘要。新[公开规格回归](../../../evaluation/fixtures/foundation-repair-public-regressions.json)与[只读审计入口](../../../evaluation/audit-foundation-repair.ts)独立于旧题包/旧评分；结果为 [foundation-repair-public-audit-2026-11-05.json](../../../runs/foundation-repair-public-audit-2026-11-05.json)。

该审计确认：旧第5次的25份完整参数字节数为2，哈希均等于真正`{}`，因此确实缺四个必填字段。这补充了旧报告“只有isError、原因未定位”的判断；仍不能还原当时完整反馈或断言模型没有收到错误。旧6/7/8/11正式产物均丢失自己的__proto__键；8还接受/01；11还拒绝copy null和move到根。原不可变五样例均通过，原seed在相同执行器中保留该键，说明这些公开规格错误不必靠隐藏测试定位。四例仅用于本轮离线诊断，不自动注入G1提示，更不是未见测试。

`runs/`被忽略，完整原始证据保留本机，不随git发布。需要移交时连同目录及哈希迁移；原记录含绝对路径，路径映射也应保留，不能改写seal或伪称只拿代码就有证据。

## 门槛和未完成事项

R1/R2/R3及T1–T14已通过G0工程门槛，可以申请[具体G1计划](foundation-repair-g1-plan-2026-11-05.md)的授权。该结论不是“真实模型已经恢复成功”。HKGAI是否纠正空参数、是否使用自拟检查、是否仍引用错误版本、能否给出正确Patch，均待新的真实观察；原始截断的完整上游因果仍未解决。

本轮不执行真实计划。独立的新计划只在最终文档提交、工作区干净后生成并dry-run；机器文件source/哈希为实际冻结依据。旧十二次授权已耗尽，新计划需用户随后明确授权；不因离线通过自行继续，不做付费冒烟或机制矩阵。
