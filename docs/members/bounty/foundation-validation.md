# 共享底座修复：冻结前验证

公共接口提交 63b3640；成员接入/校准/测试提交 5ed8734；用户任务书与计划提交 1d31419；实际工作额度提示修正 086e836。依赖及 Pi/QuickJS 版本未改。历史 commit、旧矩阵与旧成绩保留，新底座、完成和评分均显式版本化。

最终 `npm run check` 退出0，类型检查、evaluation类型检查、**106/106 测试**和构建通过。新增测试覆盖完整/截断/length/缺结束/取消的实际合成SSE、Unicode交错参数、usage保留、compileOnly不执行顶层、八段短追加与精确替换、旧哈希/重复请求、凭据伪造/过期/幂等、提交前后取消、同批晚到写入、无总结终止、跨帮手恢复超过12派发、共享计量及12/6门槛。

新增批量工具测试曾复现“工具事件观察晚于实际执行”的预算缺陷，现已将额度预留前移至响应授权，工具执行前即得到决定；原始失败日志和修后日志另存新证据目录。提交终止也在工具入口及下一模型请求前检查凭据，不仅依赖事件通知。106项通过是修后结果，不用旧91项代替本轮验收。

最终 `npm run demo` 和成员示例各离线完成两题、四次逻辑调用，证据为 runs/2026-11-04T15-58-45-479Z-7a167f28 与 runs/member-example-1793807925886-3aadc0b9。

新 CLI 的完整12次脚本校准已执行、冻结、独立评分 **12/12**，其中六次合同快照交付均提交、公开接受并显式整合；此前消耗已进入根账本。新增调用28，HTTP请求0，明确是脚本工程验证。证据：[完整校准](../../../runs/foundation-engineering/foundation-calibration-a8096dca-75be-415d-974d-bc992badad78)、[机器汇总](../../../runs/foundation-engineering/foundation-calibration-a8096dca-75be-415d-974d-bc992badad78/summary.json)。

同一底座的 fixed 和 bounty 手工离线入口各三题，均有服务确认终态并独立评分3/3：[fixed](../../../runs/foundation-engineering-fixed/grading.json)、[bounty](../../../runs/foundation-engineering-bounty/grading.json)。普通自主策略不会被夹具分数证明有效，模型行为仍须真实校准。

语法审计：[audit.json](../../../runs/foundation-audit-2026-11-04/audit.json)；合成SDK容错复现：[synthetic-repair.json](../../../runs/foundation-audit-2026-11-04/synthetic-repair.json)。后者原始JSON不完整、恢复对象通过类型验证、代码语法不完整；只证明存在接受路径，不确定历史请求的上游截断原因。三个公共恢复快照已保存源码与原封存哈希、调用/工具/派发/时间，没有用私有 helper 文件冒充交付。

真实校准尚未写入本记录；将以本记录提交后的干净源码另建一次冻结计划，先六次single，再依8192终态门槛决定是否执行后六次。独立评分只在实际尝试结束后运行，不把结果反馈给模型。
