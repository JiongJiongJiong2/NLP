# 已有草稿的单规则核验

本实现为 `evidence-help-v1` 成员路径。`evaluation/foundation.ts` 导出 `runEvidenceHelp`，内部注入 `createEvidenceStrategy`；CLI 为 `npm run evaluation:evidence-help -- ...`。旧 single/fixed/bounty、整份程序交付和旧 RecoverySnapshot 保持原入口。旧 G1/G2/A3 不属于此计划。

## 离线复现

在仓库根目录、Node >=22、已安装锁定依赖的环境执行。每次换新 ID；冻结记录禁止覆盖和重复运行。以下均为脚本化工程动作，经 Pi 工具循环、根预算、产物服务和独立评分，没有模型能力成绩。

```sh
npm run evaluation:evidence-help -- --action plan --fixture --kind normal --id demo-bug --scenario bug --designated
npm run evaluation:evidence-help -- --action dry-run --fixture --plan runs/evidence-help-plans/demo-bug
npm run evaluation:evidence-help -- --action run --fixture --plan runs/evidence-help-plans/demo-bug
npm run evaluation:evidence-help -- --action score --fixture --plan runs/evidence-help-plans/demo-bug

npm run evaluation:evidence-help -- --action plan --fixture --kind normal --id demo-clean --scenario clean --designated
npm run evaluation:evidence-help -- --action run --fixture --plan runs/evidence-help-plans/demo-clean
npm run evaluation:evidence-help -- --action score --fixture --plan runs/evidence-help-plans/demo-clean

npm run evaluation:evidence-help -- --action plan --fixture --kind paired --id demo-pairs
npm run evaluation:evidence-help -- --action run --fixture --plan runs/evidence-help-plans/demo-pairs
npm run evaluation:evidence-help -- --action score --fixture --plan runs/evidence-help-plans/demo-pairs

# 将 grading.json 中的 directory 代入；重放只读封存事件，无模型或网络请求。
npm run evaluation:evidence-help -- --action replay --directory '<attempt directory>'
```

去掉 `--designated` 的 normal 工程运行会走两名同伴的自愿 bid/decline，首位愿意者执行核验。夹具另支持 wrong-expected、decline、no-delivery、no-help。normal 每根任务只运行所选路径；paired 才从中立快照各建两条独立分支。

本机系统 Node 为 20 时，可临时设置 `PATH=/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH`。也可用 `node --import tsx evaluation/evidence-help.ts` 替代 npm 命令，避免 tsx CLI 的本机 IPC。

## 机制与边界

Owner 可编辑、检查、yield_work 或 check_submit。yield 绑定当前哈希、进展、已试内容及一个公开规则问题，结束当前工作单元并返回控制器。normal 的求助是 agent 的显式选择；资源不足、无人愿接、未交回分别保留，owner 有余额时继续。调度为核验预留最多四次调用、owner 五次续做调用及十个工具单位，另计投标调用和串行等待。

核验角色只暴露 get_state / run_checks / return_observation，阶段指令只要求检查所提规则。指定版本在 helper 自有工作区导入；不能编辑、提交或整合程序。报告只引用同 actor、同单元、同版本且明确共享的检查 ID，服务填入输入、实际输出和执行状态。预期与规则解释注明来自 agent，不授予规格真值或反例奖励。有效交回立即结束核验，VERIFY 状态为 delivered，信用不增加。

Owner 可见报告版本是否匹配，必须记录 adopt/reject/retain/uncertain 才可根提交。旧报告保留原哈希；在新版本上采纳前必须对原输入做当前工作单元的共享复测。Owner 自己编辑和复测，只有其真实 root ArtifactReceipt v2 可以结束根任务。工作单元凭据不能替代根凭据。

每次运行保存 manifest、源码身份、题包、版本文件、检查、签名公钥、逐阶段用量、owner 响应、最终程序及 completion seal。replay 核验封存文件。score 在整批结束或显式停止后才动态加载独立参考实现及留出测试，分别判证据和根正确性。故障尝试进入失败分母，未派发项单列；评分不回传任何角色。同仓库评分文件不是对宿主操作者的权限隔离，模型工具没有读宿主文件能力。

## 待授权真实计划

六题为本轮作者编写的开发小题：null 复制、闭区间、稳定去重、首冒号解析、移除一次前缀、负数向下取整后限幅，与旧 JSON Patch 分开。中立状态是人工提供的部分草稿，未测量真实模型前缀；原始调用、时间、工具和全部自选用例计数显式为零，不虚构模型已做到这里。4 个含缺陷/2 个正确的标签及独立期望只由评分侧读取，这个构成不是实际错误率。

| 条件 | 两路一致的限制 |
| --- | --- |
| 初态 | 同一冻结源码、疑问、公开前史；各分支全新私有会话、工作区及签发器 |
| 模型 | t2_hkgai-v3_fp8_1m_e7，https://api1.hkgai.net/v1，temperature=0 |
| 新调用/HTTP | 每分支最多 12；每逻辑调用至多一次 HTTP，无 SDK 或整题重试 |
| 输出 | 所有阶段显式最多 16384，并按剩余上下文缩减；是运行预算，不是模型固有上限，也无需生成满额 |
| 上下文 | 配置容量 1048576，序列化字节估计加 1024 余量，不是精确 tokenizer |
| 时间 | 每分支 300 秒；核验最多 120 秒/4 调用，owner 工作阶段最多 180 秒/8 调用；根剩余时间优先 |
| 其他 | 整题 64 工具请求单位、16 派发、64 个自选输入；交接计入共享根账户 |
| 顺序 | 六题各两路；奇数题自检先，偶数题同伴先；每路一次，不追加、不择优 |

整批上限 **12 分支 × 12 = 144 次新增逻辑调用及 HTTP 尝试**；总分支墙钟上限 3600 秒；无前缀生成费用。输出额度理论和为 2359296 token，不是预期用量或费用估计。结束原因、实际 usage 和 content/reasoning/tool 通道计量沿用共享适配器；缺失 usage 为 unavailable，夹具 token=0 只代表合成传输。

认证失败、源/配置/评分器/封存变化、不可信凭据或资源超额、三次连续明确服务故障、操作者取消会停止派发。协议/内容失败保留，不按分数补跑。全部已结束或中断项封存后再评分，报都对/仅自检对/仅同伴对/都错/不完整，并单列误报、正确稿被改坏、失败和成本。

在干净源码上创建计划并审阅 SHA256 后，需得到该新计划明确授权。旧校准授权不覆盖这里。下列命令只准备/核验，不调用模型：

```sh
npm run evaluation:evidence-help -- --action plan --kind paired --id evidence-live-pairs-v1
npm run evaluation:evidence-help -- --action dry-run --plan runs/evidence-help-plans/evidence-live-pairs-v1
```

获准后才用 `--action run --plan <plan directory> --live-opt-in <plan.json SHA256>`；仅此步加载环境凭据。normal 真实用法另建 kind=normal 计划，每根最多 24 调用/600 秒，自愿投标，不允许指定 helper。该 normal 预算不在上述 144 次内，也未获授权。

交付能完成只证明机制成立。脚本化同伴的反例不是模型独有贡献。是否值得测自主路由，仍需六对真实运行出现可追溯的增量正确案例，同时核对反向损失与成本；此前不扩大到 single/fixed/bounty 能力比较或记忆演化。
