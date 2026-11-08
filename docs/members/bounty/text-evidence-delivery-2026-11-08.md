# 文本证据模块：第一阶段交付

已完成交接要求的本地实现、离线验收和 R1 计划准备。R1 真实模型实验未运行，真实结果仍为 pending。当前分支保持 ZiruiHuang；冻结计划内的 source.commit 是本次实现版本。原始交接文件与用户粘贴附件 SHA256 一致，原文保留并纳入提交。没有切换分支、pull、reset、clean、推送或合并。

新增成员层 corpus/session/tools/runtime/strategies/memory、公开 adapter、独立 scorer 和 plan/dry-run/run/score/replay/summarize CLI。公共 Pi 和资源账户复用，includeBuiltInTools=false；代码 ArtifactService、QuickJS 和旧 scorer 没有接入新文本模块。旧代码试点与所有旧封存记录没有改写。完整参数、命令及边界见[实际用法](text-evidence-usage-2026-11-08.md)。

本机 Node 24.22.1。`npm run check` 最后一轮通过 149/149 项测试，包含旧 evidence-help/代码回归、新模块端到端 CLI、错误解释/负报告、越权引用、签名/版本、取消/25ms 超时、超额工具批次、非法根结果、防重复和 evaluator canary。`npm run demo` 与 `npm run example:member` 均退出 0。默认 demo 为 mock 2/2、4 逻辑调用；成员示例 2 任务、4 逻辑调用。二者都不代表独立任务正确率。

所有工程检查在 fetch 离线守卫下运行。全库检查涉及旧/新本地 HTTP 夹具，仅 loopback；新 CLI 工程矩阵 provider=mock，每份 attempt 的真实 HTTP 遥测均为 0。守卫主要覆盖 fetch，不声称拦截任意网络库。R1 资料准备另行下载官方公开 RFC，属于文本下载，不是模型调用。没有读取本地 live 凭据发请求。

最初普通沙箱的 tsx 测试因 IPC listen EPERM 未启动；随后在允许本地 IPC/loopback、仍禁止外部 fetch 的条件下完成检查。失败日志保留。旧基线 137 项测试全部通过；新增实现后共 149 项。

交付矩阵使用 8 个脚本场景 × S/F/A 共 24 根。每组 8 个根中，7 个正式 JSON/来源/独立包评分通过；预设 invalid-root 场景失败一次。报告完整保留三份失败、帮手无正式交付、A 的明确拒绝和工具参数故障；不把脚本分数作为模型比较，不据此判定 S/F/A 收益。三条可读轨迹见[轨迹说明](text-evidence-fixture-traces-2026-11-08.md)。最终实际调用数、耗时、交付数以交付包内 engineering-final-20261108 的独立 grading 和 summary 为准。

源码和公共锁文件固定后，准备 `runs/text-evidence-plans/r1-frozen-20261108/plan.json` 并执行 dry-run：12 道新题 × S/F × 1 次，24 根，最多 480 逻辑调用与 480 HTTP 尝试；每根 20 调用/600 秒/96 接纳工具单位/10 派发。单根上限之和为 14400 秒，另有本地准备/封存开销，不能承诺实际完成时间。部署沿用配置里的 HKGAI `t2_hkgai-v3_fp8_1m_e7`、temperature=0、16384 初始输出预算；seed 不支持，部署修订未知，不编造服务最大上下文/输出能力。当前 compatible-sse-v2 每个接纳的逻辑请求最多一次 fetch，无 HTTP 重试。逐请求全局额度在发起前 fsync 持久预留，未知响应不退款。

开发/留出各 12 题已登记封存身份，6/6 个 family，主要 RFC 来源跨 split 不重叠。数据是同一 Agent 独立准备步骤中的 developer-verified，不是人审或外部 benchmark。每 family 两题共享材料，存在 family 相关性；留出准备者与实现者相同，也不能声称独立双盲。这些限制写入数据说明和计划。

继续门槛已固定：12 对完整；F 至少 10 次合法交付；至少两个不同 family 出现仅 F 对且轨迹支持新证据参与修正，仅 F 对数严格多于仅 S 对；F 总时间和 usage 完整时总 token 均不超过 S 的 1.5 倍；没有未解决完整性/公平性故障。usage 不足不能通过成本门槛。R1 不满足门槛则停止扩展；不会自动执行 A、R2、记忆收益或并发实验。summary 的继续建议仍需要阅读证据参与轨迹，不能只按标签成绩自动推进。

最小私有记忆已经支持 history 来源写入、按 actor 检索、最多三条有界注入与记录；工程示例观察到脚本查询改变。R1 始终空经验库。这只验接线和可观察行为，不证明真实模型演化。开放网页检索、HoVer、HITL、成员以外课程功能、严格 token 公平、因果消融、专长训练均不在本次已交付能力内。

证据目录：`runs/text-evidence-development/`（完整检查与网络日志）、`runs/text-evidence-plans/engineering-final-20261108/`（24 个封存 attempt、评分和派生审计）、`runs/text-evidence-plans/r1-frozen-20261108/`（只含 plan 与零请求 dry-run）。这些目录被 Git 忽略，因此另交整个证据包与迁移映射，不能仅靠源码提交代表证据完整。早期 engineering-dev-01 是保留的开发运行，源码身份早于最终版本，不作为最终 CLI 复现计划；其原始记录未覆盖。

下一步只剩针对这份具体 R1 冻结计划的调用授权，以及获准后的真实执行/独立评分。交接文档明确不默认授权新增付费调用，本次在此停下；没有使用旧计划剩余额度。P4 的可审查计划已准备，P5/P6 仍未执行，不声称研究问题已经得到答案。
