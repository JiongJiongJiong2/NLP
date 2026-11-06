# G1 新输出额度诊断：待授权

原 G1 于 A2 因新布局执行失败停止，已封存、评分和分析；[真实结果](foundation-repair-g1-results-2026-11-06.md)保留两次 length 失败。本文准备新的六单元诊断，**只把单次决策输出上限从 1024 提高至 4096**。代码输出仍为 8192，决策阶段仍为 30 秒；不保证提高输出上限就能完成模型决策。

新机器计划目录为 `runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06`。生成前先提交并保持干净工作区；实际源码 commit 与计划 SHA256 以目录中 plan.json 和 plan.json.sha256 为准。输入仍由原封存历史材料自动提取，不改变题包、公开样例、评分期望或候选。新 plan schema 为 v4，显式冻结 decisionOutputTokens=4096 及每个 A 单元的输出上限；原 v3 默认仍为 1024。

| 单元 | 材料 | 新调用上限 | 输出 token/次 | 阶段时限 |
| --- | --- | ---: | ---: | --- |
| A1 | 旧 8，mixed | 1 | 4096 | 30 秒 |
| A2 | 旧 8，bound | 1 | 4096 | 30 秒 |
| A3 | 旧 11，bound | 1 | 4096 | 30 秒 |
| A4 | 旧 11，mixed | 1 | 4096 | 30 秒 |
| B1 | 原始 Patch，single | 32 | 8192 | 根 600 秒 |
| B2 | 原 23 认领点，helper + 整合 | 12 + 1 | 8192 / 4096 | 180 / 30 秒，受根剩余时限限制 |

本新计划最多 **49 次新增逻辑调用和 HTTP 尝试**，不是原计划的续跑。与已花费的 2 次合计，两个计划的总真实调用上限为 51 次。原计划剩余 47 次不自动转移。各阶段输出上限的保守总和为 380928 tokens，不含输入 token，亦不是预计消耗或费用报价。全系统根预算、B2 前缀消耗、无重试、方法定义、工具、模型参数和停止规则沿用[原 G1 计划](foundation-repair-g1-plan-2026-11-05.md)。

修改仅涉及 evaluation 的可选参数，不改变公共 TaskResult、事件 schemaVersion=1、工具/凭据验证、Pi 版本或锁文件。`runFoundation({decisionTokens})` 的旧调用方省略参数时保持 1024。CLI 的 `--decision-tokens` 只能配 action=plan，run/resume 不能临时覆写冻结上限。新 plan 验证要求顶层值、profile 与展开矩阵一致。

## 可复现命令

以下命令在仓库根目录使用 Node 22/24。前两条不读真实密钥、不发模型请求；plan 独占创建新目录，重复目录会拒绝，不要覆盖已有原计划。

```sh
npm run evaluation:foundation-repair -- --action plan --config configs/bounty/foundation-repair.json --out runs/foundation-repair-plans --id foundation-repair-g1-4096-2026-11-06 --decision-tokens 4096
npm run evaluation:foundation-repair -- --action dry-run --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06
```

真实 run/resume 会读取环境或忽略的 .env，执行前必须获得用户对新 SHA256 和新增 49 次上限的明确授权。实际执行时 `AUTHORIZED_NEW_PLAN_SHA256` 须替换为用户确认的新计划完整哈希，不能沿用旧 ed7fb… 授权。

```sh
npm run evaluation:foundation-repair -- --action run --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06 --live-opt-in AUTHORIZED_NEW_PLAN_SHA256
```

A 组正常完成后固定等待人工复核，逐项提供 A2/A3 的 owner/候选哈希、语法与实际服务诊断、完整决策及 reason、output.json 路径和 SHA256。只有用户实际判断后才保存 reviewer=human 的 human-a-review-input.json。发现旧语法误归因则以真实判断提交停止，不进入 B。其他自动停止、崩溃与取消也不允许删除 started 标记或从原计划偷取余额重放。

```sh
npm run evaluation:foundation-repair -- --action resume --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06 --live-opt-in AUTHORIZED_NEW_PLAN_SHA256 --a-review runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06/human-a-review-input.json
# 只有全部结束或明确停止后评分；不调用模型
npm run evaluation:foundation-repair -- --action score --config configs/bounty/foundation-repair.json --plan runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06
python3 evaluation/analysis/summarize-foundation.py --repair-plan runs/foundation-repair-plans/foundation-repair-g1-4096-2026-11-06
```

新计划仍不授权 G2，不修改三方法默认决策额度，也不根据低分增加样本。若后续 G2 需要更改决策上限，须在其 master plan 中统一三方法的条件并明确列出这项偏离原任务书的调整。
