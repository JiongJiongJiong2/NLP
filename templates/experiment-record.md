# 实验记录：pending

复制本模板为独立实验记录，在运行前固定比较条件，运行后补齐证据。以下字段是手工记录约定，不是当前 CLI 支持的配置 schema。`pending` 表示尚待确定，`unavailable` 表示运行后仍无法取得且需说明原因，`not_applicable` 表示本实验不适用；均不能冒充真实结果。不要填写 API key、认证头或含密钥的 URL。

## 研究问题与计划

实验 ID：pending。作者：pending。记录状态：planned / exploratory / completed（选择并更新）。记录日期与时区：pending。

研究问题：pending。本次改变的因素：pending。预期支持与不支持假设的观测：pending。适用任务域与不打算外推的范围：pending。

对照系统与成员系统：pending。是否有同模型单 Agent 对照：pending。若比较独立多次尝试，固定的最终答案选择规则：pending。

## 复现清单

| 项目 | 固定值、位置或说明 |
| --- | --- |
| 系统 commit、分支；工作区是否干净 | pending |
| 公共平台 commit | pending |
| Node/npm、操作系统、硬件或环境镜像版本 | pending |
| `package-lock.json` SHA-256 | pending |
| 完整工作目录与实际运行命令 | pending |
| 脱敏配置快照路径与 SHA-256 | pending |
| 提示词/角色/方法配置快照与 SHA-256 | pending |
| provider、实际模型 ID、可确认的版本或服务说明 | pending |
| temperature、其他实际发送的采样/推理参数 | pending |
| 任务集来源、版本、清单路径与 SHA-256 | pending |
| 开发/保留集划分、题数、任务 ID 与分域标签 | pending |
| 输入材料与初始环境快照、工具权限与版本 | pending |
| 状态重置、缓存/历史可见性与跨任务顺序 | pending |
| 验证器 ID、版本/commit、验收命令与通过规则 | pending |
| 主指标、分母、部分进度及速度比较口径 | pending |
| manifest 快照路径与 SHA-256（摘要存于快照外） | pending |

命令必须能够定位实际入口；`npm run check` 或 mock 演示只能作为工程验证，不能填写为正式能力评测命令。若使用当前系统未提供的评分入口，写 `pending` 并说明缺少的实现。

## 预算与重复协议

每次任务尝试的全系统预算：pending。记录所有 Agent 合计的逻辑模型调用、输出上限、超时、任务/子任务上限，以及采用的其他资源限制。外部模型调用路径及补充计量方式：pending。

每题重复次数：pending。随机种子（如果实际支持）、任务顺序与系统交错顺序：pending。内部重试与跨尝试择优规则：pending。公共服务故障的判定证据、补跑范围与停止条件：pending。

## 运行结果与证据

开始/结束时间与时区：pending。实际 `runId` 与重复编号映射：pending。每个系统独立的输出目录：pending。

| 材料 | 实际路径、版本或可访问链接 |
| --- | --- |
| 脱敏 `config.json` 与 `tasks.json` | pending |
| `report.json` 与 `events.jsonl` | pending |
| 答案/代码/其他产物及哈希 | pending |
| 独立验证器输出、测试结果与失败证据 | pending |
| 逐题配对结果与汇总表 | pending |
| 公共故障原始记录与补跑关联 | pending |

建议逐题结果列为 `experimentId, systemId, taskId, repeat, runId, executionStatus, validationStatus, evidencePath, elapsedMs, logicalModelCalls, toolCalls, reportedTokens, tokenUsageAvailable`。这些是建议的汇总列，当前运行报告尚不会自动生成；验收未执行时 `validationStatus` 应为 `pending`，不能从执行成功直接填写 `passed`。

完整通过 / 有效尝试总数：pending。失败、超时、预算耗尽、公共故障及补跑数量：pending。重复间波动与逐题差异：pending。耗时与用量的聚合口径、缺失计量及原因：pending。

结论及对应证据：pending。与原计划的偏离、已知限制和不能支持的结论：pending。若修改配置、数据或验证规则，记录新的实验 ID 并保留本次快照和原始结果。
