# 冻结文本证据模块：实际用法

本模块位于 `src/strategies/bounty/text-evidence/`，通过 `RunOptions.strategy` 接入现有 runner。没有修改公共 runtime、core、旧代码策略、旧评分器或依赖锁。`evaluation:text-evidence` 是已实现入口。旧代码核验收益试点结束，旧证据目录保持原样。

使用 Node 22 或 24；本轮实测 Node 24.22.1，工具链为 `/Users/somers/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin`。冻结计划要求实际 Node 版本完全一致。全部命令在 NLP 仓库根目录运行。`npm run` 的 tsx 在本机需要本地 IPC 权限；受限环境可用等价的 `node --import tsx evaluation/text-evidence.ts ...`。

```sh
export PATH="/Users/somers/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
export NODE_OPTIONS="--import ./evaluation/analysis/offline-network-guard.mjs"

npm run evaluation:text-evidence -- --action plan --fixture --stage engineering --id engineering-final-20261108 --config configs/bounty/text-evidence-mock.json --out runs/text-evidence-plans
npm run evaluation:text-evidence -- --action dry-run --plan runs/text-evidence-plans/engineering-final-20261108/plan.json
npm run evaluation:text-evidence -- --action run --fixture --plan runs/text-evidence-plans/engineering-final-20261108/plan.json
npm run evaluation:text-evidence -- --action score --plan runs/text-evidence-plans/engineering-final-20261108/plan.json
npm run evaluation:text-evidence -- --action replay --directory runs/text-evidence-plans/engineering-final-20261108/attempts/002-fixture-complement-F
npm run evaluation:text-evidence -- --action summarize --plan runs/text-evidence-plans/engineering-final-20261108/plan.json
```

上述工程矩阵有 8 个合成场景 × S/F/A，共 24 个根尝试。命令里的 ID 是本次交付使用的固定 ID；复现时必须换新的 ID，不能重跑已经 started 的计划。脚本通过真实 Pi 工具循环运行，并不衡量模型能力。`invalid-root` 的三种方法都应失败，其他场景应保留负报告、拒绝、协议失败并由 owner 在余额内继续。

| 动作 | 联网 / 读凭据 | 重复运行 | 输出 |
|---|---|---|---|
| plan | 不联网；不加载 `.env`，只哈希 evaluator 字节 | 新 ID；相同文件排他写入失败 | plan.json 与 sha256 |
| dry-run | 不联网、不读凭据、不解析期望 | 可以；必须仍匹配源码/配置/数据/Node | 标准输出审计结果 |
| run --fixture | 仅 mock；不读凭据 | 禁止；execution-started 排他且持久写入 | attempts、逐调用预留、execution-ended |
| run（live） | 只有此动作加载 `.env`；实际走 HKGAI | 禁止；未知/失败用量不退款 | 同上 |
| score | 不联网、不调用模型；此时才动态导入 scorer、解析 gold | 单次写 grading.json，第二次拒绝覆盖 | 独立标签/证据评分 |
| replay | 不联网、不读凭据；验证整个 attempt 封存 | 可以；不改原记录 | 原答案、阶段、访问/交付审计 |
| summarize | 不联网、不读凭据；需要批次结束和 grading | 可以；每次新 derived/UUID 目录 | JSON 与 Markdown 汇总 |

R1 计划准备命令已经实测为零请求。R1 只包含 S/F，不包含 A、记忆或 R2：

```sh
npm run evaluation:text-evidence -- --action plan --stage r1 --id r1-frozen-20261108 --config configs/bounty/text-evidence.json --out runs/text-evidence-plans
npm run evaluation:text-evidence -- --action dry-run --plan runs/text-evidence-plans/r1-frozen-20261108/plan.json
```

R1 live 尚未授权、尚未执行。交接文档明确要求先交具体计划，再按该计划的实际授权执行；不能使用旧计划未用额度。审查对象是 `runs/text-evidence-plans/r1-frozen-20261108/plan.json` 及 sidecar，不只是一个命令。未来获准后，使用该 sidecar 的完整 SHA256 作为 `--live-opt-in`，并移除阻止外部请求的离线守卫：

```sh
# 仅说明后续获准执行方式；本次没有运行此命令。
# unset NODE_OPTIONS 仅在其值确实是上述离线守卫时使用。
npm run evaluation:text-evidence -- --action run --plan runs/text-evidence-plans/r1-frozen-20261108/plan.json --live-opt-in <plan.json.sha256中的64位值>
```

`--live-opt-in` 是入口约束，不能代替用户授权。运行时的模型、端点、配置必须与计划一致，否则停止。凭据不进入源码、计划或日志。没有自动恢复；已有 started 的计划不能再次执行，包括零分、超时、进程崩溃和认证失败。

## 工具与可见性

严格 schema 的实际定义在 [contracts.ts](../../../src/strategies/bounty/text-evidence/contracts.ts)。所有对象拒绝额外字段；长度/数组上限以该文件为准。搜索是 NFKC、小写化后的 Unicode 字母/数字词项交集计数，固定 docId/passageId 字典序破同分；中文连续字串作为词项，不声称语言学分词。每页 5 条、摘要 600 Unicode 码点；无缓存。read 每次最多 3 个完整段落，导入每段最多 4000 码点。

| 工具 | 实际参数 | 角色 |
|---|---|---|
| search_corpus | query，offset? | owner / helper |
| read_passage | references: [{docId, passageId}] | owner / helper |
| save_progress | coveredTargetIds, seenEvidenceIds, pending, draft | 各自私有 |
| end_research | action, reason, targetId?, question?, desired? | owner research |
| return_evidence | requestId, targetHash, status, evidence: [{reference, relation, explanation}], queryIds, summary | 已分配 helper |
| respond_to_evidence | deliveryId, targetHash, action, reason | owner research / final |
| validate_answer | 完整 TextEvidenceAnswer | owner final |

`return_evidence` 不接受 quote/sourceId/actor/root。服务从同 actor、同工作单元的真实 read 记录补齐引文和出处；queryIds 必须属于本次工作。只有搜索摘要不够授权最终引用。负交付必须有实际搜索记录。真实引文、签名、支持关系和完整题正确分开记录；没有奖励和多数表决。

每根有一份私有 session。owner 下一轮获得自己的进展、最近 12 条实际访问记录及正式交付；helper 得到具体缺口、公开题目/规则、已尝试查询和已见引用 ID，得不到 owner 私人草稿。工具不含 read_shared、宿主文件读写、URL 抓取或执行命令。研究者可审计所有私有状态，不构成对宿主操作者的安全隔离。

S 由 A 分阶段研究与复核，最多三轮；F 在第一轮后固定分派 B 核对首个尚未覆盖的公开目标，无缺口时核对首目标。A 仅工程验证：最多两次请求，按 B/C 固定顺序，各一次有界接受/拒绝决策，不轮询到有人接受。全部串行，工具里不递归 execute。C 在 R1 保持空闲。

每根 20 次逻辑调用、600 秒、96 个获预检接纳的工具请求单位、10 次派发。无效参数在获分配额度内仍扣账；工具中不重复扣账。超过当前阶段可接纳数量的提议在预检前拒绝，另计 proposed/admitted/unadmitted，不执行，也不消耗最终保留的 12 个单位。非根最多 4 调用/120 秒；门控保留最后 6 调用/180 秒/2 派发/12 工具。final 使用全部剩余额度，只有真实 root ID 的 runtime 输出能成为最终答案。

JSON 必须整体解析，不能截取局部对象。服务只验结构、覆盖、来源/版本和可见性；Markdown 确定性渲染正式 JSON，不补写事实。独立 scorer 在批次结束后按冻结标签和可接受证据包验收；不声称普遍验证任意自由文本解释。新有效引用但未覆盖预标注时列候选，不现场扩 gold。

最小 MemoryStore 已接到 wrapper 的检索/有界注入，并有来源记录；独立 history 工程场景演示了查询改变。R1 每根使用空经验库，CLI 不提供偷偷开启记忆的参数。该工程演示不证明真实模型学会策略或未见题收益。HITL、开放互联网搜索、HoVer、向量检索、专长训练与并发均未接入。

独立的可留存记忆接线演示（不是 R1，目录必须不存在）：

```sh
node --import tsx evaluation/text-evidence-memory-demo.ts runs/text-evidence-development/memory-demo
```

该命令只使用 mock、不读取凭据，保存 history.json、memory-summary.json 和一个完整封存 attempt；来源为 history-query-01，注入后脚本把查询从 `Aster sensor specification` 改成 `Aster sensor official specification`。它不表示真实模型从一次经历学会策略。
