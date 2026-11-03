# 五题最小闭环验收：2026-11-04

时区：Asia/Hong_Kong。记录类型：离线工程验证。没有学校 API 配置，没有真实模型能力比较；脚本化参考修复不能用于支持合作收益或准确率提升。

## 代码与可复现条件

分支 codex/bounty-v1。远端 develop 复核为 6f5b948ea2c9edee2d18037a3e3e3f94124b3057。

- 公共服务独立提交：45e51a6（QuickJS 执行、私有工作区、产物桥、可取消/等待、离线传输测试接口）。
- 个人闭环提交：41d2352a07fc7cb774a2d2810b93e6494a796a55（任务包、评分、fixed、typed ledger、普通悬赏、集成入口）。
- 最终运行来自上述个人提交的干净工作区；逐题 manifest 均记录 dirty=false、源码哈希及运行前评分器版本。
- Node v22.23.4，Pi 两个包保持 0.57.1，新增 quickjs-emscripten 固定 0.31.0。
- package-lock.json SHA-256：78bbe28e47f96cb15a1ee0c48dac848a1feb6337c7a1595d81175ad2c8261e04。

本机系统 Node 20 未更改；复跑可先设置 PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH，临时目录清理后另行准备 Node 22/24。

```sh
npm run evaluation:run -- --track code --method all --fixture --out runs/2026-11-04
npm run evaluation:score -- --matrix runs/2026-11-04/matrix-e8348593-04eb-4579-a617-2c23ad23c05b
```

第二条使用本次实际目录。再次运行第一条会生成新的 UUID 目录，评分时应使用新的 Frozen matrix 路径。

## 五题与验收

题目是保序文本去重、用户不同日期统计、半开区间合并、带引号 CSV、拓扑排序。输入均有错误种子、只读公开样例与评测侧隐藏用例。每个方法面对相同题包哈希；每题 32 次逻辑调用、180 秒、相同公共检查和代码权限。single 可在根执行中使用全部 32 次，协作短轮上限 6 次，累计受同一根预算限制。题内交错并轮换方法顺序，单次开发重复。

候选在无宿主桥的 QuickJS guest 中执行。输出和所有公开产物冻结、关闭并等待执行结束后，独立进程才加载隐藏测试。评分检查代码产物，不使用 Agent 自报完成或 runner success 作为正确性。

## 正向工程矩阵

manifest.kind=scripted-tool-fixture。参考修复通过真实 Pi 工具循环写文件、公开检查、交接，最终代码真实通过公开及隐藏测试。表中的耗时仅描述此次离线工程运行，不代表真实模型速度。

| 方法 | 独立验收 | 五题总耗时 ms | 五题逻辑调用 |
| --- | --- | --- | --- |
| single | 5/5 | 287.506 | 25 |
| fixed | 5/5 | 806.373 | 90 |
| bounty | 5/5 | 805.735 | 90 |

[原始比较 JSON](../../../runs/2026-11-04/matrix-e8348593-04eb-4579-a617-2c23ad23c05b/comparison-2ddc2af7-c74e-4918-a92c-ff8f064353d8.json)。每题都有独立 manifest、report、usage、events、最终产物与 grader 输出；目录不随 Git 提交，仍保留在本地 runs/。

## 负向工程矩阵

不使用 --fixture，只保留默认 mock 和原始错误代码。三种方法的 runtime 都能返回文本，但最终代码全部未通过独立验收。

| 方法 | 独立验收 | 五题总耗时 ms | 五题逻辑调用 |
| --- | --- | --- | --- |
| single | 0/5 | 100.576 | 10 |
| fixed | 0/5 | 106.961 | 40 |
| bounty | 0/5 | 95.734 | 20 |

[负向比较 JSON](../../../runs/2026-11-04-negative/matrix-66fad448-52a2-4950-b123-54a31d81e782/comparison-56d0aaa9-be8d-4d9c-ad58-d186ea7c1d16.json)。这验证“执行完成”与“修复正确”确实分离。测试还覆盖通过公开样例但过拟合的产物：公开信用可被结算，最终隐藏验收仍失败，隐藏答案不会用于在线发奖或修复。

## 第一题的悬赏轨迹

[去重题完整 events.jsonl](../../../runs/2026-11-04/matrix-e8348593-04eb-4579-a617-2c23ad23c05b/local-bounty-ceb67eeb-ece5-4507-9209-e33d964d3132/code-dedup-01-bounty-ec8ce753-1007-4f4a-95de-236c2610f854/events.jsonl)。

1. A 读取私有 candidate.js，公开检查发现错误，post_bounty 入队并结束工作轮。
2. B、C 分别 bid，提交具体计划；调度器按固定顺序选择 B 并建立租约。
3. B 修改自己的文件，经 run_public 后 submit_bounty；提交只进入 submitted，不能自行结算。
4. 程序验证器对不可变候选重跑原公开样例，验证哈希及原目标后结算一个积分，导入 A。
5. A 检查并发布最终候选，通过真实根 runtime 返回结果；关闭工作区、冻结全部公开快照和最终产物。
6. 独立评分进程验证 completion seal 与版本，最后执行隐藏测试。

fixed 对应 A 规划、B 实现、C 复核、A 汇总；所有中间调用和工具都保留并计入整题。无效交付不会结算或覆盖 owner，owner 仍可正常纠错。没有反证合同或演化策略。

## 检查与后续

- npm run check：72/72 测试、两套类型检查、构建全部通过。
- 公共服务提交单独归档、排除成员代码后 npm run check：39/39 测试和构建通过。
- npm run demo 与 npm run example:member：既有离线入口通过。
- 文件越权、跨身份、符号链接、公开样例修改、guest 宿主访问、循环/内存、取消等待、冻结后修改、未知用量、预算耗尽均有验证。
- 未推送、创建远端 PR、调用学校模型或引入外部 benchmark。原始失败和开发运行保留。

当前可交付的是能执行、能交接、能拒绝错误代码的工程闭环。下一步先在本地 .env 配置学校允许的 DeepSeek/HKGAI，doctor 后做最小工具冒烟，再用 code-ust.example.json 不带 --fixture 重跑相同五题。学校实际模型/协议/usage 仍 pending；在这两组真实结果取得前不进入反证和演化。完整使用方法见 [README](README.md)。
