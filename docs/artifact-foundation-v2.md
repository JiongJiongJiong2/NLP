# 通用产物执行底座 v2

本轮公共改动由用户共享底座任务书授权。Pi 固定 0.57.1、QuickJS 固定 0.31.0，没有改 node_modules 或依赖锁。文本任务默认通过正常模型文本完成；产物任务显式设置 outputKind=artifact。合同、bid、积分和 owner 整合选择仍属于成员策略。

## 响应与副作用

PiRuntime 仍是单一模型入口。UST 改用仓库维护的 compatible-sse-v2 传输适配，复用 Pi 的 convertMessages 与 Agent 工具循环；每个逻辑调用最多一个 HTTP 尝试，没有隐藏 SDK 重试。适配范围为当前兼容 Chat Completions 的文本/原生工具，不宣称支持其他 API 或多模态。

新层保留原始工具增量和明确 finish_reason，不依赖 SDK 的默认 stop 或容错修复对象。原始 JSON 必须严格解析成功、与参数对象一致、工具 ID 唯一，响应正常结束且未取消，才授权工具。length、缺少明确结束原因、异常/中断、残缺 JSON 都不能执行副作用。合法 JSON 中的非法代码可以保留为草稿，不能提交。重新 stringify 容错对象不参与完整性证明。

pi.tool_arguments 记录原文是否可用、字节数、SHA-256、JSON 完整性、对象匹配、结束原因、授权结果。pi.response_integrity 记录 wire 结束原因、DONE 标记、输出计量与可用性。pi.http_request.started / pi.http_response 记录实际尝试和状态，没有认证头。mock 对象明确标为 trusted-mock-object / synthetic，不作为真实完整性证据。中断前已收到的 usage 立即计量，缺失计量不当作零费用。

## 草稿、版本和提交

WorkspaceStore 替换采用私有临时文件、fsync、同目录原子 rename，失败保持原目标。原 read/write 签名兼容；旧 write_file 增加哈希、是否变化、草稿/语法诊断，但仍不是提交。新 ArtifactService 给所有方法提供相同四个身份绑定工具：

| 工具 | 语义 |
| --- | --- |
| get_state | 自己的源码、公开样例、当前哈希、语法、完整版本、最近错误/公开检查、完成步骤和真实剩余资源 |
| edit_file | baseHash + operationId；全量替换、唯一精确片段替换或追加；拒绝旧基础，重复相同请求幂等 |
| restore_version | 指定完整历史版本、当前基础和理由；记录选择，不静默回退 |
| check_submit | 对 expectedHash 编译、执行公开检查；通过后发布并签发凭据，一次完成机械交付步骤 |

草稿允许暂时语法不完整。版本按哈希保存于私有 versions 目录。语法检查使用独立 Worker 中 QuickJS compileOnly，不执行候选顶层程序，没有宿主文件/网络/进程桥；未知错误行/列写 null。代码、内存、时间、取消和输入只读边界保留。语法完整、公开通过、正式提交、owner 整合和独立正确分别记录。

每根任务独立生成 Ed25519 签发器，私钥只在内存，公钥进入 manifest。ArtifactReceipt v2 绑定 rootTask、workUnit、actor、scope(root/work)、目标、基础/产物哈希、公开检查摘要、时间和签名。模型不能提供 passed 或签名。live 还核验服务登记、当前版本和合同授权；过期、旧版本、跨角色或伪造凭据不能结束任务。重复同版提交返回原凭据，不重复支付；成员账本继续独立公开验证并结算。

成功 check_submit 立即结束该产物单元，无额外总结调用。TaskResult.completedBy=artifact_service 与 execution 分开记录。提交前取消和提交后取消不同；文件存在或模型声称完成不能产生成功。后续实例接收显式目标/版本/错误/公开进展，不默认共享私有对话，不跨根任务共享状态。

## 根完成和资源

RunOptions.resources 建立根 ResourceLedger，统一模型调用、工具请求单位、派发、deadline 与恢复点消耗。RuntimeContext.budget / StrategyContext.budget 提供实时快照。模型请求在 HTTP 前扣额度；工具请求在完整响应授权时、进入工具函数前统一预留，同批超额请求被拒绝并留在计量中。若先提交而使同批后续工具不执行，其请求单位仍不退款；真正执行的工具另有生命周期事件与阶段 usage。不能在可能滞后的 SDK 工具事件回调里才检查预算。协调服务也扣同一账本。冻结/评分不伪装成模型调用；绕过根模型计量的 runtime 被拒绝，已知消耗保留。

RunOptions.artifacts 绑定可信签发服务；StrategyContext.completeArtifact(rootId, receipt) 可确定性结束有真实 root 凭据的产物任务，记录 task.artifact_completed，额外模型调用为零。work 凭据不能冒充 root。文本成功仍必须对应实际 runtime 结果；没有有效凭据不能借该接口返回任意成功。

RunReport.contracts 标识 artifact-v2 / root-account-v2。资源模式下 toolCalls 是统一工具请求和协调服务单位，含快照带入的已知单位；legacy 模式仍采用原 runtime 生命周期值。事件外层 schemaVersion=1 保留，只增加事件/字段。新评分 artifact-content-v1 先核验 seal、签名、根/角色/基础/最终哈希及实际提交，再用独立命令检查内容；文字失败不抹去已有效提交内容，私有文件未提交则不通过。work 内容另报，不冒充 root 整合。新规则适用于所有新方法，旧成绩用原 commit 与封存目录复现，不追改。

成员 profile 为 artifact-foundation-v2：根校准32调用/600秒；最多48派发、256工具单位；代码单元12调用/180秒；决策1调用/30秒/1024输出；代码输出按条件2048或8192。阶段受根剩余限制。owner最多六轮、最多三次帮助；原隐藏 Math.min(12,maxTasks) 已移除，成员与 runner 使用同一配置上限。快照恢复扣除之前的时间、调用、派发和工具单位。single/fixed/bounty 均接相同服务，owner 仍可拒绝求助/整合，帮手可拒单，失败后可轮换。

```sh
npm run evaluation:artifact -- --method single --fixture --out runs/NEW_SINGLE_DIRECTORY
npm run evaluation:artifact -- --method fixed --fixture --out runs/NEW_FIXED_DIRECTORY
npm run evaluation:artifact -- --method bounty --fixture --out runs/NEW_BOUNTY_DIRECTORY
npm run evaluation:foundation-score -- --plan ACTUAL_DIRECTORY
```

本轮真实校准只用单独的冻结 prepare/run 计划，最多12次，不通过手工入口追加。签名/哈希不防御能同时替换仓库、manifest、公钥和 seal 的本机操作者。没有任意 shell、并行、反证、演化或外部 benchmark 接入。
