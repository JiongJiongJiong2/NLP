# AgentBoard 接入验证报告

日期：2026-11-07（Asia/Hong_Kong）。本报告是离线接口验证，不是正式模型能力评测。

本报告记录的是当时“所有兼容 Worker 自评竞标”的实现。后续共享任务板已改为 Dispatcher 明确发布目标 Worker 与理由，只有被派发者确认接单；因此本报告中的调用次数是历史结果，不代表当前路由成本。当前离线路由协议由 `tests/blackboard.test.ts` 覆盖，未替代或重写本次历史记录。

## 环境与范围

AgentBoard 官方仓库固定 commit `bb7255e2daf1989069a186dad9e53f70680961db`，未经修改。调用其 BabyAI 第 1 关，种子 1234、1235。单 Agent 与共享任务板各运行 2 个 episode，每题最多 2 个环境动作、60 次逻辑模型调用。Python 使用官方 BaseAgent 自定义接口及原始 BabyAI 环境；采用本地子集运行脚本，未运行官方九类任务完整入口或上传排行榜。

两个系统获得相同环境指令及观察/动作历史，按种子交错运行。每次环境动作重新创建任务板，协调、评分和执行均经原生 PiRuntime 计量。模型响应是固定 mock，只执行 `check available actions`，不会解决目标。因此成功率 0% 是预期结果，不是对真实系统能力的否定。

## 观测结果

| 系统 | Episode 数 | 实际环境动作数 | 有效动作率 | 任务成功率 | 逻辑模型调用数 | 平均每题耗时 |
| --- | --- | --- | --- | --- | --- | --- |
| 单 Agent | 2 | 4 | 100% | 0% | 4 | 1.025 秒 |
| 共享任务板 | 2 | 4 | 100% | 0% | 52 | 1.068 秒 |

无基础设施错误。耗时包括 Node 启动和离线执行，不能用于推断真实模型延迟或协作加速。任务板每个动作 13 次逻辑调用，包含派发、两个 worker 自评及执行；单 Agent fixture 每个动作 1 次。没有官方子目标标注，progress_rate 为 null；没有真实 token 用量，tokens 为 null。

## 工程检查

- `npm run check`：43 项测试通过，包含任务板权限、依赖、预算以及 AgentBoard JSON bridge；类型检查和构建成功。
- Python unittest：3 项通过，覆盖 reset/update/run、总调用预算、失败记录和接口异常。
- `npm run demo` 与 `npm run demo:blackboard`：均成功。
- 核对 4 份 trajectory：8 个动作都实际进入官方环境，调用计量与 summary 一致。
- manifest.json SHA-256 校验通过。

## 结果文件

原始目录：`runs/agentboard-smoke-20261107/`，包含 manifest.json、manifest.sha256、summary.json、逐题 trajectory.json，以及逐动作原生事件、配置、报告和任务板快照。运行结果目录被 Git 忽略，避免无意上传任务内容。复现命令见 docs/agentboard.md。

## 待完成的能力评测

本机缺少 UST_API_KEY、UST_BASE_URL、UST_MODEL，且没有 ~/NLP/.env，因此尚未执行真实模型能力测评。需要用户在本地配置这些值后运行 UST 子集；正式研究结论还需要官方子目标标注、更充分题量/重复及合适任务域。当前不报告协作收益、模型能力排名或完整 AgentBoard 分数。

代码在 feature/soleil/blackboard 的未提交工作区；本报告对应版本可通过原始 manifest 的源文件哈希定位。新增本报告本身不回写或替换运行前 manifest。
