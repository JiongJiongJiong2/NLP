# 三 Agent 最小代码修复闭环

教师 Mid Test 的软件、新闻和基金六题均已完成逐题独立复核。[2026-11-19 六题交付包及评审](mid-test/README.md)

前一轮成员交付见[2026-11-16固定多Agent与课程验收](evidence-debate-20261116/README.md)。以下保留历次实现与实验记录，旧额度和待运行状态按对应日期理解。

2026-11-05 后续三项修复已离线完成：工具错误诊断/有界恢复、候选哈希绑定整合、不提交的run_checks。最终121/121测试通过，三方法夹具各3/3，真实provider请求0。[新离线验收](foundation-repair-validation-2026-11-05.md)、[待授权G1计划](foundation-repair-g1-plan-2026-11-05.md)、[后续交接](foundation-repair-g0-handoff-2026-11-05.md)。当前profile为artifact-foundation-repair-v3；原十二次计划不复用，本轮无新真实结果。

共享底座修复已按新任务书完成：严格响应完整性、增量版本编辑、签发提交、统一根预算及无额外文字的产物完成，三方法共用。离线106/106通过；冻结新底座的12次真实校准中single独立4/6，六次历史合同快照helper提交/接受3/6、owner整合1/6、根独立0/6。详见[真实结果](foundation-results-2026-11-05.md)、[公共契约](../../artifact-foundation-v2.md)、[工程验证](foundation-validation.md)与[下一位Agent交接](foundation-next-handoff.md)。快照不代表本轮自主求助；以下v1/v2历史记录和旧预算不应当作新底座配置。

当前实现 single / fixed / 普通 SOLVE 悬赏，先做本地五道函数修复题。第一题是保序文本去重；另四题是按用户统计不同日期、半开区间合并、带引号 CSV 解析、按 ASCII 顺序选择的拓扑排序。每题有错误种子代码、公开样例和评测侧隐藏用例。原 local-text/v1 的五道 JSON 答案题仍可运行。

本轮五题正负验收、逐题耗时和协作证据见 [2026-11-04 验证记录](validation-2026-11-04.md)。

HKGAI 已完成真实联调和五题对照：single 4/5、fixed 3/5、bounty 3/5，详见[真实运行报告](live-hkgai-2026-11-04.md)。本轮 bounty 未主动发单；自主求助收益仍待验证。

普通悬赏 v2 已加入显式合作取舍、有界循环、阶段超时与耗时、可拒绝的公开交付整合，详见 [v2 设计](v2-design.md) 和 [2026-11-04 v2 结果](v2-results-2026-11-04.md)。独立开发题的脚本夹具通过 3/3、故意错误交付通过 1/3；真实模型四种开发条件共八次尝试仍零发单，不能宣称真实求助—认领—交付—整合链路或自主求助收益已验证。以下旧五题、三方法说明仍对应 v1；v2 用 `--track cooperation-dev --method bounty-v2` 运行，不包含在 `--method all` 中。

后续 [时间预算对照](time-ablation-results-2026-11-04.md) 已按同一冻结源码完成 30 次真实尝试：A/B/C 分别 3/6、3/6、4/6，single 的 S180/S600 为 4/6、1/6；三次正式求助及认领发生，提交/接受/整合仍为零。C 减少了阶段时间超时，尚未证明合作价值。[运行前计划](time-ablation-plan.md)、[工程验证](time-ablation-validation.md) 和 [交接](time-ablation-handoff.md) 保留完整条件、证据与下一步边界。

## 一次完整执行与独立评分

使用 Node 22/24，`npm ci --ignore-scripts` 安装原锁定 Pi 与新增固定 QuickJS 依赖。

```sh
npm run check
npm run demo
npm run example:member
npm run evaluation:run -- --track code --method all --fixture
npm run evaluation:score -- --matrix ACTUAL_FROZEN_MATRIX_DIRECTORY
```

将运行输出的 `Frozen matrix:` 路径代入评分命令。也可用 `--method single`、`fixed` 或 `bounty` 单独运行，再用 `evaluation:score -- --suite ACTUAL_FROZEN_SUITE_DIRECTORY` 评分。`--tasks` 支持同版题包的子集；`--config` 可选择配置。

`--fixture` 明确启用脚本化工具夹具：参考修复逐步调用同一 Pi runtime 中的读写、公开检查、导出/导入和悬赏工具，产物冻结后真实执行隐藏测试。它证明工程链路可运行、可拒绝错误产物，不测量模型能力或自主求助价值。manifest 标为 scripted-tool-fixture。没有这个标志时，原始 mock 只执行其演示工具循环，不修复代码，独立验收应失败。两者不得混称真实模型实验。

真实学校模型接通后，使用环境变量或本地 .env 配置学校允许的 DeepSeek/HKGAI，先 doctor 和极小 UST 冒烟，再执行不带 --fixture 的命令：

```sh
npm start -- doctor --config configs/bounty/code-ust.example.json
npm run evaluation:run -- --track code --method all --config configs/bounty/code-ust.example.json
npm run evaluation:score -- --matrix ACTUAL_FROZEN_MATRIX_DIRECTORY
```

本机 .env 已配置 HKGAI，可用 configs/bounty/hkgai.json 复现真实运行。基本流式工具调用与文件/执行/交接已验证，仍有响应超时和不完整用量；正式重复实验计划及后端模型版本仍待确认。普通 doctor 检查只验证配置；真实联调证据以链接报告为准。

## 三种方法与公平边界

single 用 A 完成整题；fixed 固定 A 规划、B 实现、C 复核、A 汇总；bounty 让 A 推进，卡住时自主 post_bounty，两名其他 Agent 可 bid，外层调度器按固定顺序选择真实意愿，再执行 helper，公开检查通过后交回 A。普通悬赏允许正常纠错，尚不提供反证合同。

同一道题三种方法均使用同一输入、公开检查能力、32 次全系统逻辑调用上限、180 秒、相同模型和输出上限。single 的一次根执行可用全部 32 次调用；协作短轮各最多 6 次，全部阶段累计计入同一根预算。两种协作均保守预留最后 6 次用于真实根执行；maxTasks=12 包含子任务与最终根任务。配置与实际用量保留，未知 token 为 null。

`--method all` 在题内交错运行方法并随题轮换顺序，运行前 plan 固定顺序和单次重复。每题每方法创建独立 runtime、工作区、账本、计量和超时。单次开发跑不支持优劣结论；正式比较仍需按研究契约固定重复、模型版本和统计计划。

工具不等待另一个 execute；发布和提交只写账本后立即返回，帮手由外层串行调度。bounty v1 不支持嵌套委派，最多两项活动合同。认领、验证、结算和 owner 导入由确定性服务完成，Agent 无法自己传 valid 或领取积分。有效公开交付不等于最终隐藏验收；测试包含“过拟合公开样例，拿到公开信用但最终失败”的情况。无效帮手不结算，也不会覆盖 owner 产物。

## 文件与隔离执行

[公共执行服务](../../code-execution-services.md) 使用 QuickJS WebAssembly guest 执行纯 JS 函数，无宿主文件、网络、进程或模块桥。每个 Agent 只通过身份绑定工具访问自己的 candidate.js、notes.md 和只读 public-cases.json。其他成员只能导入显式发布的带哈希快照。该范围不覆盖任意 shell、Docker 环境、独立 OS 用户或外部 benchmark。

输入题包只有公共说明和文件哈希。隐藏用例在 evaluation/scorers/code-hidden.json，执行入口不加载该模块，不把该路径或答案传给 Agent。候选执行只接收测试输入，不获得评分期望值或任何宿主文件接口。评分命令在冻结标记、版本和全部文件哈希验证后加载隐藏用例；它不能再调模型或改候选。工作区关闭会等待所有已跟踪工具与 guest 终止，再冻结产物。

公开检查使用原始不可变样例，接收候选哈希并保留结果。所有显式发布版本保存在 workspaces/published/，published-artifacts.json 记录来源身份；最终 owner 文件另存 final-artifact.json。候选失败、取消、预算耗尽均有输出和评分。哈希用于绑定版本与检测修改，不是对本机操作者的签名认证。

## 记录与当前状态

每个 run 保留 manifest、公共题包、配置、原始 runner report、events.jsonl、输出、用量、全部公开产物、私有工作文件、最终产物和 completion seal。密钥脱敏，不可用 token 不填零。整题 elapsedMs 从接收到最终答案/产物冻结，包含协调、检查与初始化；独立隐藏评分时间另算。公开工具执行和调度器公开 verifier 都在该时段内，另报 publicExecutions。

| 工作 | 状态 |
| --- | --- |
| P01 任务与独立验收 | 本地文本五题、代码修复五题可运行和评分 |
| P02 文件/执行/交接/取消 | 已实现纯 JS 函数范围；通用 shell/容器服务待接 |
| P03 fixed | 已接 Pi runtime 的真实三人流水线，最终根结果真实执行 |
| P04 普通悬赏 | typed ledger、工具、bid/派发、公开验证、导入、轨迹已接线；自主行为收益待真实模型 |
| 反证、记忆、演化、AgentBench、GAIA | pending |

公共服务/依赖/离线 fixture 接口与成员机制按独立提交审阅。未创建远端 PR、推送或发布数据。上一批记录保留在 [2026-11-03 验证记录](validation-2026-11-03.md)。

2026-11-08 新增[已有草稿的单规则核验](evidence-help-usage-2026-11-08.md)：主 agent 从工作中主动 yield，helper 只读检查并交回服务记录，owner 自己续做和根提交。支持正常自主路由与评测专用的同状态自检/同伴对照。离线轨迹只验证机制，真实 144 次上限计划待独立授权，旧 A3 暂缓。

2026-11-08 文本证据转向：新增独立成员模块与 `evaluation:text-evidence` CLI，保留旧代码试点。见[实际用法](text-evidence-usage-2026-11-08.md)、[第一阶段交付](text-evidence-delivery-2026-11-08.md)与[工程轨迹](text-evidence-fixture-traces-2026-11-08.md)。R1 真实调用尚未执行；脚本夹具不代表协作收益。
