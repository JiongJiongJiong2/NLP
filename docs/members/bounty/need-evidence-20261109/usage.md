# Need Evidence v2：执行与复核

使用 Node 24.22.1，在 NLP 仓库根目录执行。依赖仍为锁定的 Pi 0.57.1，不需要升级。默认 CLI/demo 仍为离线单 Agent；成员入口只处理显式提供的文本证据 task/corpus，其他课程输入继续走团队通用入口。

```sh
export PATH="/Users/somers/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/bin:$PATH"
node --import tsx evaluation/need-evidence.ts --action audit-data
npm run check
npm run demo
```

数据已通过 `evaluation/data/need-evidence-v2/freeze.json` 冻结，`build.py` 拒绝原地重建。新版本另建目录与实验 ID。任务答案和原文定位属于独立评测材料，不向模型工具暴露；live 只读取公开 task/corpus，计划校验可以在宿主侧哈希私有文件，但不解析答案或导入 scorer。

## 模式与接入

`createStrategyV2(mode, runtime, session)` 通过现有 `RunOptions.strategy` 使用共享 runner。S 为单 actor 自行研究；R 为同一个 actor A 在隔离工作单元盲复核，再显式交回；W 为按需向另一个注册角色交接。V 是 D 中已经合并的 R/H 计算干预，实际执行 helper 路径，不另购一份身份对照。R 的未交付读取不进入 owner 的可见记录或引用权限，盲单元不能修改 owner 进展。专项测试在相同 checkpoint 上对比 R 与 V 的模型输入、工具、行动顺序及用量，排除 actor 名、nonce 和实时余额时钟后等价；R 全部调用由 A 执行。D/E 均为空记忆，不从这个对照推断专长或身份优势。

S 是未取得新结果前的默认。若 D 只支持独立复核工作流且选中 V，可部署单 actor R 形式，注明它是可由单人实现的等价工作流；不声称单独估计了 H−R。W 始终保留为显式协作演示路径。未接线的团队课程工具、真实自主选择和未来题提升不由 mock 演示替代。

## 完整离线批次夹具

每次换新 ID。以下使用同一个 D/E 编排、账本、封存、评分、贡献审计与门槛实现，只有模型流和数据是合成夹具。夹具故意安排 C/V 的错误模式以覆盖 E 启动分支；这些分数和耗时绝不是模型成绩。

```sh
node --import tsx evaluation/need-evidence.ts --action plan-batch-fixture --id YOUR_NEW_FIXTURE_ID
# 下文将 BUNDLE 替换为上一步生成的 authorization-bundle.json 路径。
TEXT_EVIDENCE_FORBID_SCORER_IMPORT=1 node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence.ts --action run-batch-fixture --bundle BUNDLE --stage D
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence.ts --action review-batch-fixture --bundle BUNDLE --stage D
TEXT_EVIDENCE_FORBID_SCORER_IMPORT=1 node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence.ts --action run-batch-fixture --bundle BUNDLE --stage E
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence.ts --action review-batch-fixture --bundle BUNDLE --stage E
```

预期：D 选择冻结顺序前四个合格点，夹具触发 E；E 因 synthetic-zero 不是完整真实 token 计量而 STOP_E。真实 HTTP 必须为 0。重复执行拒绝；改写 decision 并重算它自己的 sidecar 仍不能绕过 D 的完整证据重算。原有 `plan-fixture / dry-run / run-fixture / replay / summarize` 用于逐场景协议矩阵。

## 真实计划与新额度

只有 clean commit 能生成真实 bundle。计划同时绑定源码树、Node、锁文件、配置、提示、资料、评分器和唯一 S★ 规则。正式批准对象是外层 bundle 的完整 SHA-256，不能用旧 R1 的余额或仅一个运行命令替代。额度记录必须来自新的明确用户授权；创建计划本身不授予额度。

```sh
node --import tsx evaluation/need-evidence.ts --action plan-live --id YOUR_NEW_LIVE_ID
node --import tsx evaluation/need-evidence.ts --action dry-run-live --bundle BUNDLE
```

后续获准时由执行者调用 `recordAuthorizationV2` 封存授权文字、bundle hash 与 D 或 D/E 范围。若先仅授权 D，之后符合门槛时可单独新增 E 授权文件，保留原 D 授权且不转移其余额。`run-live --bundle BUNDLE --stage D --live-opt-in HASH` 同时检查该记录和 hash，才加载 `.env`。认证失败、部署不符、取消、计量或封存失守及连续三单元传输失败均停止；已有 started 标记不恢复、不重跑。

D 结束后先 `export-trigger-review --bundle BUNDLE`，仅按前缀观察填写每题 `unresolvedProblem / qualified / neutralQuestion / reason / reviewer`，用 `submit-trigger-review --bundle BUNDLE --file FILE` 封存。已选但不合格的点不得换成后面的题。再 `export-review --bundle BUNDLE --stage D`，在不看方法/成本映射的情况下填写逐目标语义复核，经 `submit-review --file FILE` 后运行 `score-stage`。实施者可复核但须如实披露非独立人工。随后按全部实际请求填写贡献审计（包括拒单、无交付、错报告和冗余），调用 `submit-contributions --file FILE` 与 `seal-summary`。每条记录要求报告语义结论、必要事实/纠错、事前可见性、正式交回及 owner 使用的依据，不能仅凭 adopt。

只有 D 重算出的 decision 为 ELIGIBLE_E_VS_C 才可运行 E，且须已在原授权中包含 E。E 入口重新核对 D 的 ended、复核、评分、贡献链及 decision；S★=V 或任何 D 门槛未过时不调用 E。E 完成后同样匿名复核、评分、贡献审计与汇总，不追加第二个留出轮。

D 表题应注明“共享前缀后的有界状态重置后缀”，只比较预选完整配对，不把 C 全 8 题和 V 选择性 4 题的总数直接当作完整系统胜率。逐题、家族损益、共同通过子集、总和/中位数/P90、实际批次与虚拟根账本分别保留。unknown usage 不补 0，不以快速失败换时间门槛；12 对不支持未来任务统计非劣结论。

实际送模请求采用 opt-in `onWireRequest` 保存 JSON body 和 SHA-256，认证头不记录。body 可能含该 actor 的私有推理续轮，属于本地审计日志，不分享给其他角色。对外展示先脱敏并只选必要内容。回放用 `replay --directory ATTEMPT` 检验独立 seal，不需要凭据；重新评分/汇总须使用相同冻结源码 commit、Node 与文件身份。

## 本轮已经停止

`ne2-frozen-20261109` 已获用户D/条件E授权，但真实D在11次调用/HTTP后STOP_D；E入口已验证拒绝。本轮started标记不可重跑，无更多调用许可。结果见results.md，实验源码固定commit `4bb0f5d9d4bc8ee0dc2341cbd236863b1cc5e83d`，后续文档commit不能代替该身份。原attempt只读seal重放不需凭据。

当前提供方出现404并在错误中提到不同模型；同时通用Bearer脱敏影响保留wire哈希，故不要把“保存了projection”理解为“这批projection校验通过”。停止结论不因原始phase文件仍可校验而改成有效性能试验。默认单人和离线演示可用，在线适用性未建立。

演示可重放 `runs/need-evidence-20261109/engineering-final-ne2-20261109/attempts/deliver-V` 或 `decline-V` 的seal，检查output、request-packets及session签名链。它们属于脚本工程证据，真实HTTP0。重新执行完整演示须用冻结commit、Node24和新fixture ID，按前文plan-fixture/run-fixture命令；不得重跑已有ID。正式D/E命令仅作复核说明，不是当前继续调用授权。
