# 公共底座修复：真实校准前计划

本计划在真实调用前提交，沿用个人分支 ZiruiHuang，保留用户任务书与原报告。全部校准使用一次冻结的新底座 commit，不中途改代码、提示或比较条件，不用旧机制成绩代表新底座。先离线通过，再生成只含非敏感条件、源码/配置/任务/快照哈希的 plan.json；独占 execution-started 防重复。没有 Codex subagent、额外对话或委派。

旧证据只读审计在 runs/foundation-audit-2026-11-04/audit.json；复核出八份最终 JSON Patch 语法失败，以及单 Agent 19次写入/8个不同哈希。三份 snapshot-23/27/28.json 只取封存的公开合同和发单源码，附源码/原 completion 哈希、认领前已用模型/工具/派发与耗时。私有 helper 文件仅以最后封存写入哈希绑定的诊断证据出现，不作为正式提交或新起始源码。

确定事实是产物不完整、重复写入及固定派发容量拒绝。离线合成复现说明固定 SDK 可容错恢复不闭合 JSON，不能证明历史请求都经历了相同路径。旧日志缺少原始结束细节，2048上限、模型自身、上游工具输出和客户端均仍是可能因素；owner 对语义 bug 的理由不当作根因。

## 已实现的新边界

[公共契约](../../artifact-foundation-v2.md) 定义严格传输检查、原子增量编辑、版本/语法/状态、签发提交、根预算和无额外文本的产物完成。single/fixed/bounty 使用同一服务；正式悬赏仍自主决定，helper 成功公开提交不自动证明隐藏正确，owner 仍可拒绝整合。

校准模型沿用本地配置 HKGAI，temperature=0，Pi 0.57.1、QuickJS 0.31.0、锁文件固定。新的 compatible-sse-v2 每个逻辑调用最多一次 HTTP 尝试；无整题自动重试，不切模型。原始 JSON 完整性、结束原因、usage 可用性、语法、公开检查、凭据、整合、独立成绩分别记录。缺失 token/费用不填零，原文参数长度/哈希不冒充原文可用性之外的信息。

## 最多十二次，分两部分

第一部分固定六次：三个原开发任务，2048/8192 各一次。顺序为 window-2048、window-8192、rational-8192、rational-2048、patch-2048、patch-8192。根32次调用、600秒；single 无额外工作轮切片。工具集相同，只有代码输出上限改变。8192 是待检验配置，服务不支持时保留错误，不自动退回别的模型/容量。

门槛仅使用服务事实：三个8192尝试均有签名可核验的终态 root 产物且语法 valid，才进入第二部分。公开通过是签发前置条件；门槛不要求独立评分正确，不读取隐藏反馈。未通过就停止，记录第二部分六个未运行项，不因低分修后追加。

第二部分最多六次：23、27、28 三个旧公共认领快照各两次，顺序为23/27/28第一次，再23/27/28第二次。恢复历史合同/认领点，不再让 owner 发单或增加新 bid 调用；是交付协议校准，不是自主求助成绩。helper 最多12次调用、180秒、8192输出，owner 整合决策最多1次调用、30秒、1024输出；均计入原根32/600剩余额度。helper 租约185秒，覆盖180秒工作及服务余量。

恢复的根账本初始化为快照认领前已发生的调用、工具单位、派发和时间，之后只扣不重置。新实例不恢复私有对话，只接公开合同、精确源码、原规格/样例和显式恢复状态。原 maxTasks=12 的隐藏硬限已解除，新统一上限48派发、256工具单位；owner最多六轮、最多三次求助，但本交付校准不自动追加帮手尝试。

理论新增模型调用上界为六次single×32，加六次helper×(12+1)，合计270；每个恢复根仍不得超过包含旧消耗的32次。这个上界不是 token、HTTP 实际重试或费用估计。每个尝试工作区、签发器与新预算实例独立，恢复种子明确列在 manifest，不跨题带入答案。模型种子 unsupported。

认证401/403或明确无效key立即停；连续三次明确HTTP429/5xx或网络错误停；用户取消、编排异常或源码变化停。阶段调用、时间、无有效提交和低正确率本身保留，不触发额外试跑。实际/冻结/未运行分开，失败不删除。所有真实尝试计入12上限；需要修后再校准须另立新计划。

## 离线先决条件与命令

check、demo、成员示例必须成功。测试包含参数截断、length、缺结束、取消和已知usage、交错工具增量、非法代码草稿、多步编辑/旧哈希/重复追加、伪造/过期/重复凭据、提交后取消、无凭据假完成、跨帮手恢复超过12次派发、统一预算及12/6门槛分支。mock 均明确标记，不调用真实模型。语法检查不执行候选顶层代码。

```sh
npm run check
npm run demo
npm run example:member
npm run evaluation:foundation -- --action plan --config configs/bounty/code-mock.json --fixture --out runs/foundation-engineering
npm run evaluation:foundation -- --action run --config configs/bounty/code-mock.json --fixture --plan ACTUAL_PLAN_DIRECTORY
npm run evaluation:foundation-score -- --plan ACTUAL_PLAN_DIRECTORY

# 提交并清理源码后准备真实计划
npm run evaluation:foundation -- --action plan --out runs/foundation-live
npm run evaluation:foundation -- --action run --plan ACTUAL_PLAN_DIRECTORY
npm run evaluation:foundation-score -- --plan ACTUAL_PLAN_DIRECTORY
```

独立评分只在全部实际尝试冻结、门槛决策完成之后执行；模型不接收评分。新 artifact-content-v1 首先要求真实提交凭据，再验内容，模型文本是否完成另报。未提交的草稿即使语法或公开通过也不能成为终态；work 凭据和 root 整合分开评分。这不是完整机制矩阵，更不能将旧底座single与新底座bounty对比为合作收益。
