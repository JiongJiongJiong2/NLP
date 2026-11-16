> 当前状态更新：原计划已获批准并执行64次学校请求，G完成、D3/18后计量停止。不要重放已有ID。原冻结源码快照在plan-full.json.snapshot；之后新增独立课程v2和package命令，当前工作树不冒充原sourceHash。只读score/report仍可用于原产物。课程新入口见[course-natural-v2](../course-natural-v2.md)。

# 当前可复现入口

工作根：`/Users/somers/Documents/ChatGPT/NLP-course project/NLP`。Node22/24；本机已验证的Node位于 `/private/tmp/nlp-bounty-toolchain/node_modules/.bin`。Pi两个包固定0.57.1，依赖版本锁定；新增命令记录在package.json。

```sh
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-pipeline
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH node --import tsx --test tests/performance-pipeline.test.ts tests/core.test.ts tests/performance-resources.test.ts tests/performance-concurrency-sse.test.ts
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run check
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo
```

首命令在 `runs/performance-pipeline-20261111/offline/demo-*/` 新建目录，每种任务结构与方法单独保存 output.json、answer.md、persisted.json、trace/events.jsonl 和角色state。不能用这些脚本时长比较方法性能。第二条含随机127.0.0.1监听，需环境允许本地SSE；tsx CLI还使用本地IPC。系统审批与付费授权是两件事，所有这些命令保持离线。

已取得的第一份15案例目录：`runs/performance-pipeline-20261111/offline/demo-OpEcHw`，反映当时源码；之后源码有工程更新，新的调用产生新目录，不覆盖该记录。最终最新验证位置由 progress.json 记录。

已有受新授权与冻结校验保护的真实批次入口；尚无新付费授权，因此不要启动学校调用，也不要求重跑历史实验。

过程记忆接线演示（离线、非M成绩）：

```sh
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-memory
```

结果新建于runs/performance-pipeline-20261111/memory-demo/demo-*，含frozen-memory.json、三根实际output/trace/state与summary.json。M的4history+12transfer真实批次尚未获授权。

课程交互与工具功能验证：

```sh
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-chat -- demo
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-tools
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-tools -- --network
```

前两条离线；最后一条额外最多两次官方RFC GET、零模型请求。带`--interactive`的chat demo才读取实际stdin回答；默认回答是明确标注的脚本。外部GitHub push禁用。

机器计划草案入口（新out路径，独占创建；当前未完成live executor，不能获准发送学校请求）：

```sh
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run evaluation:performance-pipeline -- plan --out runs/performance-pipeline-20261111/plan-review-draft.json
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run evaluation:performance-pipeline -- dry-run --plan runs/performance-pipeline-20261111/plan-review-draft.json
```

plan/dry-run不加载.env、不生成API请求。源码/数据变动后旧draft失效，不覆盖原记录；实现收尾后另建最终审核计划，不能把草案当付费授权。

### 独立批次演示（纯离线）

```sh
PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH npm run demo:performance-batch
```

每次在 `runs/performance-pipeline-20261111/batch-demo/demo-*` 创建新目录，保留公开 spec、synthetic gold、独占 journal、三个真实脚本根结果、根 seal、批次 terminal SHA256 与 `report.json`。执行子进程在模块加载前设置 `NLP_PERFORMANCE_EXECUTION=1`，评分子进程只在 terminal 清单存在后启动；两者均加载离线网络 guard。子进程 worker 当前明确只接受 mock fixture，不开放 live 调用。脚本结果与速度不用于证明模型或三人性能。

单独评分一个已封存批次（out 必须是新路径）：

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline-batch-score.ts \
  --index /absolute/demo/batch/batch-terminal.json \
  --gold-map /absolute/demo/gold-map.json --out /absolute/demo/review-new.json
```

重复执行已有 public spec 会被独占输出或 attempt journal 拒绝，不是恢复已开始的付费根。中断后的调用债务不会退款；后续 live 控制器的恢复与阶段转换仍待接线。

阶段控制器合成演示（每次新目录，正向场景故意使 S 非法）：

```sh
node --import tsx examples/performance-pipeline-controller.ts --positive
node --import tsx examples/performance-pipeline-controller.ts --no-memory
```

新命令 `evaluation/performance-pipeline.ts run` 已接入控制器，但学校调用必须同时有 `--plan`、`--directory` 和实际取得的新 `--authorization`。不要自行编造批准文件。fixture plan 只能显式以 `--fixture` 运行，不构成付费授权。`report --plan ... --directory ... --out 新文件` 是纯离线汇总，保留全部条件性计划项、未运行原因、实际计量覆盖和原始 journal 债务。

异常进程收尾（纯离线，无需新增付费调用）：

```sh
node --import tsx evaluation/performance-pipeline.ts recover --plan /absolute/plan.json --directory /absolute/controller
```

若 worker 仍活着，会返回已验证的 PID；不要把观察超时当成进程已结束。已停止的 worker 可生成一次独占恢复凭据，原输出与债务不变。之后用原 `run` 命令恢复评分；中断批次不会被重新运行。若源码已变化导致原 `run` 冻结检查失败，仍可使用 `report` 查阅封存状态与未运行原因，不能为绕过检查修改旧计划。

完整本地 HTTP/SSE 控制器演示（启动临时 loopback 服务，完成后自动关闭）：

```sh
npm run demo:performance-controller -- --positive --sse
```

产物内 `localHttp` 是真实本地 HTTP 数，`schoolHttp=0`。S 的非法输出、合成来源和 usage 都是脚本 fixture；不得用于论文性能或学校服务容量结论。

主入口已实现 plan、dry-run、run、score、recover、report。离线评分与汇总命令（out须新路径）：

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline.ts score --plan /absolute/plan.json --directory /absolute/controller
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline.ts report --plan /absolute/plan.json --directory /absolute/controller --out /absolute/report-new.json
```

真实run必须附实际取得的新授权：`--authorization /absolute/received-authorization.json`。该文件保存用户真实明确批准的原文和范围，不能从设计建议或历史余额生成。DR先以`--review-development`完成D后本地核查，再在原授权覆盖时带唯一`--revision`记录复测；其他阶段按条件连续运行。

本轮实际只读复现（不发送学校请求，out必须新路径）：

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline.ts score --plan runs/performance-pipeline-20261111/approval-package-v1/plan-full.json --directory runs/performance-pipeline-20261111/live-full-v1
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline.ts report --plan runs/performance-pipeline-20261111/approval-package-v1/plan-full.json --directory runs/performance-pipeline-20261111/live-full-v1 --out runs/performance-pipeline-20261111/live-full-v1/report-recheck-new.json
```

原run命令及--review-development在live-preflight与controller日志中保留，不在复现时再次发送。模型原请求/服务返回标签不同和未知usage详见真实final-report-v1.md。
