# 共享底座 v2 下一位 Agent 交接

先读[真实结果报告](foundation-results-2026-11-05.md)、[公共契约](../../artifact-foundation-v2.md)、[原任务书](foundation-repair-handoff-2026-11-04.md)和[预注册计划](foundation-calibration-plan.md)。原任务书已经执行；其中建议接口不能误当作此前就有的功能。此次没有 Codex subagent、额外对话、push 或合并。

仓库 `/Users/somers/Documents/ChatGPT/NLP-course project/NLP`，分支 `ZiruiHuang`，保持名称，不恢复旧 bounty 分支。新代码均为本地提交：`63b3640` 公共核心/服务/传输，`5ed8734` 成员接入/评测/测试，`1d31419` 原任务书/计划，`086e836` 实际阶段额度提示，`0c0cb1c` 冻结前验证，`6875a71` 运行后派生分析。真实运行源码是干净的 `0c0cb1c08794a642ee792a8225346ccc08c4f0b9`；其后报告与 Python 汇总字段更新不改变该实验。最终文档提交用 `git log` 定位，文档不自引用自己的 commit。

## 已完成和入口

公共 PiRuntime 使用维护的 compatible-sse-v2：严格保留参数增量和结束依据，副作用前验证；单逻辑调用单 HTTP，不改固定 Pi0.57.1/QuickJS0.31.0。ArtifactService 提供 get_state/edit_file/restore_version/check_submit，原子增量编辑、哈希/幂等、版本、隔离 compileOnly、实际公开检查及 Ed25519 提交凭据。ResourceLedger 统一根调用/工具请求/派发/deadline，支持已花费资源恢复。artifact-v2 完成可无额外文字，执行状态单列；旧文本模式仍可用。

- `src/runtime/wire-stream.ts` / `integrity-stream.ts` / `pi-runtime.ts`：传输、原始参数授权、预算预留、用量和提交终止。
- `src/core/resources.ts` / `contracts.ts` / `runner.ts`：根资源、可选公共类型和确定性 root 凭据完成。
- `src/services/artifacts.ts` / `workspaces.ts` / `code-executor.ts`：文件/版本/语法/凭据/权限和隔离。
- `src/runtime/artifact-runtime.ts`：阶段限额与显式恢复记录。
- `src/strategies/bounty/artifact-strategies.ts` / `coordination.ts`：single/fixed/bounty 同服务接入；自愿决策、合同与显式整合归成员层。
- `evaluation/foundation*.ts`：冻结、单题入口、条件十二次计划和独立凭据/内容评分。
- `evaluation/analysis/audit-foundation.py` / `summarize-foundation.py`：旧证据审计、新证据只读汇总，无模型调用或隐藏用例导入。
- `tests/foundation.test.ts`：本轮失败路径测试；总测试106项，工程细节见 foundation-validation.md。

根校准32调用/600秒，profile artifact-foundation-v2：代码单元12调用/180秒/8192，决策1调用/30秒/1024，48派发/256工具单位，最多六个 owner 工作轮和三次求助，合同租约185秒。single 整题直接使用根额度，不套12次阶段限制。旧 Math.min(12,maxTasks) 硬限已解除。这些是本轮冻结配置，不是未来不可变规则；不允许一次真实计划中途放宽。

## 证据和实际结果

唯一真实计划：`runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb`。plan SHA `ff249390b1c83141f2cdb889ecb8f682d9128233437670b9bb0b20da840b1f3f`。十二次全部实际执行并冻结，gate=true，无未运行、认证或服务停机项；全部结束后评分，**根通过4/12**。新增100逻辑调用=100 HTTP，快照根账本另外带入50旧调用，不能算作新请求；新 usage 997360 tokens，费用 unavailable。不要重跑或追加该计划。

single 2048：有效终态2/3、独立2/3、37调用。single8192：有效终态3/3、独立2/3、11调用。window 两次初始版本未改且正确；rational 两次修改后正确；Patch2048用完32调用无提交，Patch8192有效提交但内容失败。

六份历史认领快照：23/27/28各两次。helper提交/公开接受3/6，owner整合1/6，根独立0/6；三份正式helper产物另行评分均失败。快照恢复已有合同/认领，不再用真实模型发单或 bid，所以不是自主求助实验。后续应保留缺提交、拒绝整合和内容错误三种失败，不能合为“模型不愿合作”。

工程证据：106/106 check 通过，demo/member各2题4调用；完整离线12/12校准在 `runs/foundation-engineering/foundation-calibration-a8096dca-75be-415d-974d-bc992badad78`，28合成调用、0HTTP。离线fixed/bounty各3/3，记录在 `runs/foundation-engineering-fixed` / `foundation-engineering-bounty`。这些不是真实模型分数。

旧30次285调用时间矩阵在 `runs/bounty-v2-time-live/matrix-7b96f17d-5167-4b48-9ad6-2b97d81479ef`；367个封存文件核验未变，不修改、重跑或追改成绩。新审计/三个公开恢复快照/合成SDK复现在 `runs/foundation-audit-2026-11-04`。runs被忽略，本地存在但不随代码git提交；交接必须连目录迁移并核验哈希。

## 已定位但未解决

1. 新真实轨迹有七次 JSON不闭合却报告tool_calls+DONE：六次2048和一次8192，均被副作用前拦截。另有一次8192 length。传输/服务根因仍未完全定位，不能声称2048上限是全部旧问题的原因，也不能靠提高上限代替严格验证。
2. 27快照两次helper语法/公开检查通过，owner都因第187行括号错误拒绝；该诊断属于旧owner版本。integrate()的提示同时给了Helper source及末尾owner recovery/source，可能混淆版本。应以明确的ref/hash/角色结构分开已验证交付和当前私有草稿，仍保留owner拒绝权，先做离线回归。两份helper隐藏评分本来也失败，不能将拒绝说成错失正确答案。
3. 顺序5的六次残缺调用后还有25次完整JSON工具错误、无服务编辑。当前事件只记isError，缺逐次参数校验/包装器错误码；建议在公共层记录脱敏的具体失败和哈希，并放入显式恢复状态，不保留密钥或默认全部内部对话。不要臆测为25次读取或25次成功写入。
4. 所有新Patch提交均独立失败；公开检查覆盖不足不能当作评分器bug。不要把隐藏用例喂回模型或据隐藏结果挑历史版本；后续开发题/新冻结计划应与本轮分开。
5. 六个draft事件都是导入旧非法版本（changed=false），不是新生成的非法代码。六次helper最后的私有草稿语法均valid，但其中三份未提交；禁止据文件存在或语法通过补成功标签。
6. 第二帮手恢复、取消前后提交、非法代码草稿、伪造/过期凭据等已离线覆盖，未宣称真实逐项发生。真实fixed及自主bounty在新底座上尚未比较，现有证据不支持合作优势。

## 后续操作

Node22/24；本机可 `export PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH`，不改系统Node。密钥在忽略的`.env`（0600），不要打印或复制。模型沿用原标识，不自动切模型；不要额外付费冒烟。下一批真实调用必须重新得到相应任务授权并建立独立冻结计划，本任务十二次额度已用完。

```sh
npm run check
npm run demo
npm run example:member
# 单独验证新底座三种方法的离线接入，每次使用新目录
npm run evaluation:artifact -- --method single --fixture --out runs/NEW_SINGLE
npm run evaluation:artifact -- --method fixed --fixture --out runs/NEW_FIXED
npm run evaluation:artifact -- --method bounty --fixture --out runs/NEW_BOUNTY
# 独立评分用 --attempt 新运行目录，或对新calibration使用--plan
npm run evaluation:foundation-score -- --attempt NEW_ATTEMPT_DIRECTORY
# 已有真实成绩不覆盖；重建派生summary会校验全部seal，不调用API
python3 evaluation/analysis/summarize-foundation.py --plan runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb
```

最小下一步是离线修正整合输入的版本指代和工具失败诊断，再决定新的小型真实校准。正式比较须让single/fixed/bounty全部使用同一新底座和同等模型、工具、输出能力、根预算，另冻任务与重复计划；不将旧single与新bounty直接比较。反证、演化、并行、AgentBench/GAIA仍未实现，本轮不继续扩展。
