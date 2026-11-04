# 普通悬赏 v2 时间预算对照：运行前计划

本计划在真实矩阵执行前提交。分支 ZiruiHuang，以 b8355f4 的最新 v2 为参照；全部五个条件使用本轮同一个冻结实现 commit，重新运行 A，不复用旧八次尝试。源码 commit、工作区状态、锁文件、脱敏配置、实际模型、任务包及完整顺序会在运行前封存于 time-plan.json。该文件在 runs 新目录中独占创建，保存 SHA-256；运行开始后不修改源码、提示、题目或计划。

问题是延长总时间是否减少打断、提高正确率或自主合作，以及同时放宽阶段时限能否进一步改善；同模型 single 是否也受益。若仍不合作，区分自行修复、早停、工作轮/派发上限、时间或调用门槛，以及已经提出但无法执行的请求。这是三个独立开发任务、每条件两次的开发诊断，不是正式 benchmark，不支持非劣、统计等价或普遍优越结论。

## 条件与冻结因素

| 条件 | 方法 | 整题截止时间 | 阶段时间策略 |
| --- | --- | ---: | --- |
| A | bounty-v2 | 180 秒 | current：原 v2 |
| B | bounty-v2 | 600 秒 | current：与 A 相同 |
| C | bounty-v2 | 600 秒 | relaxed：放宽阶段并同步时间预留 |
| S180 | single | 180 秒 | 单次根 runtime，无悬赏阶段切片 |
| S600 | single | 600 秒 | 单次根 runtime，无悬赏阶段切片 |

整题来自 TaskPackage.limits.wallTimeMs，single 的内部 PiRuntime.timeoutMs 同步为整题时间，maxTurns 为 32。原 canonical fixtures 不修改，准备入口另存五份仅 limits 不同的任务包。模型、API、Pi 版本和锁文件沿用现有环境；temperature=0，maxOutputTokens=2048，全队逻辑调用上限 32，maxTasks=12，最终两次调用预留，最多三个 owner 工作轮、两次请求。串行执行，每次根尝试重置模型状态、工作区和账本，不读取此前尝试的回答或评分。

保留原阶段调用数、连续无进展规则、提案/发单/接单/派发/公开验收/整合语义。只允许 owner 工作提示中的秒数随 profile 更新，A/B 文本维持原义。新增资源诊断只写日志，不反馈给模型。没有强制发单，没有新增公共样例、初始补丁、反证或局部交付，也不把此前离线诊断案例提供给模型。

| 阶段 | 调用上限 | current 秒数 | relaxed 秒数 |
| --- | ---: | ---: | ---: |
| offer | 1 | 12 | 30 |
| decision | 1；协议错误可再计费纠正一次 | 15 | 30 |
| owner_work | 4 | 35 | 120 |
| bid（每名同行） | 1 | 12 | 30 |
| solve | 6 | 45 | 120 |
| integrate | 1 | 12 | 30 |
| final | 2 | 25 | 25 |

每次派发的实际 wallCapMs 是阶段上限、整题剩余时间减最终预留的较小值；final 不再扣自己的预留。该值同时传到 PhaseRuntime 取消计时器与 PiRuntime。阶段调用数也受整题剩余额度限制。时间策略按实例创建并深冻结，不修改共享 phaseLimits。

## 预留公式

A/B 保留原阈值：请求时至少剩余 100 秒、初始 offer 要求超过 110 秒。这是兼容原 v2 的可行性启发式，不保证所有阶段均用满时间的路径能完成。

C 请求后，按串行最长时间路径预留：

`2 × bid(30) + solve(120) + integrate(30) + 2 × decision(30) + final(25) + verification margin(5) = 300 秒`。

后续两次 decision 是必要决策加一次协议纠正；验证余量用于公开 guest 检查和协调，不是新模型阶段。C 初始 offer 要求：

`offer(30) + 2 × 初次 decision(30) + help reserve(300) = 390 秒`。

这不保证先耗尽任意数量 owner 轮后仍可求助；每个决策点重新记录可行性。调用/请求/派发门槛沿用旧值（请求至少剩余 11 次调用、offer 至少 13 次；原请求及派发容量判断不变），因此保守的时间预留不等于承诺所有阶段调用上限都能用满。原租约在 helper 派发时才开始，为 180 秒；高于新的 120 秒 helper 上限及公开验证余量，无需修改。

C 相对 B 同时改变多个阶段时间与预留阈值，只能解释为组合条件，不能单独识别某个阶段的因果作用。

## 顺序、规模与停止规则

三个既有任务依次为 dev-window-01、dev-rational-01、dev-patch-01，每个条件每题两次；共 30 次根尝试，逻辑调用上限合计 960。两次重复不是两道新题。无额外真实冒烟或未记录试跑；不根据发单或分数决定追加。模型种子不支持，记录 unsupported；temperature=0 也不视为可保证复现。

| 顺序范围 | 任务 / 重复 | 固定条件顺序 |
| --- | --- | --- |
| 1–5 | window / 1 | A, B, C, S180, S600 |
| 6–10 | window / 2 | B, C, S180, S600, A |
| 11–15 | rational / 1 | C, S180, S600, A, B |
| 16–20 | rational / 2 | S180, S600, A, B, C |
| 21–25 | patch / 1 | S600, A, B, C, S180 |
| 26–30 | patch / 2 | A, B, C, S180, S600 |

准备和执行分离；exclusive execution-started.json 防止同一计划再次执行。每次尝试前后各存记录，已发生失败不重跑，不择优。每次尝试前核对源码与计划一致；源码改变即停止后续尝试。

保持 SDK 原有内部行为与逻辑计量；HTTP 重试数不可观测时标记 unavailable，不另加整题重试。确定的认证错误（错误字段中的 401/403、invalid API key、unauthorized 等）立即停止；连续三次尝试出现明确服务错误（429/5xx、连接/DNS 错误等）停止。判断只读取错误字段，不能从 token 数、代码或答案中的数字误判。阶段/整题 deadline、调用限制、协议错误或低正确率本身不是追加或停止矩阵的理由；用户取消或编排异常则留档并停止。planned / actual / frozen / unrun 分开报告。

全部真实运行结束后，使用独立评分命令评分；隐藏测试内容不用于分析、提示或策略优化。评分绝不进入后续根尝试，也不在矩阵中途修改策略。工程 fixture 可在离线阶段评分，不属于 30 次真实尝试。

## 验证与记录

运行前完成 npm run check、demo、成员示例，验证默认兼容、跨条件隔离、C 的实际取消上限、整题覆盖单阶段、统一调用预算、提示秒数、预留与 manifest 一致、取消保留用量/产物及正负交付。测试使用 mock、短时限或外部取消，不等待数分钟，不调用真实模型。

新增入口：

```sh
npm run evaluation:time -- --action plan --config configs/bounty/code-mock.json --fixture --out runs/time-engineering
npm run evaluation:time -- --action run --config configs/bounty/code-mock.json --plan ACTUAL_MATRIX_DIRECTORY
npm run evaluation:score -- --matrix ACTUAL_MATRIX_DIRECTORY

# 提交并清理工作区后准备真实计划；run 不另加 fixture
npm run evaluation:time -- --action plan --out runs/bounty-v2-time-live
npm run evaluation:time -- --action run --plan ACTUAL_MATRIX_DIRECTORY
npm run evaluation:score -- --matrix ACTUAL_MATRIX_DIRECTORY
python3 evaluation/analysis/summarize-time.py --matrix ACTUAL_MATRIX_DIRECTORY --out ACTUAL_SUMMARY_PATH
```

各 suite 含同一条件、同一重复的三个不同 task ID，兼容现有独立矩阵评分；不是现有 --method all。单独开发入口也支持 `evaluation:run --timing-profile current|relaxed`，整题时间仍需由 --tasks 指定的任务包控制，不能仅改 runtime.timeoutMs。

每次 manifest 保存条件、顺序、重复、计划哈希、源码/脏状态、输入/配置哈希、模型采样参数和实际 timeout。events、phases、cooperation、usage、最终候选与 seal 保存全部轨迹。decision_resources 记录决策前后实际资源、工作轮/派发数、可否求助及限制原因，包含无效协议尝试，不增加模型调用。原摘要覆盖等其他行为保持不变。

主结果为每条件六次尝试的独立验收分母，并按三个任务及两个重复逐一展示；另报执行完成、公开通过、正式合同链路、整题/阶段超时、实际调用、耗时、停止原因和阶段失败后通过的产物。公开结果必须与最终文件哈希匹配；未对最终版本检查则为 unavailable，不能用旧版本的通过替代。

比较 B−A、C−B、S600−S180、C−S600 的逐题逐重复结果与资源。成功率与时间一起看，不以快速失败称效率优势，不将等待解释为纯网络延迟，不把未知 token/费用当成零。若时间改善但仍不合作，仅支持执行因素；早 finish 后失败指向停止与验证覆盖；owner_round_limit 或派发退出留作下一次单独实验因素。本轮不放宽轮次，不以无显著差异声称非劣。
