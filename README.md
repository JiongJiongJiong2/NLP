# NLP 多 Agent 课程项目：公共平台

本分支的 JiongleHe 个人原型见 [设计与运行说明](docs/jionglehe-design.md)：`npm run jionglehe:demo` 离线展示按需求援、证据交接和复核返工；真实入口为 `npm run jionglehe:run -- --help`。这是个人实现，独立任务质量仍需验收。

第二版增加执行中改图、按次上下文视图与合作反馈路由，三项可单独关闭；见 [第二版设计与对照](docs/jionglehe-v2-design.md)。`npm run jionglehe:v2:demo` 跑离线流程，`npm run jionglehe:v2:compare` 验证八种开关组合，均不代表真实任务能力得分。

个人版本 v2.1 的[完整交付计划](docs/jionglehe-v2.1-plan.md)已执行到最终测试；[使用说明](docs/jionglehe-v2.1.md)提供离线演示及验收入口。被测候选ffb7c5a通过181项离线检查，最后两个真实场景自动验收1/2：A5失败，B1完整执行且代码/规范用法通过，但交接摘要有事实瑕疵。双通过门槛未达到，v2.1未发布成功版本；[完整结果与失败记录](docs/jionglehe-v2.1-results.md)保留全部尝试，累计230/256次，付费名额已用完。

v2.2 已完成[计划](docs/jionglehe-v2.2-plan.md)限定的软件核心验收，具备停滞时同伴诊断、原作者局部修复和基于验收记录的交接。[设计与运行说明](docs/jionglehe-v2.2.md)提供离线入口，`npm run jionglehe:v22:demo` 使用脚本角色演示恢复流程。230项离线回归通过，C/D两次全新完整运行均通过，真实调用127/184次。D的lead笔记仍有三处覆盖描述错误，四个修复对照也未证明同伴比原作者更好，详见[完整实测与审计](docs/jionglehe-v2.2-results.md)。

正在实现老师原版Mid_Test三个场景、六项任务，详见[完整计划](docs/jionglehe-teacher-full-plan.md)和[运行说明](docs/jionglehe-teacher-full-runtime.md)。已加入每Agent私有Docker、实际研究与浏览器工具、真人问答、调用账本及证据验收入口，`npm run jionglehe:teacher -- --help` 默认离线。测试必须由系统Agent执行；工具预检和MOCK不计成绩。目前真实老师任务仍为0/6，整套实跑与交付尚未完成。

基于 Pi Agent 的本地 TypeScript 公共平台，提供统一的运行入口、任务与结果接口、模型配置、工具扩展、预算和日志，供各成员独立开发与测试自己的项目。会议中讨论的想法属于各成员的探索，不构成本平台的功能需求或开发计划。

当前提供单 Agent 与固定轮流分配两种顺序执行基线，以及老师 Mid_Test 的三场景两阶段测试入口。场景入口支持成员系统适配、真人问答、产物快照与人工评审记录；没有内置领域自动评分器。参考 Harness 用于验证接入，成员自行实现各自的执行方式。

新成员从 [开发入口](CONTRIBUTING.md) 开始，依次阅读 [开发契约](docs/development-contract.md) 和 [研究契约](docs/research-contract.md)。记录实验时复制 [实验记录模板](templates/experiment-record.md)，正式任务评分的设计见 [评测建议](docs/evaluation-design.md)。

## 立即运行

需要 Node.js 22 或 24 和 npm。在仓库根目录执行：

```sh
npm ci --ignore-scripts
npm run check
npm run demo
npm run scenario -- list
npm run scenario:demo
```

演示不需要 API key，不调用外部模型。两个角色依次处理带依赖的示例任务，通过 `text_stats` 和 `read_shared` 工具验证执行及交接。输出会标记 `MOCK / plumbing test`。这证明公共流程可以运行，不代表模型已经完成真实 NLP 任务。

`scenario:demo` 则让三个老师场景各自的四角色运行两阶段离线工具循环，输出标为 `mock-plumbing`，同样不解题、不产生能力分。真实场景运行、接入自己的系统、查看产物与登记评审见 [公共场景测试平台](docs/scenario-platform.md)。四位成员各提交完整系统，分别运行同一组角色和任务；场景中的四个 Agent 不对应四位同学。

每次运行生成独立的 `runs/<run-id>/`，包含 `config.json`（密钥已隐藏）、`tasks.json`、`events.jsonl` 和 `report.json`。控制台会打印实际目录。查看日志：

```sh
npm run replay -- runs/<run-id>/events.jsonl
```

回放是本地终端事件回放，目前未接入 AgentBoard。`runs/` 和 `.env` 已加入 Git 忽略；日志可能包含任务文本与回答。

## 稍后接入 UST API

将 `.env.example` 复制为 `.env`（PowerShell：`Copy-Item .env.example .env`），填写学校实际提供的 `UST_API_KEY`、`UST_BASE_URL` 和 `UST_MODEL`。`UST_BASE_URL` 应是 API 根路径，不含末尾 `/chat/completions`。仓库未填写或猜测学校地址、模型标识。

```sh
npm start -- doctor --config configs/ust.example.json
npm start -- run --config configs/ust.example.json --tasks examples/ust-smoke.json
```

`doctor` 只检查配置，不发请求。第二条命令才会使用真实 API。当前适配按 OpenAI Chat Completions 的流式响应及工具调用协议预留；实际 UST 服务仍需联调。如果学校协议不同，集中修改 `src/runtime/pi-runtime.ts`。默认不开启推理强度参数。确认网关支持流式 usage 后，可在配置中设置 `supportsUsageInStreaming: true`；未返回的 token 用量显示为 0，不能据此判断免费或没有消耗。

真实接口示例独立放在 `examples/ust-smoke.json`，没有 mock 专用断言。执行成功只表示运行完成；没有验证器时，报告的 `evaluation.successRate` 为 `null`，不表示正确率为 100%。

网关联调后可运行老师场景，并在终端回答系统实际提出的问题：

```sh
npm run scenario -- run --config configs/ust.example.json --system member-a --scenario software --cutoff 2026-11-15
```

将 `software` 换成 `newsroom`、`fund` 或 `all` 可选其他场景。每个场景独立建会话，任务二保留任务一的可见历史和文件。默认四角色顺序参考 Harness 可由 `--adapter` 替换；`--cutoff` 声明资料截止日，不会自动过滤来源。任务质量需要独立检查产物后记录人工评审，具体命令见场景说明。

## 团队从哪里开始

| 位置 | 用途 |
| --- | --- |
| `src/core/contracts.ts` | 共同的 Agent、任务、结果、策略、预算及事件类型 |
| `src/core/runner.ts`、`registry.ts` | 运行入口、依赖和预算检查、能力路由及共享结果 |
| `src/runtime/` | Pi Agent 与模型适配，集中维护 API 行为 |
| `src/strategies/baselines.ts` | `single` 和 `round-robin` 基线，新策略参考此处 |
| `src/extensions/contracts.ts` | 记忆、用户交互、评估及日志导出的扩展接口 |
| `src/scenarios/`、`benchmarks/mid-test/` | 连续场景运行、原始角色与任务、文件快照及人工评审记录 |
| `configs/`、`examples/` | 公共实验配置和冒烟样例 |
| `tests/` | 离线测试及本机模拟 API 测试 |

所有角色使用同一个模型配置，各次执行创建独立 Pi Agent。旧任务入口共享已完成任务的结果快照；场景入口显式传递可见团队对话和保留 workspace，不自动共享其他角色的私有对话。基础工具 `text_stats` 返回 `characters`（Unicode 码点数）和 `words`（空白分隔数量），不做中文分词；场景入口另提供文件读写、文件清单及真人提问工具，没有内置搜索、命令执行或浏览器验收。

自定义工具通过 `new PiRuntime(config.runtime, { createTools })` 注入；工厂接收 Agent、任务和运行上下文，返回 Pi 原生工具列表。公共导出统一放在 `src/index.ts`。

自定义策略的完整接入示例在 `examples/member-strategy.ts`，可以运行 `npm run example:member`。它通过 SDK 的 `strategy` 选项传入实现；JSON 配置里的 `strategy` 仍只接受内置基线名称。示例同样使用离线模型并保存配置、任务、日志和报告。

成员实现 `CollaborationStrategy`，通过 `runExperiment(..., { strategy })` 接入，使用 `context.execute()` 调用公共运行层。具体扩展方式见 [架构说明](docs/architecture.md) 和 [团队协作约定](docs/collaboration.md)。可用下面的命令切换基线，保持其余配置一致：

```sh
npm start -- run --config configs/mock.json --tasks examples/tasks.json --strategy single
```

目前运行入口会串行化执行，自定义策略中的 `Promise.all` 也不会产生并发模型请求。预算包含每次执行轮数、单次输出 token 上限、超时，以及整次运行的任务数和逻辑模型调用数；场景入口的预算跨两个阶段累计。上游 SDK 可能自动重试，因此 `modelCalls` 不是 HTTP 请求次数硬上限，也不是精确的总 token 或费用预算。Mid_Test 已有任务包、场景执行和人工评审记录；真实模型任务正确性仍需独立证据，自动领域验证器、AgentBench 和 AgentBoard 尚未接入。

## 本地仓库与依赖

GitHub 私有仓库：[JiongJiongJiong2/NLP](https://github.com/JiongJiongJiong2/NLP)。公共流程采用 `main`（稳定）和 `develop`（集成），成员从 `develop` 创建功能分支。`.github/workflows/ci.yml` 配置了 Windows / Ubuntu 与 Node.js 22 / 24 的离线检查，运行状态见仓库 Actions。

关于固定任务场景、组员系统的快速评分、公平对照及 AgentBoard 的适用范围，见 [公共评测设计建议](docs/evaluation-design.md)。该文档是设计建议；当前 mock 演示和工程测试不提供成员项目能力排名。

按照旧版简洁底座的需求，Pi 两个包固定为 `0.57.1` 并提交 lockfile。npm 会提示旧包命名空间已弃用，这是已知的版本选择，不应各自升级成不同底座。来源和本次范围见 [材料与边界](docs/sources-and-scope.md)。
