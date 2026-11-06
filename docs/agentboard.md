# AgentBoard 接入与评测边界

接入官方 hkust-nlp/AgentBoard，固定 commit `bb7255e2daf1989069a186dad9e53f70680961db`。适配采用其自定义 Agent 的 reset/update/run/from_config 接口，将整个 TypeScript 共享任务板系统视为一个环境行动方。当前仅接入官方 BabyAI 环境的局部任务，不是九类任务的全量 benchmark，也未向 W&B 或排行榜上传。

## 已实现路径

Python 环境观察 → PiBlackboardAgent → TypeScript JSON bridge → 原生 runExperiment/PiRuntime → 派发、worker 投标及认领 → 单步 JSON action → 官方 BabyAI.step → 环境反馈。单 Agent 对照通过相同 bridge、模型配置、环境指令、历史和总调用预算执行。每个环境步骤新建任务板，episode 的观察/动作历史由适配器传入。它评测的是这种明确的按步骤适配方式，不证明跨步骤持久任务板或独立 Agent 记忆已经实现。

原始任务板与原始单 Agent 演示保持不变。离线评测专用 fixture 固定返回 `check available actions`，会实际调用 Pi 工具和官方环境，却不尝试解决任务。mock 的成功率不可用于比较系统能力。

## 安装和复现

在 NLP 仓库根目录运行。`uv` 已在本机安装，Python 依赖仅装入独立环境。

```sh
git clone https://github.com/hkust-nlp/AgentBoard.git .cache/AgentBoard
git -C .cache/AgentBoard checkout bb7255e2daf1989069a186dad9e53f70680961db
uv venv --python /usr/bin/python3 .cache/agentboard-venv
uv pip install --python .cache/agentboard-venv/bin/python -r evaluation/agentboard/requirements.txt
```

脚本直接加载官方环境源码，不修改上游，不安装无关的 Linux/GPU 环境依赖。使用 numpy 1.26.4 避免旧 Gym 与 numpy 2 的兼容问题。本次运行的全部依赖版本和环境源码哈希记录在 manifest 中。

离线冒烟（2 个种子 × 2 个系统 × 最多 2 步）：

```sh
.cache/agentboard-venv/bin/python evaluation/agentboard/run.py \
  --agentboard-root .cache/AgentBoard --provider mock --system both \
  --level 1 --seeds 1234 1235 --max-steps 2 --max-model-calls 60
```

真实模型探索性小样本：先在本地 `.env` 配置 UST_API_KEY、UST_BASE_URL、UST_MODEL。不要将密钥提交到仓库。然后运行：

```sh
.cache/agentboard-venv/bin/python evaluation/agentboard/run.py \
  --agentboard-root .cache/AgentBoard --provider ust --system both \
  --level 1 --seeds 1234 1235 --max-steps 10 --max-model-calls 200
```

真实调用需要网关支持原平台流式工具调用。当前没有真实模型凭据，因此没有运行上述真实模型命令。它不是已经完成的能力测评。

## 判分和产物

使用官方环境的终止状态判断任务成功，用 action_is_valid 记录 grounding accuracy。成功率分母包括所有尝试，不剔除失败。每道任务记录总耗时、环境步数、全部派发/投标/执行的逻辑模型调用数和工具调用数。不能取得 token 计量时填 null，不把 mock 的零计量当作真实零成本。

没有官方子目标标注时 progress_rate 为 null，不用原始 reward 冒充官方进度率。可通过 `--labels /path/to/data/babyai/test.jsonl` 接入官方数据；当前标注索引映射仅验证/支持第 1 关、种子 1234..1237，与官方 EvalBabyAI 的排序一致。完整数据集需从官方 README 链接另行获取。

每次运行在 runs 下创建新目录，含 manifest.json（代码/依赖/环境/提示词哈希和预算）、manifest.sha256、summary.json，以及每题 trajectory.json。每个动作还有原生 config.json/tasks.json/report.json/events.jsonl 和可用的 board.json。运行信息保留 dirty 工作区状态；同任务两系统交错运行。所有日志保留在本机。

测试：`npm run check` 自动包含 JSON bridge 测试；Python 接口测试可运行：

```sh
PYTHONPATH=.cache/AgentBoard/agentboard:evaluation/agentboard \
  .cache/agentboard-venv/bin/python -m unittest discover -s evaluation/agentboard -p 'test_*.py'
```

AgentBoard 测试的是环境任务表现，不能据此确认搜索、编程、独立记忆、人类确认等 MVP 功能已经齐全。正式结论仍需真实模型、适配任务域、更充分的题量/重复与保留集，并使用官方标注。
