# Soleil 共享任务板通讯模式

此成员扩展复用 main 的 worker 定义、PiRuntime、原生预算和日志。新增 board-dispatcher 负责通过工具发布给定任务，其他 worker 通过模型工具提交自身适配度，再由最高分 worker 通过工具认领。不是按固定角色轮流派发；分数是 Agent 自评，不能视为能力测量。

## 运行

在仓库根目录执行 `npm run demo:blackboard`。默认完全离线，不需要 API key。沿用 configs/mock.json 的两个 worker 提示词、能力标签和预算。离线模型脚本调用真实 Pi 工具循环，但评分与回答为固定测试数据，不代表真实模型的规划能力。

真实模型使用 `.env` 中已有的 UST 配置，执行：

```sh
npm run demo:blackboard -- --config configs/ust.example.json --tasks examples/ust-smoke.json
```

只有这条显式 UST 命令会访问真实接口并产生模型消耗。工具调用需要网关兼容原平台的 OpenAI Chat Completions 流式协议；真实学校服务未在本次离线验证中调用。不同任务所需轮数和预算可能更大，由配置自行设置，不绕过预算。

运行目录包含脱敏 config.json、tasks.json、events.jsonl、report.json 及 board.json。`npm run replay -- runs/<run-id>/events.jsonl` 可查看派发、投标、选择、认领、消息及完成事件。报告 usage 包含派发和所有适配评估子任务，最终 results 只包含原始任务。

## 流程与边界

1. 每次实验创建独立任务板。派发 Agent 调用 board_read 后用 board_publish 发布给定任务，任务正文和依赖保持用户定义。第一版不自动把自然语言目标拆成新任务。
2. 对依赖成功的就绪任务，符合全部 requiredCapabilities 和指定 agentId 的 worker 分别执行一次评估子任务，通过 board_bid 提交 0..1 分及理由。0 表示拒绝，未调用工具或评估执行失败不算有效投标。
3. 最高正分获选，同分优先已执行任务较少的角色，再按角色 ID 排序。获选角色执行原始任务，必须通过 board_claim 认领。认领后可 board_post 发布交接消息，最终答案由原生 runtime 返回。策略只提交真实执行结果；不能用投标回答伪造原始任务成功。
4. 下一个 Agent 用 board_read 读取任务、投标、消息和前序最终结果。read_shared 仍然保留。每个任务仍是独立 Pi Agent，没有共享私有会话。

派发工具只在派发阶段开放；投标只能代表当前身份及目标；认领工具只开放给获选任务执行，模型不能伪造身份或指定其他任务。执行阶段的提示词会附加任务板协议，原始任务 ID、依赖与验收条件保持不变。任务状态最终以 runtime 结果提交；没有实际认领的成功回答会降为失败。

当前进程内任务板的检查与认领同步完成，防止重复认领；执行沿用底座串行入口，不提供跨进程原子性或真实并发。任务全部由输入清单给定，不使用数据库，也不在实验之间保留状态。无有效投标会失败，失败依赖的后续任务跳过，取消和预算耗尽不会无限轮询。消息最长 4000 字符，每次实验最多 200 条。

核心实现位于 src/strategies/soleil/blackboard/{board,system,mock}.ts，入口是 examples/blackboard.ts。系统只可运行一次，下一次实验必须新建实例。自定义策略通过 runExperiment 的 strategy 选项注入，通用 CLI 的 --strategy 枚举没有改变。

## 公共接口的增量改动

PiRuntimeOptions 新增可选 createMockStream(agent, task) 注入离线模型响应流。需要它是因为原生 mock 只会调用 text_stats/read_shared，无法验证成员的任务板工具。它仅在 provider=mock 时使用；未提供时保持原演示行为，UST 路径保持原有 streamSimple。所有响应仍通过同一 Pi 工具循环、超时和用量计数。依赖版本与锁文件均未变更。

PR 评审时应检查这个可选参数对现有运行层调用方的兼容性，以及 tests/blackboard.test.ts 的离线工具链验证。mock 成功不证明真实 NLP 正确率，也不证明自评最高的角色实际最适合任务。
