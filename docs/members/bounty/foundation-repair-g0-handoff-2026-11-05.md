# R1/R2/R3 修复完成后的交接

仓库 `/Users/somers/Documents/ChatGPT/NLP-course project/NLP`，分支 ZiruiHuang。原用户任务书保存在 [foundation-repair-next-handoff-2026-11-05.md](foundation-repair-next-handoff-2026-11-05.md)，未改原文。本轮严格离线，不使用subagent/新对话，不push或合并。公共提交 `e6c01fc`，成员/评测提交 `5a7c895`；文档提交通过git log定位，不自引用自身hash。最终新plan在文档提交后的干净commit生成，source/哈希见机器文件。

先读[最终验收](foundation-repair-validation-2026-11-05.md)、[当前公共能力](../../artifact-foundation-v2.md)、[新G1具体计划](foundation-repair-g1-plan-2026-11-05.md)。旧0c0cb1c冻结的12次真实结果保留，它不是本轮新成绩。**本轮真实provider调用0，G1尚未授权/执行。**

已实现：

- R1：PiRuntime在完整性后做实际SDK schema预检且禁止强转；结构化pi.tool_diagnostic进入后续实际请求与服务恢复状态。相同故障到2提示一次，到3结束tool_recovery_exhausted；get_state/换ID不能刷计数，有效改版解除，不隐式重启。代码位于src/runtime/tool-diagnostics.ts、pi-runtime.ts、integrity-stream.ts、artifact-runtime.ts。
- R2：ArtifactService.verifiedDelivery验证实际receipt/目标/当前源码/公开检查；成员artifact-integration.ts提供角色分离输入及严格candidateHash协议。artifact-strategies.ts的fixed/bounty/snapshot共用，一次决策，合法拒绝不改owner，错hash/假旧过期凭据/取消不能补成功。旧v2-protocol.IntegrationSchema不变。
- R3：ArtifactService.runChecks提供不提交的public/custom检查，原check_submit成功终止语义保留。根64 custom cases、每次1–8、1MiB、2000ms及根/阶段限制；null/无期望分开，自拟期望不是裁判。检查版本变化标非当前，显式shareEvidence才共享，恢复必须带完整计数。继续使用原QuickJS隔离器，没有宿主桥。

最终npm run check为121/121、0skip，demo/member各2题4调用；三方法实际CLI夹具各3/3（single11、fixed26、bounty59合成调用，后者为三题总和）。最终run目录为runs/foundation-repair-offline-2026-11-05-{single,fixed,bounty}-release，含grading与repair-summary。bounty夹具刻意走失败后换帮手；不证明真实自主求助。新G1完整mock矩阵6单元/13合成调用/0HTTP，A语义拒绝不计解题分，B夹具2/2；在runs/foundation-repair-engineering/foundation-repair-offline-matrix-2026-11-05-release。

T1–T14定位表和零真实请求证据在验收报告；最终机器摘要/日志在runs/foundation-repair-validation-2026-11-05-release。fetch守卫只允许loopback，最终45次本机SSE、0外部尝试；三方法/mock矩阵HTTP均0。根请求单位和真实执行/文件变化分开，usage不可用不当零费用。测试含实际本地HTTP→wire→integrity→Pi校验/包装器，不能用直接service测试替换这个结论。

新公开规格材料为evaluation/fixtures/foundation-repair-public-regressions.json；复核入口evaluation/audit-foundation-repair.ts，输出runs/foundation-repair-public-audit-2026-11-05.json。它确认旧25次空参数及缺4字段，公开规格复现旧6/7/8/11语义错误，原seed的__proto__环境对照正确。未读取隐藏用例，不改旧题包/评分/产物。旧30次367份及旧12次268份封存文件与plan/grading/summary锚点均保持。runs被忽略，移交需完整迁移证据及路径映射，不能只有git代码。

新入口evaluation/foundation-repair-calibration.ts独立于旧十二次入口：最多6单元/49新增调用；A1旧8mixed、A2旧8bound、A3旧11bound、A4旧11mixed；B1原Patch single；B2原23认领恢复。B2带入8旧调用/60.713秒/6派发/8工具单位，helper12/180秒、owner1/30秒，不重置根32/600。A同schema和执行器事实，只比较输入组织，合法语义拒绝允许。四公开回归仅离线，不注入G1。

计划固定目录runs/foundation-repair-plans/foundation-repair-g1-2026-11-05。plan.json.source记录最终干净commit及代码/数据/配置哈希。只能在用户**随后明确授权这一具体计划**后，用匹配plan SHA的--live-opt-in执行；本交接不授权调用。A后真实流程固定停awaiting_human_a_review，人工检查A2/A3是否误归旧语法，绑定plan/output哈希；发现误归停止B，否则明确复核后resume。mock/synthetic review不能冒充人类授权。参考计划文档中的实际命令，不用旧12次或手工artifact入口追加付费次数。

```sh
# 全部离线；Node22/24。本机临时工具链若仍存在可加入PATH
npm run check
npm run demo
npm run example:member
npm run evaluation:foundation-repair-audit -- --out runs/NEW_PUBLIC_AUDIT.json
# 新目录执行，fixture只能配mock
npm run evaluation:artifact -- --method single --config configs/bounty/code-mock.json --fixture --out runs/NEW_SINGLE
npm run evaluation:artifact -- --method fixed --config configs/bounty/code-mock.json --fixture --out runs/NEW_FIXED
npm run evaluation:artifact -- --method bounty --config configs/bounty/code-mock.json --fixture --out runs/NEW_BOUNTY
# 新live计划只有校验，不读取真实密钥、不发模型请求
npm run evaluation:foundation-repair -- --action dry-run --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05
```

没有必须继续的离线阻塞。待真实观察：模型是否改正空参数、采用检查、引用正确候选、交付语法/公开/独立内容是否分别通过。原raw截断的完整上游因果仍未知；哈希绑定不能证明自然语言理由理解正确，自拟期望也会错。不能凭G0夹具宣称模型可靠或合作有效。G1若出现新基础设施故障先回离线，不改同一计划继续抽样；通过后再另立G2同底座/模型/工具/根预算比较，并保留零求助。反证、演化、并行、GAIA、AgentBench未做。
