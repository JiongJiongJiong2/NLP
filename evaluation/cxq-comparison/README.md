# CXQ 期中测试对照

在仓库根目录运行下列命令。两个输入目录分别放该条件下的所有尝试，可以包含场景子目录。脚本只读取 CXQ 原生运行记录，不发起模型调用。

逐题核对课程要求、真实工具操作与待验收项时，参照[六道原题的证据核对表](evidence-rubric.md)。

复现个人 DeepSeek 推理组时，在同一工作树中使用相同的官方端点和模型配置。两次执行分别使用全新输出目录。以下以单个场景为例，将 `--scenario` 分别设为 1、2、3 可运行全部场景。`COURSE_DATA` 指向包含三个场景子目录的教师数据目录。

```sh
node --env-file=.env --import tsx evaluation/mid-test/run.ts --provider ust --test-dir COURSE_DATA --scenario 1 --max-model-calls 150 --worker-timeout-ms 600000 --stream-idle-ms 0 --deepseek-thinking --output runs/deepseek/baseline
node --env-file=.env --import tsx evaluation/mid-test/run.ts --provider ust --test-dir COURSE_DATA --scenario 1 --max-model-calls 150 --worker-timeout-ms 600000 --stream-idle-ms 0 --deepseek-thinking --fusion --output runs/deepseek/fusion
```

```sh
node evaluation/cxq-comparison/measure.mjs --baseline runs/cxq-fusion-20261123/baseline --fusion runs/cxq-fusion-20261123/fusion --out runs/cxq-fusion-20261123/comparison
node --test evaluation/cxq-comparison/measure.test.mjs
```

可选参数 `--baseline-revision` 和 `--fusion-revision` 接受实际用于运行的提交标识。脚本将它们原样记入 JSON，原始运行文件另有 SHA-256。每次尝试都有独立 runId。重复输入同一 runId 会报错。场景、角色、原题文件哈希、根任务（含日期与依赖）、模型、服务端点指纹、温度、上下文和预算等设置均依据 config.json 和 tasks.json 检查。不同来源、预算、单题续跑、样本数不等或离线 mock 都不会生成直接差值。网络状况、运行次序、模型随机性和工具实际取得的网页内容仍可影响结果。

comparison.md 逐一列出每次运行、每题和每个角色。worker-times.svg 绘出各角色两题累计秒数。workers.csv 可按场景、试次、任务和角色汇总。comparison.json 保存原始运行目录的相对路径、文件哈希、调用和工具结束事件序号、可用的 web/浏览器/计算/审阅凭据索引。完整场景总时间使用 report.elapsedMs。每题使用预算分区到下一分区或运行结束的钟表时间。缺少分区的跳过题没有阶段钟表时间。角色计时以实际 task.started 到 task.completed、task.failed 或 task.skipped 为准，同角色多次调用均保留，重叠时间取并集。未完成调用仅计到最后一条事件，使用 openInvocations 标识。调度前发生的拒绝或跳过记录原因且不产生工作时长。

CSV 的 stageOutsideInvocationsMs 是阶段内所有角色都未执行的毫秒数。modelClosedMs 是已配对的模型调用钟表时间，包含服务响应与流式输出，本身已经包含在角色时间内。firstProgressMs 是有记录的模型调用从发起到首次有进度的累计毫秒数，firstProgressSamples 是对应样本数。模型超时、未结束调用和重试均单列。原始 Pi 仅记录工具名、角色、任务和 isError。静态检查与网页来源的具体结果须回查 research.jsonl，浏览器、计算、结构化审阅回查 events.jsonl 的相应 receipt。系统提交、动作是否真实执行、产物质量需分别解读。
