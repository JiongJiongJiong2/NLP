# NLP 课程项目 · 多 Agent 融合框架

[FinalExam 2 汇总与交付文件](reports/final-exam-20261219/README.md) · [100 项复核明细](reports/final-exam-20261219/checks.md) · [运行方法](evaluation/final/README.md)

[系统架构文档](docs/final-report/system-architecture.md) · [最终报告 PDF](output/pdf/course-final-report.pdf) · [报告源稿](docs/final-report/course-final-report.md) · [四位成员的 Git 记录](docs/final-report/figures/git-history/full/) · [第 13 周演示 PPT](output/final-report-sources/projectPPT.pptx) · [最终提交包（含指定题结果）](output/DaLuRens-NLP-Final-Submission.zip)

## 复核期中和课堂 Final

在仓库根目录运行以下命令。需要 Python 3.11 或更新版本，只使用标准库。Windows 建议将仓库检出到较短的路径，例如 `C:\nlp`，便于解压原始日志。

```sh
python docs/final-report/reproduce.py
```

脚本使用[历史复核归档](output/course-final-report-and-evidence.zip)核对 SHA-256 清单，从事件和交付回执重算结果，并核对期中冻结候选的 116 个源码文件。期中原轮应得到 **6/6**、场景累计 **2,695.522 秒**，同版本复跑应得到 **4/6**、累计 **2,609.222 秒**。课堂 Final 应得到 **1/1**、指定文件 **3/3**、规划到交付 **262.326 秒**。脚本还会复核 Final 的题包、记忆调用与检查登记。完整明细及原始文件在 `.cache/course-review/evidence/`。这些数字对应归档的交付记录，质量检查和失败案例详见报告第 4–6 节。

## 回放课堂 Final

运行上面的复核命令后，使用 Node.js 22 或 24 启动只读界面。

```sh
npm ci --ignore-scripts
npm run workspace -- --run-dir .cache/course-review/classroom
```

在浏览器打开命令打印的本地地址，默认 `http://127.0.0.1:4317`。选择调度员或执行 Agent 可查看派工和运行事件，右侧可打开三份指定成果与事实表。复核和回放均无需课程密钥。用 `Ctrl+C` 结束服务。

## 启动课堂用的融合框架

完成上述依赖安装后，在仓库根目录运行。

```sh
npm run workspace -- --fusion
```

这会启动课堂使用的融合执行路径，包括黑板派工和共享上下文池。默认用本地 mock 验证工作区操作和工具接线。要执行新的真实模型任务，先在忽略提交的 `.env` 中填写课程 `UST_API_KEY`、`UST_BASE_URL` 和 `UST_MODEL`，再运行 `npm run workspace -- --fusion --school`。课堂运行请求的是 HKGAI 的 `https://api1.hkgai.net/v1` 和 `t2_hkgai-v3_fp8_1m_e7`。启动后，在团队对话中发送任务并按提示回复澄清。课堂题面的归档在 `.cache/course-review/evidence/output/final-report-sources/campus-clinic/tasks.json`。新运行会消耗课程配额。期中冻结源码的核验与复跑命令见 [期中复现说明](docs/final-report/experiments/midterm-repeat/README.md)。

## 公共平台开发入口

基于 Pi Agent 的本地 TypeScript 公共平台，提供统一的运行入口、任务与结果接口、模型配置、工具扩展、预算和日志，供各成员独立开发与测试自己的项目。会议中讨论的想法属于各成员的探索，不构成本平台的功能需求或开发计划。

当前提供单 Agent 与固定轮流分配两种顺序执行基线，以及真实 Pi 工具循环的离线演示。基线用于验证平台和提供参考，成员可以自行实现与接入其他执行方式。

新成员从 [开发入口](CONTRIBUTING.md) 开始，依次阅读 [开发契约](docs/development-contract.md) 和 [研究契约](docs/research-contract.md)。记录实验时复制 [实验记录模板](templates/experiment-record.md)，正式任务评分的设计见 [评测建议](docs/evaluation-design.md)。

## 立即运行

需要 Node.js 22 或 24 和 npm。在仓库根目录执行：

```sh
npm ci --ignore-scripts
npm run check
npm run demo
```

演示不需要 API key，不调用外部模型。两个角色依次处理带依赖的示例任务，通过 `text_stats` 和 `read_shared` 工具验证执行及交接。输出会标记 `MOCK / plumbing test`。这证明公共流程可以运行，不代表模型已经完成真实 NLP 任务。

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

## 团队从哪里开始

| 位置 | 用途 |
| --- | --- |
| `src/core/contracts.ts` | 共同的 Agent、任务、结果、策略、预算及事件类型 |
| `src/core/runner.ts`、`registry.ts` | 运行入口、依赖和预算检查、能力路由及共享结果 |
| `src/runtime/` | Pi Agent 与模型适配，集中维护 API 行为 |
| `src/strategies/baselines.ts` | `single` 和 `round-robin` 基线，新策略参考此处 |
| `src/extensions/contracts.ts` | 记忆、用户交互、评估及日志导出的扩展接口 |
| `configs/`、`examples/` | 公共实验配置和冒烟样例 |
| `tests/` | 离线测试及本机模拟 API 测试 |

所有角色使用同一个模型配置，各任务创建独立 Pi Agent。共享内容是已完成任务的结果快照，不共享私有对话历史。当前工具只做文本统计及结果读取；`text_stats` 返回 `characters`（Unicode 码点数）和 `words`（空白分隔数量），不做中文分词。

自定义工具通过 `new PiRuntime(config.runtime, { createTools })` 注入；工厂接收 Agent、任务和运行上下文，返回 Pi 原生工具列表。公共导出统一放在 `src/index.ts`。

自定义策略的完整接入示例在 `examples/member-strategy.ts`，可以运行 `npm run example:member`。它通过 SDK 的 `strategy` 选项传入实现；JSON 配置里的 `strategy` 仍只接受内置基线名称。示例同样使用离线模型并保存配置、任务、日志和报告。

成员实现 `CollaborationStrategy`，通过 `runExperiment(..., { strategy })` 接入，使用 `context.execute()` 调用公共运行层。具体扩展方式见 [架构说明](docs/architecture.md) 和 [团队协作约定](docs/collaboration.md)。可用下面的命令切换基线，保持其余配置一致：

```sh
npm start -- run --config configs/mock.json --tasks examples/tasks.json --strategy single
```

目前运行入口会串行化执行，自定义策略中的 `Promise.all` 也不会产生并发模型请求。预算包含每任务轮数、单次输出 token 上限、超时，以及整次运行的任务数和逻辑模型调用数。上游 SDK 可能自动重试，因此 `modelCalls` 不是 HTTP 请求次数硬上限，也不是精确的总 token 或费用预算。正式比较协作方案仍需补充真实任务集、验证器和实验设计；AgentBench、AgentBoard 与 agent harness 尚未接入。

## 本地仓库与依赖

GitHub 私有仓库：[JiongJiongJiong2/NLP](https://github.com/JiongJiongJiong2/NLP)。公共流程采用 `main`（稳定）和 `develop`（集成），成员从 `develop` 创建功能分支。`.github/workflows/ci.yml` 配置了 Windows / Ubuntu 与 Node.js 22 / 24 的离线检查，运行状态见仓库 Actions。

关于固定任务场景、组员系统的快速评分、公平对照及 AgentBoard 的适用范围，见 [公共评测设计建议](docs/evaluation-design.md)。该文档是设计建议；当前 mock 演示和工程测试不提供成员项目能力排名。

按照旧版简洁底座的需求，Pi 两个包固定为 `0.57.1` 并提交 lockfile。npm 会提示旧包命名空间已弃用，这是已知的版本选择，不应各自升级成不同底座。来源和本次范围见 [材料与边界](docs/sources-and-scope.md)。

## 成员扩展：共享任务板

Soleil 的独立共享任务板模式可通过 `npm run demo:blackboard` 运行：派发 Agent 读取任务及 A/B/C 能力，在任务板上明确发布执行人和理由，被派发的 Worker 确认适配度后认领、执行并提交交接消息。默认离线脚本仅验证工具和通讯流程；沿用公共运行器预算，当前仍为串行执行。设计、真实接口入口和边界见 [共享任务板说明](docs/blackboard.md)。

`npm run workspace` 提供显示派发过程、成员对话和人工审查的 [Raft 风格本地工作区](docs/raft-workspace.md)。[Mid_Test 命令行](docs/mid-test.md) 单独负责加载期中场景、按顺序发布两阶段题面和统计结果。实际试运行及恢复记录见 [Mid_Test 报告](docs/mid-test-report.md)。

真实模式默认单次输出上限为 16384 tokens，截断后最多自动续接 2 次，保留已执行工具与产物，所有续接计入原预算；配置覆盖、部分回复记录及限制见 [输出恢复说明](docs/output-recovery.md)。

通用计划层在原预算内为后续任务及交付预留调用，复用已发布分工并合并 Worker 自评与认领，减少重复协调。运行层增加流式进度诊断、收尾提示和受原截止时间限制的停流重试；Mid_Test 运行参数保持不变，见 [固定预算机制](docs/budget-control.md)。

## AgentBoard 局部环境接入

共享任务板与单 Agent 可通过 Python 适配器进入官方 BabyAI 环境。离线冒烟只验证接口，真实能力测评需要模型凭据。安装、命令、指标边界见 [AgentBoard 接入说明](docs/agentboard.md)。

通用多 Agent 任务可用 `npm run collaborate -- --tasks /path/tasks.json --workspace .cache/my-project/artifacts`，与 Raft 网页及 Mid_Test 使用相同的计划、记忆、共享文件和人类反馈能力；默认离线。配置、交互模式与实际边界见 [系统协作引擎](docs/collaboration-engine.md)。

此开发分支在 `collaborate` 和 `run:mid-test` 提供 `--fusion` 开关，为认领任务的 CXQ worker 增加浏览器、复算及版本化复审工具。原版和融合版的逐角色比较见[期中测试对照说明](evaluation/cxq-comparison/README.md)。

11 月 23–24 日的三组实测、各角色耗时图及证据边界见[CXQ 融合实验结果](reports/soleil/cxq-capability-fusion-20261123/README.md)。
