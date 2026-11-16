# 固定多 Agent：第二轮实现、结果与课程验收

2026-11-16，Zirui Huang 的成员工作。当前交付包含固定三辩手策略、课程自然语言入口、真实成员委派与产物校验，以及研究结果摘要。C1/C2/C3 及组合已经实验检验，尚未证明稳定优于强单人或原生对照；H_J 是保留的多 Agent 控制版本。

## 仓库代码入口

- [固定三辩手策略](../../../../src/strategies/bounty/evidence-debate/strategy.ts)：独立一轮、读取首轮快照后交流一轮、最终裁判；每题固定参与。
- [课程入口](../../../../src/strategies/bounty/course-natural/entry.ts)：共享 Pi runtime、自然需求分解、三角色工作、工具产物与根交付。
- [课程 CLI](../../../../examples/course-natural.ts) 与 [课程用例](../../../../examples/course-natural/)：支持单人／团队、冻结角色记忆、模拟澄清和独立运行计划。
- [成员流水线](../../../../src/strategies/bounty/performance-pipeline/)：调度、作用域资源、消息、隔离记忆、委派、证据包和请求账本。
- [离线辩论示例](../../../../examples/evidence-debate.ts)、[课程回归](../../../../tests/course-natural.test.ts)。QA 的 C2/C3 因子实验位于本地独立 Python 研究目录，不能声称本仓库 Pi 示例已经复现全部 QA 方法。

## 冻结研究结果

开发为58道分层题×3次；新保留集为MMLU-Pro140题＋HotpotQA140题，各2次、12组，共6,720条预测。没有候选通过开发采用门槛。保留集结果如下，分数包含未完成造成的零分。

| 方法 | MMLU准确率 | Hotpot答案F1 |
| --- | ---: | ---: |
| S1 | 91.79% | 82.64% |
| S7 | 87.50% | 82.32% |
| E6 | 88.21% | 80.28% |
| N_J | 84.29% | 80.66% |
| H_J | 83.93% | 80.01% |
| C3 | 83.21% | 79.51% |
| C2_FIXED | 83.21% | 80.24% |
| C3_C2_FIXED | 83.93% | 79.30% |
| F0_HJ_FIXED | 87.14% | 82.19% |

C3+C2 相对H_J的两项差异区间均跨零。H_J对S1的MMLU／Hotpot差值为−7.86／−2.63个百分点。结果反映整套方法的实际交付可靠性，不能将所有差距解释成纯推理能力差异。

[机器可读摘要](results-summary.json) 分列每组completed、failed、skipped和严格根未完成数。例如MMLU的C2_FIXED为253完成、27依赖跳过，直接请求失败为0；不能把“failed=0”写成全部280次均完成。Hotpot还需区分有答案与证据／结构合格。此摘要补足展示口径，不改变封存预测或官方分。

正式评测23,141次请求、46,038,502个已知token、327次用量未知；开发8,107次请求、15,573,941个已知token、53次用量未知。重复生成不计为新题，未知用量不计为0。

## 课程验收与范围

18个独立任务各重复两次：单人29/36通过，团队control20/36通过，配对差−25.0个百分点，95%区间[−36.1,−11.1]。六题记忆子集的static、learned、feedback与控制比较均未显示稳定收益。含记忆对照共108个验收单元，1,315次请求、7,180,365个已知token、26次用量未知。

独立V7探针在同一真实运行中完成委派、同伴证据回传、请求方续作与合格根交付，两份文件的结论和证据哈希经独立核对。V7使用24次请求、137,527 token；它是单题功能证据，不改变原18题矩阵成绩。初始分工的显式双向改派未观察到；HITL回复为冻结脚本，真人和教师闭集仍待外部验收。

## 运行与验证

在仓库根目录，使用Node22或24和锁定依赖：

```sh
npm ci --ignore-scripts
npm run check
npm run demo
npm run example:member
node --import tsx examples/evidence-debate.ts
```

课程离线用例使用新输出目录：

```sh
node --import tsx examples/course-natural.ts plan --mock --input examples/course-natural/maintenance.json --out runs/course-repro-plan
node --import tsx examples/course-natural.ts run --plan runs/course-repro-plan/plan.json --out runs/course-repro-run
```

这些命令是离线工程验证。真实学校请求使用现有保护配置及绑定范围的运行计划；凭据不进入Git。当前提交前检查结果记录在提交说明，本地服务模拟需要回环端口／IPC权限。

## 研究工件与执行计划

[第二轮goal快照](goal-round2-handoff.tar.gz) 保存原执行包的文献、候选、协议、提示、配置和离线辅助工具，解包后为goal目录。它是原工作区交接快照，内部绝对路径及相邻实验目录依赖按原布局记录；不是在本仓库任意路径直接执行的独立benchmark安装包。

完整研究runner、原始响应、数据和封存结果仍在原工作区的 `upstream-experiments/evidence-debate-round2-20261115/`。本提交提供代码接入、摘要及[来源哈希](provenance.json)，没有把数GB原始模型日志、服务授权记录或学校凭据上传到Git。要复核完整研究使用原封存工件；不能仅凭本摘要重新声称完成了实验。

公共层变化仅增加可选并发／资源作用域、根收尾预留及HTTP遥测；默认串行、固定Pi依赖和事件外层版本保持原有约定。课程与成员模块复用这些实际能力。
