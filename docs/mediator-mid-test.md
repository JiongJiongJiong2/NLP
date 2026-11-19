# 期中测试的 Mediator 委员会

日常命令继续使用 `--adapter examples/scenario-mediator.ts`。新会话的 `adapterId` 为 `mid-test-mediation-committee-v1-1-r2`。该入口直接调用原来的 `createCommitteeStrategy`，每个阶段重新开始讨论，前一阶段的交付文件仍可使用。

老师指定的负责人担任 Mediator，另外三个角色最多讨论三轮。首轮分别陈述立场，后续轮次能看到公开讨论。Mediator 在轮次之间可以旁听，或选择澄清、总结、重述、折中、促成共识。只有三个角色在同一轮逐字接受同一候选方案，且全部没有异议，才记录 `consensus`。达到轮数上限时按实际投票记录结果。

期中适配把调解提示中的关注点换为当前题目的角色和约束。在原来的最后一次负责人发言中，允许使用场景工具保存作品或询问请求者，同时仍需如实提交委员会纪要。两阶段共用 30 次模型调用额度，每阶段最多 15 次。每阶段最多请原成员补一次缺失的提案，并逐项核对补充前后的表态和异议。系统为最终文字纪要预留一次调用，会话最多派发 28 个角色任务。

在 `events.jsonl` 中可按 `member.mediator.position`、`member.mediator.observation` 和 `member.mediator.outcome` 查看立场、是否介入、候选方案和最终结果。质量仍由独立评审判断。历史交付流程 v6 的单独入口为 `examples/scenario-mediator-delivery-v6.ts`，早期两轮版本为 `examples/scenario-mediator-v3.ts`。

负责人可直接提交纪要，或用反引号点名本阶段新写或修改的纪要文件。平台核对首行与真实投票结果。缺少可用纪要时，请原负责人根据原讨论补写一次。软件第二项还需有新增或更新的 HTML 或 JavaScript 文件，这项检查只证明实现文件有变化。
