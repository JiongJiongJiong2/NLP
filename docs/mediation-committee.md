# 多方调解委员会：首版原型

本方案对应此前《多智能体通信方式探索》中讨论的多方调解委员会：性能、安全、成本三方在公共讨论中表达不同利益，相互回应；Mediator 观察讨论，选择是否介入以及使用什么策略。这里研究的是协商过程、介入时机与调解策略。它是成员项目，不改变公共平台的基线、配置枚举或事件版本。

## 已实现的流程

入口是 `examples/mediator.ts`，策略是 `src/strategies/mediator/strategy.ts`。三个参与者按固定顺序发言，后发言者能看到先前发言；每次调用显式传入公共讨论记录。每轮结束时检查是否全员接受同一个候选方案，且每个人都没有剩余异议。Mediator 不能替参与者投票。未达成共识且还有下一轮时，调用 Mediator 观察讨论，它可以不发言，也可以选择 clarification、summarization、reframing、compromise、consensus-building，给出理由、调解消息和可选折中方案。

默认最多三轮。新方案必须经过下一轮参与者回应，因此最后一轮后不再提出未经回应的折中方案。轮数耗尽后如实记录 `no-consensus`，不会强行宣布共识。最终由 Mediator 通过公共运行层执行原始根任务，形成会议记录和建议方案；协议共识与任务正确性是不同概念。所有中间步骤也通过 `context.execute()` 派发，计入任务与调用预算，根结果保持公共契约。

首版用严格 JSON 记录参与者的 `proposal`、`accepts`、`objections` 与调解者的 `intervene`、`strategy`、`message`、`proposal`。格式错误、运行失败或预算耗尽会令当前根任务失败，保留已知消耗。失败根任务的后继任务跳过。全部调用串行，每次运行重置讨论状态；不声称并行加速或跨任务学习。

## 运行

在仓库根目录执行：

```sh
npm ci --ignore-scripts
npm run check
npm run demo
npm run example:mediator
```

配置在 `configs/mediator/mock.json`，示例是 `examples/mediator-tasks.json` 中的校园检索服务架构协商，包含交付期限、人员、部署位置、权限和审计等共同约束。

委员会默认 mock 使用**脚本式协议 fixture**，不是 Pi 模型，也没有理解任务、产生真实协商或测量模型能力。它演示先提出不同意见、再接受预置折中方案的过程，每个模拟步骤记一个逻辑调用以检查预算；这些是模拟计数，token 为零，不能解释为真实模型成本。公共 `npm run demo` 仍单独验证真实 Pi 工具循环。

每次生成独立 `runs/mediator-.../`，包含脱敏配置（含策略参数）、原始任务、`events.jsonl` 和 `report.json`。事件 `member.mediator.position`、`observation`、`outcome` 保存各轮意见、是否介入、策略、理由及共识状态；中间 runtime 结果也在公共任务事件里。报告的执行成功与共识状态分开看；当前样例没有独立质量验证器，`evaluation.successRate` 为 `null`。

真实模型配置可以复制 mock 配置，将 `runtime.provider` 改为 `ust`，保留 performance、security、cost、mediator 四个角色，再通过本地 `.env` 配置学校提供的 UST 地址、模型、密钥。不要在 JSON 中放密钥。调用：

```sh
npm run example:mediator -- --config configs/mediator/ust.json --tasks examples/mediator-tasks.json
```

该入口在 UST 模式使用公共 `PiRuntime`。本次未验证学校真实服务或模型对协议的遵从情况。默认三名参与者、三轮的最坏情况是 9 次发言、2 次观察和1次总结，共12个 runtime 任务；每个任务最多4个逻辑模型调用，因此配置上限为12任务、48调用。增加任务数量前相应调整整次运行预算。上下文仍受模型窗口限制，当前没有截断或压缩讨论记录。

## 验证范围与后续实验

`tests/mediator.test.ts` 验证公共讨论可见性、全员接受、单方拒绝、不介入、格式错误、任务依赖、预算、取消、路由和 ID 冲突。工程检查与脚本共识只证明协议可以运行；不证明架构可行、调解提高正确率或调解策略有效。

当前介入时机由观察者模型在轮次边界选择，发言顺序固定，参与者人数与轮数有界；还不是自由异步群聊。未来可比较无调解、固定介入和选择性介入，并保持输入、模型与总预算一致。经验记忆、历史策略更新、独立约束验证器、共识质量和调解收益评测尚未实现。正式研究按公共研究契约记录数据、提示词、预算、完整结果和未解决异议。
