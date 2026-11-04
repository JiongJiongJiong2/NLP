# 共享执行底座修复与真实交付校准

本轮按[用户任务书](foundation-repair-handoff-2026-11-04.md)完成共享底座修复、离线验证及最多十二次真实校准。实际十二次全部执行、冻结后统一评分：single 独立通过 **4/6**；六次历史合同快照中 helper 正式提交并公开接受 **3/6**，owner 整合 **1/6**，根任务独立通过 **0/6**。真实机械交付链路已经出现，尚未得到正确的 JSON Patch 交付，也不能据此声称悬赏提高正确率。

## 冻结条件与证据

分支保持 `ZiruiHuang`，本轮只做本地提交，无 push、合并、额外对话或 Codex subagent。公共底座提交 `63b3640`，成员接入、校准入口与测试提交 `5ed8734`，原任务书/计划提交 `1d31419`，实际工作额度提示修正 `086e836`。真实运行冻结于干净源码 **`0c0cb1c08794a642ee792a8225346ccc08c4f0b9`**。结果分析脚本随后在 `6875a71` 增加汇总字段，不改变冻结输入、运行代码、产物或评分规则；其独立哈希记入 summary。

模型 `t2_hkgai-v3_fp8_1m_e7`，HKGAI 兼容接口 `/v1`，temperature=0，种子不支持，服务端具体模型修订 unavailable。Pi 0.57.1 / QuickJS 0.31.0 与锁文件保持不变。所有模型调用通过同一 PiRuntime 与仓库维护的 `compatible-sse-v2`，每个逻辑调用只尝试一次 HTTP，没有 SDK 隐含重试或额外 API 冒烟。密钥只在忽略的 `.env`，未进入证据或提交。

计划创建于 2026-11-04 16:00:20 UTC；真实执行为 **16:04:01–16:18:23 UTC，即香港时间 11 月 5 日 00:04–00:18**。计划 SHA-256：`ff249390b1c83141f2cdb889ecb8f682d9128233437670b9bb0b20da840b1f3f`。

唯一真实目录：[foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb)。其中 [plan.json](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb/plan.json)、[execution.json](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb/execution.json)、[grading.json](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb/grading.json)、[summary.json](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb/summary.json) 均附独立哈希。summary 的逐项 directory/runId 可定位全部 manifest、事件、版本、公开快照、凭据、恢复状态及最终文件；completion 封存覆盖实际文件。

独立评分在十二次均结束后才执行，采用新规则 `artifact-content-v1:b61844be49a57eafa75ff0a344f02e69921903d3f98d13079e45a425409616c1`。先验证真实 root 凭据、签名、角色/目标、基础与最终哈希，再调用原开发题内容评分器；work 凭据另报。没有根提交即失败，不用私有文件冒充交付。评分没有反馈给模型，未据隐藏结果选择版本。旧成绩未追改。[运行后核验](../../../runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb/postrun-audit.json)核对了旧367份、新268份封存文件和冻结源码，无哈希不符；1127个文件的凭据扫描无泄露，七次完整性拒绝的工具执行区间内均无产物事件。

## 工程改动与离线验证

公共接口和行为见[产物底座 v2 契约](../../artifact-foundation-v2.md)。以下均为已实现能力。

| 公共能力 | 实际实现及边界 |
| --- | --- |
| 响应完整性 | 保留原始工具参数增量、明确结束原因、usage 可用性；严格 JSON/对象一致性检查在副作用前授权，拒绝截断、length、异常、中断及缺结束；保留已知消耗 |
| 文件与版本 | 私有临时文件、fsync、原子替换；baseHash/operationId 绑定的替换、追加、精确片段修改；保存版本与显式恢复，不静默回退 |
| 语法与状态 | QuickJS compileOnly 独立 Worker，不执行候选顶层；get_state 返回当前目标/哈希/语法/最近错误/公开检查/历史版本/完成步骤/剩余资源 |
| 检查与提交 | check_submit 实际编译并运行不可变公开样例，成功才发布并签发 Ed25519 凭据；合同验收和 owner 整合仍单独记录 |
| 完成与预算 | artifact-v2/root-account-v2，实际执行状态与凭据完成分开；成功提交后无需额外文字调用；根账本统一模型、工具请求、派发和时间，恢复不重置 |
| 三方法接入 | single/fixed/bounty 使用同一四工具和服务；成员自主决策保留，移除隐藏的 Math.min(12,maxTasks) 派发限制；串行、有界、可换帮手 |

工具预算在完整响应授权时统一预留，早于 Pi 工具循环。曾用批量工具测试复现事件观察晚于实际执行的问题，修复后阻止超预算副作用。同一批请求中先提交后未执行的动作不退还请求额度。生命周期工具事件可能仅代表进入受保护包装器，不能当作文件副作用成功。

最终 `npm run check`：类型检查、evaluation 类型检查、**106/106 测试**、构建均通过；[日志](../../../runs/foundation-engineering/check-final.log)。覆盖完整/残缺/length/缺结束/取消 SSE、交错参数、usage 保留、非法草稿、多段编辑/旧哈希/重复请求、凭据伪造/过期/幂等、提交前后取消、无额外文字完成、第二帮手恢复及超过十二派发、统一预算和六/十二次门槛。`demo`、成员示例各离线完成两题、四次调用；证据路径见[冻结前验证](foundation-validation.md)。

完整脚本校准 [a8096dca-75be-415d-974d-bc992badad78](../../../runs/foundation-engineering/foundation-calibration-a8096dca-75be-415d-974d-bc992badad78) 为 **12/12**，六份合同均提交、公开接受并整合，28 次合成调用、0 HTTP。相同新底座 fixed 和 bounty 离线入口各 **3/3**。这些是工程夹具结果，不是模型能力。跨帮手恢复、取消和非法代码处理的覆盖主要来自离线测试，不能说本次真实校准已逐一发生。

## 十二次真实结果

single 每题根上限 32 调用、600 秒，仅改变代码输出上限。三个 8192 条件都有服务确认的终态且语法 valid，按预先门槛进入后六次；该门槛没有要求独立正确。

| 顺序 | 任务/来源 | 输出上限 | 新增调用 | 本轮耗时秒 | root 终态/语法 | 独立通过 | 主要结果 |
| --- | --- | ---: | ---: | ---: | --- | --- | --- |
| 1 | window | 2048 | 2 | 16.66 | 有/valid | 是 | 初始版本原样提交 |
| 2 | window | 8192 | 2 | 9.84 | 有/valid | 是 | 初始版本原样提交 |
| 3 | rational | 8192 | 3 | 12.45 | 有/valid | 是 | 修改并提交 |
| 4 | rational | 2048 | 3 | 27.19 | 有/valid | 是 | 修改并提交 |
| 5 | patch | 2048 | 32 | 176.14 | 无/valid | 否 | 六次残缺参数被拦截，后续工具错误，未修改/未提交 |
| 6 | patch | 8192 | 6 | 72.53 | 有/valid | 否 | 公开检查修复后通过，独立内容失败 |
| 7 | 旧23，重复1 | 8192 | 8 | 75.81 | 有/valid | 否 | helper 提交/接受，owner 整合，内容失败 |
| 8 | 旧27，重复1 | 8192 | 4 | 28.67 | 无/invalid | 否 | helper 提交/接受，owner 拒绝 |
| 9 | 旧28，重复1 | 8192 | 12 | 162.69 | 无/invalid | 否 | 公开检查未过，末次 length 失败 |
| 10 | 旧23，重复2 | 8192 | 12 | 105.15 | 无/invalid | 否 | 公开检查未过，调用耗尽 |
| 11 | 旧27，重复2 | 8192 | 4 | 33.62 | 无/invalid | 否 | helper 提交/接受，owner 拒绝 |
| 12 | 旧28，重复2 | 8192 | 12 | 141.59 | 无/invalid | 否 | 公开检查未过，残缺参数被拦截，调用耗尽 |

表中 syntax 是最终 **owner** 文件。快照未整合时，owner 保留原有非法源码；六次 helper 结束时的草稿语法实际均 valid。三个已正式提交的 helper 产物另行评分，均未通过。window 的初始源码已能通过独立验收，两次不能算作新代码生成成功。

后六次重建的是原23/27/28的公开合同、精确发布源码和认领点，不恢复私有会话，不重新调用模型发单/竞标；已有认领来自历史，不计作本轮自主求助。helper 上限12调用/180秒/8192，owner 整合1调用/30秒/1024；租约185秒。根仍为32/600，派发48、工具单位256。这是已声明的校准边界，不是未来底座的固定限制。

| 快照来源 | 认领前调用 | 已用时间秒 | 已用派发 | 已知工具单位 |
| --- | ---: | ---: | ---: | ---: |
| 23 | 8 | 60.713 | 6 | 8 |
| 27 | 8 | 51.290 | 6 | 8 |
| 28 | 9 | 89.761 | 6 | 10 |

六次重复账本共带入50次旧调用和403.528秒旧时间，只用于限制恢复后的根资源，不代表本轮又发出50个 HTTP。实际新增 **100 次逻辑调用 = 100 次 HTTP 请求**；single48、快照52，包含全部失败、检查前工作和三次 owner 决策。每个恢复根总调用为16/12/21/20/12/21，均未超过32；没有阶段时间超时、认证失败或连续服务故障，未运行项为空。不能把较快失败当成速度收益。

100份实际响应均取得服务 usage。本轮服务报告 input **913620**、output **83740**、total **997360 tokens**；精确费用 unavailable，未据此推算价格。实际新运行耗时合计862.350秒，快照时间另外扣除了带入消耗。工具请求单位包括失败或未执行的请求，不能与实际文件写入次数等同。

## 完整性、失败与根因判断

旧轨迹的只读审计见 [audit.json](../../../runs/foundation-audit-2026-11-04/audit.json)。十份旧 Patch 最终产物中八份语法 EOF；S600 的21号运行19次写入仅8个不同哈希；三次 helper 没有正式提交，后续再次求助被固定 dispatch_capacity 拒绝。原30次的367个封存文件再次核验未变。私有候选只是诊断证据，不追认为提交。

合成 [SDK 容错复现](../../../runs/foundation-audit-2026-11-04/synthetic-repair.json) 证明“不闭合 JSON 被恢复为可通过参数类型校验的对象，继而写入非法代码”这一接受路径存在。旧原始结束信息不足，仍不能断言它就是全部历史故障的根因。

本轮新真实证据进一步区分了问题：

- **七次原始 JSON 不完整**：顺序5有六次，顺序12有一次。全部报告 `tool_calls`，并带 DONE；前六次 reported output=2048，后一次=8192。它们均在编辑服务前被拒绝，没有对应文件副作用。顺序5始终保持初始文件，未用容错对象把半截代码落盘。
- **一次明确 length**：顺序9末次 output=8192，保留用量并失败，无隐含重试。增加上限能支持本轮 2258/2882/3205-token 等完整响应，但不能保证永不截断或语义正确，也不能单凭本轮证明旧截断的全部上游原因。
- **草稿与生成错误分开**：六份恢复源码本来就语法非法，导入返回具体诊断；summary 的 draftEdits 含这六个 unchanged 导入事件，changedDraftEdits 为0。不能把它们说成模型新写出了六份非法代码。合法 JSON 中非法代码的拒绝提交路径由离线测试覆盖。
- **公开检查不等于正确**：新 single Patch 以及三个正式 helper 交付均公开通过而独立失败；最终根交付不能仅依 publicPassed 判断正确。
- **整合判断有问题**：27号两次 helper 均语法 valid 且公开接受，owner 却都以第187行括号错误拒绝。这个位置对应仍留在 owner 状态里的旧版本；提示同时提供 helper 源码与 owner 当前/恢复状态。模型可能混淆待整合版本与旧草稿，这是有证据的假设，尚非模型内部因果证明。owner 仍有权拒绝，没有自动覆盖其选择。两份被拒 helper 的内容独立评分也确实失败，不能称为拒掉了正确答案。
- **恢复行为有限**：真实 helper 使用多轮替换/局部修复与公开反馈，三次获得 work 凭据；没有真实换第二帮手。本轮是一次 helper 的条件快照校准；跨帮手恢复只在离线证明。顺序5另有25次完整 JSON 的工具错误，事件只保留 isError，无法从当前记录还原逐次具体参数校验理由，需补充脱敏错误码/消息观察。

## 可复现命令与下一步边界

`runs/` 证据被 git 忽略，保留在本机，不随代码本地提交或发布。交接时应连同整个证据目录和哈希一起迁移。不要再执行该真实计划：已有 execution-started，入口会拒绝重复。若要修复后继续真实校准，必须另立新计划。

```sh
# 仓库根目录，使用 Node 22/24；本机不改变系统 Node
export PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH
npm run check
npm run demo
npm run example:member

# 新建离线校准，复制命令输出的全新目录；不要复用真实目录
npm run evaluation:foundation -- --action plan --config configs/bounty/code-mock.json --fixture --out runs/NEW_OFFLINE_ROOT
npm run evaluation:foundation -- --action run --config configs/bounty/code-mock.json --fixture --plan NEW_OFFLINE_PLAN_DIRECTORY
npm run evaluation:foundation-score -- --plan NEW_OFFLINE_PLAN_DIRECTORY

# 已有真实 grading.json 不重写；仅核验封存并重建派生汇总，不调模型
python3 evaluation/analysis/summarize-foundation.py --plan runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb
```

公共底座已有同等工具能力，可用于准备下一轮新计划；**尚未具备声称合作收益的证据**。优先补足版本明确的 owner 整合输入和结构化工具失败诊断，再离线验证；Patch 的语义失败需要与交付协议问题分开定位。随后才能在同一新底座、统一模型/能力与预定预算下重新比较 single/fixed/bounty。本轮不追加真实调用，不开展反证、演化、并行或外部 benchmark。
