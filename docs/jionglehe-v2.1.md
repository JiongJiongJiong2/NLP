# JiongleHe v2.1 使用与验收

当前状态：最后一对已执行，自动门槛1/2，未达到完整版本发布要求。被测候选ffb7c5a：A5失败，B1完成四角色两阶段并通过代码/规范用法检查，但交接摘要仍有事实错误。181项离线检查通过，实际用量230/256，最后付费名额用完。完整记录见[测试报告](jionglehe-v2.1-results.md)，条件见[计划](jionglehe-v2.1-plan.md)。本项目是软件核心派生场景，不代表课程全部任务。

## 本地运行

从完整仓库根目录运行，验证环境为 Node.js 24。执行 `npm ci --ignore-scripts` 安装锁定依赖，`npm run check` 做类型检查、离线测试与构建。没有新增或升级 Pi 包。独立检查的 `.mjs` 资产随完整仓库保留，编译后的 dist 单独复制不构成可分发 SDK。

```sh
npm run jionglehe:v21:demo
npm run jionglehe:v21:live -- --help
npm run jionglehe:v21:live -- --show-budget
```

默认演示完全离线，使用明确标记为 MOCK 的参考夹具，经真实 Pi 文件工具和独立检查演示“错误草稿 → 验收拒绝 → 原负责人修正 → 四角色两阶段交付”。参考源码只在离线夹具中，真实运行不会把它复制或注入 Agent。离线通过不代表真实模型正确。

## 显式真实测试

`.env` 配置 `UST_BASE_URL`、`UST_MODEL`、`UST_API_KEY`；密钥只在本地。`configs/jionglehe/v21.example.json` 使用已验证的 DeepSeek 非思考请求格式，公共配置保留六轮外层上限、单场景最多64次逻辑调用；v2.1 实际策略进一步按模式收紧。HKGAI 未确认同样的请求扩展前不要套用此兼容配置。所有模型调用统一经过共享 Pi，CLI 不直接调用其他模型 SDK。

```sh
npm run jionglehe:v21:live -- --live --phase dev --case dev --attempt dev-1
```

输入中的两阶段、四角色原始提示由 `benchmarks/mid-test/pack.json` 复制，任务为明确标注的受控核心派生场景。只有 `benchmarks/jionglehe-v21/materials/` 的公开契约复制进新工作区，验证器和保留输入/预期值不进入模型上下文。控制器管理独立执行和受控问题回放，不伪装为实际真人答复。

每次显式运行使用唯一 attempt ID。账本 `.cache/jionglehe-v21/live-budget.json` 在调用前持久预留额度，重启不清零。默认总256、探针≤4、开发≤124且至多两个场景、最终128；未知用量或中断未结算按完整预留保守占额。2026-11-16用户授权最终上限164、最多新增两次各32次。显式迁移保留全部历史及身份，记录授权、迁移前原始账本/哈希，普通启动不会自动增加额度，重复迁移拒绝。没有自动重置入口。该账本针对可信操作员的持久限额，不是抵御任意手工篡改的加密系统，也不是精确计费对账。

当前授权迁移命令是离线操作，不加载 `.env` 或调用模型；只在已有明确授权时执行一次：

```sh
npm run jionglehe:v21:live -- --authorize-final-extension --authorization-ref "user-2026-11-16: 授权调整：最终164，两次各32；总256不变"
```

以下为已执行的最后一对命令，候选完整SHA见测试报告；两个attempt均已使用，当前账本不允许再启动真实运行：

```sh
npm run jionglehe:v21:live -- --live --phase final --case final-a --attempt final-a-5 --candidate FULL_CANDIDATE_SHA --config configs/jionglehe/v21.final.example.json
npm run jionglehe:v21:live -- --live --phase final --case final-b --attempt final-b-1 --candidate FULL_CANDIDATE_SHA --config configs/jionglehe/v21.final.example.json
```

代码、配置、提示、输入与验证器哈希必须相同；两个案例的数据不同，工作区和adapter各自全新。此前final-a-4使用32次后失败，该标识不可重用。用户已进一步确认最终196、最后两次各32；显式第二份授权落盘后最终余65，最多再有两个reservation。失败不会删除或借用，新attempt不会重新取得额度，不因局部检查通过宣布发布。

## 独立验收与证据

`runScenario` 保存通用执行报告、实际视图、对话和阶段快照。成员看板位于每次运行的 `jionglehe-v21/<stage>/board.json`，记录图版本、分配、恢复、验证拒绝和接受；每次验证有独立证据文件。`validation-manifest.json` 保存来源 commit、实际配置和执行文件哈希；`release-validation.json` 将两阶段代码/文档检查、四角色参与和阶段一模块保留合并为明确的成员发布结果。

```sh
npm run jionglehe:v21:verify -- RUN_DIRECTORY
```

这是已经连接的成员软件核心验收入口，使用当前版本验证器重查已有快照，并另外保留结果；它不是公共通用领域评分器。结果区分模型执行完成、成员固定契约通过、公共质量评审。公共 `quality` 保持 pending，没有通过自动脚本冒充人工评审。

代码门槛包含16项预约与8项统计检查，以及源码、文档、阶段保留和执行完整性检查。当前1.0.4文档门槛要求有内容的用法文件，并执行每段独立JavaScript断言例子；数字输入在可执行围栏内（允许setup语句），预期输出须有断言，正文/注释不能加入未验证的数字声明。文件/版本/标识等元数据例外见公开契约。数字格式错误定位到作者原行；作者自己示例的断言失败另提供有界脱敏的原行及可安全解析的简单实际/期望值，无法确认时降级。保留领域测试的输入、预期值和详情仍不披露。例子只允许对应模块和严格断言库，必须实际调用API并验证结果。完整用法、非数值说明和局限仍须发布复核，不能把格式规则当作任意自然语言语义证明。静态AST检查、清理凭据环境的子进程、Node只读路径白名单和15秒限制只适用于受控验收，不宣称通用恶意代码安全沙箱。

规划、建议、复核接收控制器观察后一次响应，实际无工具；每次工作最多两次响应，观察完整时仅允许写入，截断时开放受控读取/列表。工作请求的editableDraftPaths明确列出本人仍可修正的未接受草稿；文件存在不等于accepted。只有精确protectedPaths不可覆盖，包括输入与跨阶段已接受文件。验收拒绝后应修正草稿，不能以交接说明代替。每次执行最多8次工具请求，相同读取去重，末轮关闭工具；所有失败调用仍计量。每工单最多4轮工作、一次确定的轮数/输出耗尽恢复和一次格式修复。未知用量、取消、认证/网络异常不自动重试。验收先于不可变accepted与经验提交；公共阶段最终化失败时，下一阶段拒绝沿用该候选经验。

## 最后一对的显式授权记录

首迁移已经执行，不应重用。用户确认后使用以下独立离线操作，保留原授权和所有历史，不加载.env或调用模型：

```sh
npm run jionglehe:v21:live -- --authorize-final-continuation --authorization-ref "user-2026-11-16: 继续最终196，最后两次各32；总256不变"
```

该授权已执行，final-a-5和final-b-1名额均已使用，采用相同冻结源码/config/verifier；不借用旧运行成绩。剩余调用量不是新尝试授权，不能重用示例attempt、重复迁移或清空账本续跑。离线demo与verify仍可使用，不加载API密钥。
