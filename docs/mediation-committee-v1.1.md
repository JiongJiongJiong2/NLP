# Mediation Committee v1.1 — 迭代、复现与研究边界

本文件仅描述个人调解委员会策略更新。遵守仓库根目录 `README.md`、`CONTRIBUTING.md`、`docs/development-contract.md`、`docs/collaboration.md`、`docs/research-contract.md`、`docs/evaluation-design.md`。旧的 [v0 设计](mediation-committee.md) 保留供方法对照；此版本仍不是经过独立评估的调解研究结果。

## 实际问题与研究目标

此前一次真实 UST 探索运行：系统执行 `success`，总逻辑模型调用 20 次、三轮公开讨论；Mediator 两次都进行 clarification，候选方案 `candidate=null`，协议结果为 `no-consensus`；最终自然语言报告却误称总体达成共识。其他探索运行遇到单任务超时、模型返回对象型 `proposal` 而违反结构化协议的失败。单次观察不能证明方法成败，但明确了 v1.1 的工程假设。

## v1.1 变更

1. **首轮独立立场（prompt-level blinding）**：首轮 Performance、Security、Cost 分别收到原始任务与自己的角色定位，在 `step` 的公共讨论部分不看到其他成员此前的发言；第二轮起公开全量 transcript，要求具体回应异议、让步和硬约束。由于底层 Runtime 仍有只读 `shared` 结果快照、工具等能力，这不是严格的进程隔离、不可见性或隐私边界，不得把该措施称作完全私聊。
2. **阶段感知的选择性介入**：Mediator 仍自行决定是否介入、选 clarification/summarization/reframing/compromise/consensus-building 中哪一种。Prompt 明确抑制无新增信息的重复澄清，并在最后一次可介入且仍无 candidate 时，**优先**尝试提出满足硬约束、可供最后一轮表态的单个折中方案。如果确实没有合适方案，`proposal:null` 合法并生成 `member.mediator.no-candidate` 事件。系统不强行达成一致。
3. **严格协议**：`proposal` 仍为 string 或 null，不能变成角色字段的对象；无格式自动修复、不透明重试或隐含模型调用。解析失败按既有逻辑 fail-closed，保留已消耗的逻辑调用数。
4. **共识与自然语言报告区分**：最终模型生成的会议记录第一行必须与 `Protocol outcome: consensus|no-consensus` 一致；当 `no-consensus` 的正文含明显的英文或中文“委员会已达成共识”断言时，根任务标记 failed，发出 `member.mediator.record-invalid` 事件。不悄悄重写 LLM 的自然语言答案冒充成功。该正则验证仅处理有限的显式矛盾文本，**不能保证完整语义一致性**；独立结果验收器仍待实现。
5. **工程回归测试**：新增对首轮 transcript 遮蔽、最后一次候选方案机会、无候选时如实终止、对象型 proposal 拒绝、报告状态一致性的离线测试。

## 保持不变的组长契约

- 接入仍使用 `CollaborationStrategy`、`createCommitteeStrategy`、`runExperiment(..., { strategy })` 与 `context.execute()`。
- 所有 Agent（含最终 Mediator）调用经公共 Runner 计入 `maxTasks`、`maxModelCalls`、超时和日志，最终根结果必须来自真实 Runtime。不能伪造根任务成功或绕过消费记录。
- 共识仍需非空候选方案、所有参与方逐字接受同一候选方案、且没有剩余 objections。调解员不能代替其他 Agent 投票。
- 没有改变公共 `src/core/`、`src/runtime/`、`src/index.ts`、公共 JSON 配置枚举、事件版本、Pi SDK 固定版本或锁文件。新增事件仅在成员 `member.mediator.*` 命名空间。
- 原有的定序执行、最大轮数与预算上限未变。独立任务默认不复用跨次讨论状态。
- 模拟运行只验证协议；`report.status=success` 是执行成功，不等于正式共识或任务正确率。token 为 0 可能仅表示学校网关未提供 usage。

## 运行及下一步评估

本地离线检查：

```powershell
npm.cmd run check
npm.cmd run demo
npm.cmd run example:mediator
```

学校 API 的密钥仍只存于被 Git 忽略的 `.env`。本地 `configs/mediator/ust.json`、`runs/` 不应上传，建议真实模型每任务超时根据实际延迟设置。v1.1 本次 GitHub 代码更新**没有实际调用 UST**，需要使用者自行进行新版本单次冒烟并分析事件记录。

后续评价至少比较同模型、同任务集、同工具权限、同整体预算的单 Agent、v0、v1.1；记录候选产生率、明确接受率、重复 clarification、报告一致率、硬约束满足度、失败/超时、模型调用、耗时、有效 token 计量。开发集和保留集分开，重复运行全部保留，不仅呈报最好结果。没有独立验证器之前不声称共识质量或成功率提升。

## 论文及开源项目借鉴（不是论文复现）

- **ProMediate**, Findings of ACL 2026，及 [microsoft/ProMediate-Eval](https://github.com/microsoft/ProMediate-Eval)：借鉴何时/如何介入（when/how）的自主决策与按时间记录效果。论文：[ACL Anthology](https://aclanthology.org/2026.findings-acl.1479/)。
- **ProMediConv**, Findings of EMNLP 2026，及 [ZsWei66/ProMediConv_repo](https://github.com/ZsWei66/ProMediConv_repo)：借鉴多阶段主动调解、逐轮状态和结构化策略选择。论文：[ACL Anthology](https://aclanthology.org/2026.findings-emnlp.930/)。

仅参考机制与研究方法，没有声称接入或复现上述论文的标注数据、代码、完整策略或评价结果。
