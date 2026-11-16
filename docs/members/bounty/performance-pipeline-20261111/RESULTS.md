# 真实运行结果：服务探测完成，开发比较因计量边界停止

2026-11-11，Asia/Hong_Kong。用户已明确批准完整1812档；原文及上下文已从实际对话读取，保存于`runs/performance-pipeline-20261111/authorization-evidence.json`，独立批准记录为`received-authorization-full-v1.json`。没有修改原机器计划的authorized:false，也没有转入旧余额。

**当前结论是“尚未取得完整性能证据”，不是“三人无效”。保守默认S。**

| 阶段 | 实际执行 | 结果与边界 |
| --- | --- | --- |
| G | 12配置、36请求，全部输出合法且usage完整 | width2/串行加速中位1.569，3/4区组更快；width3额外中位比0.917，选width2 |
| D | 首题S/fixed/DAG三根，余15根not_run | S1/1通过；两三人候选均0/1，不能外推到六题开发集 |
| DR | 0/12 | D未完整且计量停止优先；没有修订/重跑 |
| A | 0/4 | 未进入，不声称检验了第三角色价值 |
| C | 0/24 | 没有冻结确认结果或完整质量检验 |
| M | 0/16 | 历史触发规则检索的真实迁移表现未测，不称学会新技能 |

DAG triage的一次请求`fetch failed`且无usage，触发原`metering_unavailable`规则。控制器正常保存停止凭据并退出。64次逻辑调用、64次HTTP尝试；63次usage可用，1次未知。已知input312451/output35647/total348098 token是下界，不是精确金额。主线累计执行394.075秒，M0；未花的额度不能挪给新课程样例。

首题S耗时59.871秒、6调用、81193 token；fixed135.801秒、15调用、171161 token；DAG86.473秒、7调用、至少85086 token（其中一次usage缺失）。fixed两worker实际交付、峰值2，但Root截断失败；DAG规划4096输出截断后没有启动worker，不能改名S或移出三人分母。三次length输出主要为reasoning通道，字符数不当token数；没有确认服务端thinking控制。

fixed规划与triage另有调用/输出上限失败；final+triage占全根约63.6%，Owner与worker有重复读取。S及候选都曾把不允许的markdown字段传给prepare_final；S恢复，DAG达到工具恢复上限。局部优化线索存在，但在本次服务/计量停止边界下不强行跑DR。没有修改已测源码后冒充原结果。

详细逐题、相位、重复读取、错误和所有未运行项：

- `runs/performance-pipeline-20261111/live-full-v1/final-report-v1.md`
- `runs/performance-pipeline-20261111/live-full-v1/final-report-v1.json`
- `runs/performance-pipeline-20261111/live-full-v1/runtime-diagnostics-v1.json`
- `runs/performance-pipeline-20261111/live-full-v1/development-review.md`

请求固定e7标识，服务返回e10标签，差异保留；不能从标签确定物理模型修订。旧R1/P不覆盖或重评。原源码快照仍在批准计划旁。

实验停止后新增独立`course-natural-v2`：自然语言+本地文件输入，Owner自行生成工作清单，复用两worker、预算、来源、私有文件、通信与QuickJS。两个明确标注的mock案例真实落盘，代码用另七个验收输入执行通过，宿主访问拒绝。它不是HKGAI的高层自主能力成绩，也不使用原1812额度，详见`../course-natural-v2.md`。
