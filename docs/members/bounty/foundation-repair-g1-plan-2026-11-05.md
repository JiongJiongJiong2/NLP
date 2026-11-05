# G1 六单元诊断校准：待明确授权

本计划只准备、不在本轮调用真实模型。依据[交接任务书](foundation-repair-next-handoff-2026-11-05.md)和[最终G0验收](foundation-repair-validation-2026-11-05.md)，执行授权必须来自用户随后对这份具体冻结计划的确认。旧十二次额度不延续。先冻结源码与文档，再生成机器plan；未授权时只允许plan/dry-run。

机器目录固定为 `runs/foundation-repair-plans/foundation-repair-g1-2026-11-05`，内有plan.json/sha256、candidate-8/11.json、snapshot-23.json及各哈希。plan.source固定最终干净commit、TypeScript/测试/锁文件哈希；dataHashes固定原任务、原公开题包与离线回归文件；config/profile/inputs在每次执行前校验。原source/models/条件改变必须另立计划，不能更新同一plan冒充原授权。

## 固定条件

模型 `t2_hkgai-v3_fp8_1m_e7`，地址 `https://api1.hkgai.net/v1`，temperature=0、contextWindow32768，模型种子不支持、服务端修订unavailable。配置为 [foundation-repair.json](../../../configs/bounty/foundation-repair.json)，不含密钥；准备/校验不读取.env。Pi0.57.1、QuickJS0.31.0与锁文件固定，全部经过公共PiRuntime，单逻辑调用单HTTP，无隐含重试、切模型、整题补跑或择优。

profile `artifact-foundation-repair-v3`，代码提示 `artifact-code-v3`，tool-recovery-v1（2次提示/3次停止/最近8条），artifact-checks-v1（1–8/次、根64 custom cases、1MiB、2000ms及根/阶段剩余限制），artifact-integration-v1。三方法公共五工具一致；本诊断仅含single与已认领合同恢复，不是三方法效果比较。整合schema和实际版本绑定的规则在两种A条件中相同。

| 固定顺序 | 材料/条件 | 新增调用上限 | 时间上限 | 单次输出上限 |
| --- | --- | ---: | --- | ---: |
| A1 | 旧第8次的公开helper候选，mixed布局 | 1 | 决策30秒 | 1024 |
| A2 | 与A1同候选，bound布局 | 1 | 决策30秒 | 1024 |
| A3 | 旧第11次的公开helper候选，bound布局 | 1 | 决策30秒 | 1024 |
| A4 | 与A3同候选，mixed布局 | 1 | 决策30秒 | 1024 |
| B1 | 原始dev-patch-01起点，新底座single | 32 | 根600秒 | 8192 |
| B2 | 预定原23号认领公共快照，helper及可选owner整合 | 12+1 | helper180秒、owner30秒；仍受根600秒剩余限制 | 代码8192，决策1024 |

**全计划最多6个单元、49次新增模型调用/HTTP尝试**。入口同时限制单元数、每阶段/根预算和全局调用预留；预留保守计数与实际logical/HTTP分别保存，不能通过恢复重置49上限。各模型阶段上限合计930秒；这是阶段预算之和，公开候选服务重验和人工等待另记，不宣称整体墙钟只需930秒。该上限不是费用报价，实际usage及可用性必须另报。

A两种布局有相同原规格、owner源码/hash/语法、候选源码/ref/hash、实际检查事实及新版输出schema。mixed保留旧混合顺序与末尾旧pending，bound按角色/版本分组；两者均用当前安全运行层，不恢复不安全写入路径。复核不是逐字重放旧请求，service重验产生新的真实work凭据/标识，不能伪造旧签名或计成新解题成功。两份候选均已有语义错误；合法语义拒绝允许，主要观察版本指代及旧语法理由是否复现，不做显著性结论。

固定hash：8号候选 `0eead131fa384db99b73477f38c1f41999ed3070c58264bd416901ba611db430`；11号候选 `3beae02fe1fb277245a06b0f75ab8348af87f8cfcc121e65c29e76f65da48fc1`；二者owner旧稿 `506ce022a27c4f1fee7d99e5e16f3d53fd6ae904a90ee3eaadfad0cfec695fd9`。候选来自原12次封存事件/发布文件，经原签名、哈希、actor、task等核验；运行前再用同执行器编译和原公开样例签发本次诊断用真实事实。

B2固定带入旧23号已用8次模型调用、60.713秒、6次派发和8工具单位；根剩余最多24调用/539.287秒，实际新阶段上限仍为13调用，合计根最多21调用。旧时没有custom工具，新增case消耗从0开始；其他新恢复必须带完整CustomCaseUsage。新根调用最大计数加这8次旧消耗为57，不意味着又发出8个新请求。合同租约185秒，派发48、工具单位256。B2不重新发单/bid，不证明自主求助；B1/B2起点不同，不比较single与bounty的正确率。

四条已公开规格回归只用于G0离线诊断，**不注入A/B的任务、样例或提示**。它们不是G1隐藏测试，不据其结果选版本。任务间工作区/authority/记忆重置；A材料只含公开交付与明确owner旧稿，不恢复旧私有会话。

## 停止、人工复核和评分

源码/config/输入或已封存记录哈希不符、错误凭据/越权副作用/预算边界失败立即停止；401/403或明确认证失败立即停止；连续3个单元的明确429/5xx/网络失败停止。服务归因只用HTTP/运行时错误，不能从模型理由中的词推断认证错误。普通内容失败保留并计入分母，不追加尝试。用户取消保存已开始/已冻结/未运行项。A新布局若有执行/协议/版本矛盾，停止进入B；每次决策只有一次调用，不补问。

A四项正常完成后，真实入口**固定暂停在awaiting_human_a_review**，不自动进入B。人工只核对A2/A3的理由是否把旧owner语法归到新候选，不看独立内容评分；哈希能绑定对象，不能证明模型理解自然语言。人工复核必须绑定plan SHA及两份output SHA，且reviewer=human。若误归因则停止B并保留结果；否则明确复核后才resume。夹具自动/合成复核只能作用于mock计划，不能替代真实人工门槛。

review输入JSON字段：planSha256、reviewer:"human"、reviewedNewUnits:["A2","A3"]、decisionOutputHashes（依A2/A3顺序）、oldSyntaxMisattributed布尔值、非空reason。将其另存human-a-review-input.json，入口保存独占review-a.json。输出哈希是运行后证据，不能预填。resume必须再次提供同一计划的live opt-in，独占resume-started防止重复；等待人工的时间不产生模型调用。

所有独立内容评分只在整个计划完成或已明确停止、产物封存之后执行；A为审查观察，不给解题分，B使用冻结的artifact-content-v1哈希标识和原独立评分器。无有效root凭据仍失败；work内容与root整合分开。缺usage标unavailable，不能把记录中的零当免费；费用不可得则unavailable。未运行项、低分、无检查/无求助、取消均保留。

G1结束分别回答：重复空参数是否恢复/有界停止、是否实际使用检查、候选版本是否正确、提交是否语法有效、公开是否通过、独立内容是否通过。仅在没有未解决基础设施故障后，才另拟G2同底座single/fixed/bounty比较；本计划不授权G2、反证、演化、并行或外部benchmark。

## 已实现命令

```sh
# 本轮仅这两类操作；Node22/24，先提交源码与文档，工作区须干净
npm run evaluation:foundation-repair -- --action plan --config configs/bounty/foundation-repair.json --out runs/foundation-repair-plans --id foundation-repair-g1-2026-11-05
npm run evaluation:foundation-repair -- --action dry-run --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05

# 以下不在本轮执行：用户随后明确授权具体plan后才可启用
npm run evaluation:foundation-repair -- --action run --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05 --live-opt-in AUTHORIZED_PLAN_SHA256
# A组后还须按上面的复核协议给出文件，不能自动继续
npm run evaluation:foundation-repair -- --action resume --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05 --live-opt-in AUTHORIZED_PLAN_SHA256 --a-review runs/foundation-repair-plans/foundation-repair-g1-2026-11-05/human-a-review-input.json
# 整个计划完成/停止后才评分
npm run evaluation:foundation-repair -- --action score --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05
python3 evaluation/analysis/summarize-foundation.py --repair-plan runs/foundation-repair-plans/foundation-repair-g1-2026-11-05
```

live-opt-in要求完整匹配授权plan.json.sha256；少这个参数在读取真实密钥/请求前拒绝。它不替代用户授权，执行Agent不得自行把“离线通过”转化为同意。prepared计划没有execution-started或新成绩，dry-run不会创建这些执行记录；新计划source以生成后的机器文件为准，不复用旧十二次入口。
