> 后续真实执行已发生：1812档获批，已用64次逻辑/HTTP；G完成，D3/18因metering_unavailable停止。本文下方“学校0、等待批准”描述的是当时离线里程碑，不是当前授权状态。当前事实见RESULTS.md和live-full-v1/final-report-v1.md。独立高层课程v2的本地交付已另行完成，不混入原性能结果。

# 离线交付与付费边界

当前实现覆盖三角色系统、强S、两种三人候选、E2/串行消融、根预算与并发、独立评分、记忆、课程工具和条件实验控制器。最终审计额外修正了确认集推荐门槛、缺失质量观察、完整相位/角色/逐目标报告和统一score入口。最终检查与最新demo位置以progress.json为准；不要把早期检查计数当成后续修改已验证。

学校调用仍为0，真实服务、性能和记忆收益均未运行。没有新付费授权，不执行G，也不借用旧R1/D/P/Q余额。这是当前外部边界，不是整个goal完成。

| 验收要求 | 权威证据/入口 | 状态与边界 |
| --- | --- | --- |
| 现状、课程、部署与文献 | STATUS-GAPS、LITERATURE、COURSE-COMPLIANCE；配置及历史封存路径 | 已核对；当前学校容量/修订号待G |
| S/fixed/DAG与两个worker交付 | pipeline/session/scheduler；15案例、完整控制器脚本和本地SSE | 已工程验证；真实质量not_run |
| 上下文/文件/记忆隔离、根完成与评分隔离 | 角色工具闭包、WorkUnitAuthority、真实root文本、seal/canary/独立子进程 | 已测试；非OS容器或任意自由正文NLI |
| 同根/全局预算、取消、计量与中断 | ResourceLedger、RequestJournal、stage gate、PID恢复测试 | 已测试；已开始ID不重跑、不退款 |
| G及宽度回退 | 四区组×三宽度、相同三任务；localSSE测试 | 入口已接；串行无效停止、仅无并发收益则宽度1 |
| D/一次DR/冻结C | 预定6题/12根DR/12确认题；源码快照、隔离DR回归、冻结记录 | 已接线/工程验证；真实选择未运行 |
| 完整质量、耗时、成本与不确定性 | score/report、逐目标/四格、原始及T*时间、token覆盖、角色与相位、来源聚类敏感性 | 已实现；未知不当零，部分批次不做质量推断 |
| M过程记忆与摊销 | 四history、六transfer×warm/cold；snapshot、memory-cost | 已接线/隔离演示；迁移收益not_run |
| 课程工具 | chat、tools、memory demos；COURSE-COMPLIANCE | 可复现；外部GitHub、正式闭集与组员材料仍缺 |
| 代码/复现/去留证据 | IMPLEMENTATION、SELECTED-PIPELINE、RESULTS、LIMITATIONS、REPRODUCE | 当前默认S，无真实性能推荐 |

正式运行前将最终计划、SHA256和内容快照交给用户审核。总包可覆盖G/D/条件DR/A/C及可选M，触发条件不满足不花预留。研究停止后完成离线分析，不扩大候选、重调确认或补跑失败根。M是否在主线无性能信号后继续必须在授权中明确；认证、计量、全局请求或执行时间边界始终优先。

详细审批计划在最终源码和检查稳定后生成，不能用本说明本身作为授权。未批准前的所有验证均为mock或127.0.0.1脚本服务。

最终验收：260项测试、类型检查、构建与默认demo通过；最终本地SSE控制器产物为`runs/performance-pipeline-20261111/controller-demo/demo-iCZU1x/report-cli-final.json`，450次本地HTTP、0学校请求。三档机器计划均dry-run通过；全部真实未运行项见`runs/performance-pipeline-20261111/approval-package-v1/school-not-run.json`。
