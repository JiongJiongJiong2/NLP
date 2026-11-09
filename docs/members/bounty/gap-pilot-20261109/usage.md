# 运行、审核与课程演示

使用Node24.22.1、锁定Pi0.57.1，在NLP仓库根执行。默认CLI/demo保持离线单Agent；没有新额度前不能执行run-live。当前新ID仅准备计划，不续跑旧D/E或smoke。所有真实调用须同一冻结commit和清单哈希，`.env`仅在新授权和排他started检查之后加载。

## 离线复核与演示

```sh
export PATH="/Users/somers/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
NODE_OPTIONS='--import=./evaluation/analysis/offline-network-guard.mjs' npm run check
NODE_OPTIONS='--import=./evaluation/analysis/offline-network-guard.mjs' npm run demo
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action plan-fixture --id YOUR_NEW_DEMO_ID
# BUNDLE替换成刚生成的authorization-bundle.json，每个ID只能执行一次。
TEXT_EVIDENCE_FORBID_SCORER_IMPORT=1 node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action run-fixture --bundle BUNDLE --stage P
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action review-fixture --bundle BUNDLE --stage P
# mixed夹具故意制造C的错误/较慢模式让资金门槛通过，不能作为效果；Q因synthetic-zero缺真实token及拒单而STOP。
TEXT_EVIDENCE_FORBID_SCORER_IMPORT=1 node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action run-fixture --bundle BUNDLE --stage Q
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action review-fixture --bundle BUNDLE --stage Q
```

演示新ID可选`--variant reinterpretation`、`direct`、`continue-first`、`no-decision`、`decline`、`negative`、`wrong`，只改变合成输入/流。reinterpretation展示已读原文但typed unknown的必要解释，必须配对合法C错/V对才核验，不能假称先前owner已错；direct展示没有helper照样完成，continue-first展示自研后在同一4调用总前缀内继续至自然完成，no-decision展示无结构化决定时C继续而不补派单，decline展示签名拒绝后owner自行完成。它们的P门槛应STOP，不启动Q。自动语义review仅允许fixture=true，live拒绝；夹具C延时10ms/turn是刻意测试分支，绝不是成本估计。

持久演示输出在`runs/gap-pilot-20261109/`内最终demo ID，封存目录/哈希由审核包登记。先看P的checkpoint-selection和trigger-review（4题分母），再看blind-answer-review与grading，最后看V的private-session正式request/delivery/refusal与owner response，核对summary实际账和配对虚拟账。重放已封存attempt不联网：

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence.ts --action replay --directory ATTEMPT
```

真实本地SSE测试包括新pilot协议的Bearer原文、server收到body逐字比对、phase/wire哈希、签名来源链，以及HTTP404/SSE error首次明确信号后零后续请求。新protocol的R/V输入、工具、工作顺序/调用等价测试排除actor/nonce/时钟差。mock演示与本地SSE都不是HKGAI自主协作收益证据。

## 新计划与授权

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action plan-live --id gp3-frozen-20261109-r4
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/gap-pilot.ts --action dry-run --bundle BUNDLE
```

clean commit和全部数据/模型/prompt/规则/评分哈希固定后，一次提交P≤120、条件Q≤120，合计≤240逻辑/HTTP、两小时执行墙钟的审核包；未知金额上限写明。只有收到新明确批准，执行者才调用`recordPilotAuthorizationV3(BUNDLE, 原用户授权文字, ['P','Q'])`。本文件和计划生成不授予额度。

`run-live --bundle BUNDLE --stage P --live-opt-in HASH`只运行一次P。结束后必须按以下顺序离线完成：`export-triggers`→人工/实施者逐4题填写→`submit-triggers --file FILE`→`export-answers`→匿名源文语义复核→`submit-answers --file FILE`→`score`→按所有实际request填写贡献（拒绝/无交付/错报告不遗漏）→`submit-contributions --file FILE`→`seal-summary`。每个动作都指定`--bundle BUNDLE --stage P`；Q同理。输入格式由相应schema和export视图定义，reviewer不能声称独立人工。不是每条adopt都需要计贡献，必须查必要事实、事前可见性、owner使用与C目标改善。

只有P重算结果为ELIGIBLE_Q_WORKFLOW_ONLY且本次授权包含Q时，才用同一HASH运行Q，不再向用户按里程碑索批。Q入口核对完整P ended/前缀/语义/判分/贡献绑定与重算决策；编辑decision并重算其sidecar不能开门。任何门槛失败自动收尾，保留全部原始行和未运行，不增题、重跑或改部署。本计划不支持P/Q崩溃恢复。

完整root时间用于配对，包含prefix/suffix seal和审计；原runtime时间另存。共同编排/不完整attempt未分配时间单列actual stage wall，缺失不填0。单根20调用/600秒、96工具、10派发，helper≤1；C/V同样全剩余额度，C无需用完它。P/Q各有120逻辑/HTTP和3600秒硬限，unused不转移。

## 默认与课程交付边界

未取得Q严格正结果前仍用S/C。R是单actor可调用的盲复核工作流，W是显式注册helper交接；只有满足具体可核验gap才适合试用，已覆盖/无决策/预算不足应继续自己完成。若Q通过也只支持此小样本条件点上的opt-in R工作流，不默认全课程题协作。

团队清单沿用原design归属：私聊/群聊/HITL、互联网检索、沙箱/文件CRUD、远端push、正式闭集、架构报告/截图须团队真实逐项验收。该文本证据小集和脚本演示不能代替；本轮不隐含授权远端操作或发送消息。记忆工程闭环继续可用，但P/Q空记忆，不新增M请求。
