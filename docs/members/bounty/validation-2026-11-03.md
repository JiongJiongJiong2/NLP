# 首批改动验证记录

日期：2026-11-03，Asia/Hong_Kong。记录类型：离线工程验证，不是模型能力实验。

目标仓库 develop 与交接基线均为 `6f5b948ea2c9edee2d18037a3e3e3f94124b3057`。本地分支 `codex/bounty-v1`，工作区有未提交的首批实现。原交接包及现有研究文档保留。未推送、创建 PR 或调用真实模型。

环境使用临时 Node `v22.23.4`，系统原 Node 20 未修改。当前机器若需复跑，先设置 `PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH`；临时目录被清理后须另行准备 Node 22/24。依赖由原锁文件安装，Pi 两个包仍为 0.57.1；`package-lock.json` SHA-256 为 `5a077516053c38ec1166246dfa14d51b77283d04e17d46709c174fc964d97052`。

| 验证 | 结果 |
| --- | --- |
| 交接 MJS ledger 测试 | 11/11 通过 |
| 交接 Python manifest 测试 | 5/5 通过 |
| `npm run check` | 类型检查、独立 evaluation 类型检查、47/47 测试、构建通过 |
| `npm run demo` | 离线 mock 成功，2 根任务、4 次逻辑调用 |
| `npm run example:member` | 离线 SDK 示例成功，2 根任务、4 次逻辑调用 |
| `git diff --check` | 通过 |
| 核心 runner/runtime 与依赖锁 | 无改动 |

新增 16 项平台测试覆盖真实根结果、三人交接、失败探索恢复、总结预算预留、取消、依赖、能力路由、公共输入拒绝答案字段、五题正负评分、冻结后修改、评分版本变化、预算耗尽、总时限、凭据脱敏、未知用量及禁止覆盖。已有 31 项测试继续通过。UST 流式协议测试使用本机合成 HTTP 服务，不是学校 API 联调。

最终离线 suite 如下。`runs/` 被 git 忽略；原始输出和之前的调试运行仍保留在本地。

| 方法 | Suite ID | 执行完成 | 独立正确性 | 合计逻辑调用 |
| --- | --- | --- | --- | --- |
| single | `local-single-977ac4e5-af96-4cc1-9cb6-c4fec8a6690f` | 5/5 | 0/5 | 10 |
| fixed | `local-fixed-8f642c68-9378-41ae-a475-3ded44b40a1d` | 5/5 | 0/5 | 40 |

两组均为相同 local-text/v1 开发题，每题总上限 24 次逻辑调用、180 秒，短轮最多 3 次。mock 只运行工具循环，最终文本不是题目答案，所以 0/5 是预期的流程检查结果。这些数值不能用于论证准确率、真实成本或协作收益。五道题的正确合成答案由评分测试验证，不作为模型成绩。

最终独立评分证据：

- [single summary](../../../runs/local/local-single-977ac4e5-af96-4cc1-9cb6-c4fec8a6690f/grading-e34adc88-5f46-4bb1-82ef-a7805adecf45/summary.json)
- [fixed summary](../../../runs/local/local-fixed-8f642c68-9378-41ae-a475-3ded44b40a1d/grading-b4cdbec9-fcb9-4f6d-b271-e4b5f3643d63/summary.json)

每个 suite 下，各 run 保留运行前 manifest、公共题包、配置、事件、实际输出、用量和 completion seal。最终评分器版本在运行前固定并在评分时核对；中间开发阶段的旧运行不作为本记录的最终证据。

下一批是 P02 私有工作区/产物桥，然后接 P04 的带类型账本与协调工具、P05 的公开证据验证与修复。真实模型、沙箱、悬赏、反证、记忆演化和外部基准状态均为 pending。入口与边界见 [README](README.md)。
