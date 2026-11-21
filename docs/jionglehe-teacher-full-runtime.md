# JiongleHe 原版老师题包运行说明

2026-11-18，开发中。当前正式独立验收0/6。本文说明个人分支的实际工具与执行入口，不是成绩报告。原文和完成条件见[完整计划](jionglehe-teacher-full-plan.md)，已结束套题的结果与限制见[首轮运行报告](jionglehe-teacher-mid-first-run.md)。

## 执行归属与边界

必须由系统中的原四角色完成任务：QA自己运行测试、操作浏览器；事实核查和风控角色自己读取来源、执行计算，发现问题后由系统负责人修复复测。宿主Codex只实现工具、转发原样工具请求和真人答复、审查已经存在的执行证据。缺失测试退回Agent，不能由宿主补做后记为Agent成绩。

`src/strategies/jionglehe/teacher-full/` 是成员实现，不改变共享平台事件v1或现有策略。原题与角色来自 `benchmarks/mid-test/pack.json`；同场景两题依次发送，下一题不提前放入角色上下文。模型全部经过固定0.57.1版共享Pi。新的浏览器依赖为精确版本 `@playwright/test@1.65.1`，默认测试和演示仍离线。

每角色使用独立Docker卷。命令容器禁用网络，不挂载宿主仓库、密钥或Docker socket。应用服务容器使用各角色自己的bridge并发布到宿主loopback，bridge具备出网能力，不能宣称服务容器完全禁网。浏览器仅能请求本次运行已注册的应用来源。网页搜索与读取通过宿主broker提供，不暴露凭据。

发布、导入和转交按真实内容SHA和版本记录；未经显式交接不能覆盖其他角色成果。私有消息和经验按角色过滤；经验只有相关验证通过才升为已验收成功记录。该实现尚未证明跨任务学习带来性能提升。

## 审阅中的工具故障恢复

11 月 21 日的正式软件场景在开发工单审阅中耗尽 56 次调用。负责人在命令容器反复探测宿主回环端口，留下七份连接拒绝收据，其中一份探测脚本打印错误后仍以 0 退出。回放能把这些收据关联到已登记的应用。原场景没有浏览器执行收据，任务仍未验收。

控制器从原审阅者、当前工单和实际工具收据识别这一类访问错误。首次识别时提供确切的服务 ID，引导审阅者用 `browser_run` 检查应用。使用关闭思考模式的官方 DeepSeek 原生工具通道时，可以把浏览器设为下一轮的首选工具，操作和断言由审阅者自己发出。如果换路径后仍未取得有效观察，控制器调度另一位项目 Agent 做一次独立诊断，把结果交回原审阅者。即便探测换了端口或脚本退出码为 0，重复的连接拒绝也不会重置停滞计数。

诊断保留实际工具收据和调用成本。评审决定归原审阅者，正式测试归对应工单的指定角色，诊断用的工具收据从阶段验收输入排除。诊断失败会记下原因并把工作交回原审阅者。恢复仍受场景额度和无进展上限约束。

六项新增回归覆盖错入口、退出码 0 的失败、注册与工单归属、成功切换工具、持续失败，以及诊断者也失败的情况。全量检查 585/585 通过，零跳过，包含本机 Edge 集成，构建和默认模拟演示通过。正式账本余量为 2 次，本次验证没有启动新的真实模型场景。

## 入口与人工响应

逐项验收版本使用 `--targeted-suite-budget`。角色填表、局部退回、按实际进展续办和两阶段额度见[版本计划和验收记录](jionglehe-targeted-acceptance.md)。

2026-11-21 的审阅恢复版另设 `--recovery-suite-budget`。该开关适用于初始化、冻结、实跑、查看待回应请求、回填与出报告。首次初始化使用 `--initialize-budget --authorization-ref user-authorized-recovery-suite-384-one-shot`。软件、新闻、基金各运行一次，每场景最多 128 次；配置、证据及报告单独保存。原版测试题、四个项目角色的职责及独立验收规则沿用原入口。

本版对已经取证的原审阅者开放一次无工具裁决恢复。触发条件、研究来源和本次验证设计见[审阅恢复研究与本版 Goal](jionglehe-recovery-research.md)。出现 `pi.response_only.recovery` 事件时，可用其中的 `evidenceReceiptIds` 核查原角色、原工单和已执行的观察，再检查该角色后续是否确实给出有效裁决。

默认入口只显示帮助，不加载 `.env` 或调用模型：

```powershell
node --import tsx examples/jionglehe-teacher-full-run.ts --help
```

API配置只存忽略的 `.env`，变量为 `UST_API_KEY`、`UST_BASE_URL`、`UST_MODEL`。配置模板 `configs/jionglehe/teacher-full.example.json` 无密钥。显式初始化新增1024次账本后才可运行；已有账本不能重新清零，旧v2.1/v2.2账本保留。开发阶段始终预留完整最终套题额度，初始按每场景128次，共384次。

```powershell
node --import tsx examples/jionglehe-teacher-full-run.ts --show-budget
node --import tsx examples/jionglehe-teacher-full-run.ts --live --phase dev --scenario software --attempt dev-software-01
node --import tsx examples/jionglehe-teacher-full-run.ts --pending dev-software-01
```

每次运行状态保存在 `.cache/jionglehe-teacher-full/attempts/<attempt>/`，子目录 `human`、`search`、`audit` 分别保存真人问题、搜索服务转发和独立证据审计。等待不调用模型。真人答复用 `--answer-human REQUEST_ID --attempt ATTEMPT --answer-file TXT` 原样写入；不得自动伪造真人回复。当前进程可以等待后恢复；崩溃后的完整场景自动续跑尚未实现，入口拒绝覆盖既有attempt，不能声称已支持任意断点恢复。

搜索由系统Agent选择检索词。每条转发请求有最长120秒有效期，须在有效期内原样回填；过期、取消和失败保留为实际失败，不能补写为成功。宿主转发完全相同的词给已安装搜索工具，将未经改写的响应存入JSON封装 `{query,toolName,result}`，通过 `--answer-search REQUEST_ID --attempt ATTEMPT --raw-file JSON` 回传；程序按返回顺序复制标题、URL和摘要。Agent继续选择并读取原网页、形成判断。搜索摘要不能代替原文核查。

## 输出格式与本地汇总

仅当配置为官方DeepSeek且thinkingMode为disabled时，工作轮在强制终结时只保留原生submit_work工具并具名要求调用，终结请求不同时开启JSON模式。其他配置保留无工具终结与原有JSON格式修复路径，不强制具名工具选择。规划和复核的无工具终结轮仍请求JSON对象；普通工具轮仍使用Pi原生工具通道，不能把DSML或文本中的伪调用当成工具执行。UST规划和非工作格式修复使用单次、无工具调用；官方DeepSeek工作格式修复单次仅提供submit_work；空白回复或结构错误最多触发一次格式修复，修复只参考既有真实收据和产物，仍失败则保留失败。需要继续实际执行时由Agent返回continue，再进入正常工作轮。JSON请求选项不保证模型一定返回有效结构，更不证明任务正确。

`--report-suite SUITE_ID` 只读已有账本和该套题的私有attempt证据，不调用模型、不重跑测试，在忽略的 `.cache/jionglehe-teacher-full/reports/` 下新建目录写入 `report.json` 和 `report.md`。汇总区分执行状态、独立验证、实际与计费调用、等待时间和缺失证据；证据索引提供相对路径、SHA-256及角色/工具标识，包含已有来源和浏览器附件的索引，附件原文仍留在私有目录。输出按配置密钥脱敏，不能因此将私有任务材料视为可公开。相同候选和依赖可重新生成汇总并核对原文件哈希；这只是已有测量的索引，不是老师评分或重新验收。

工作角色可在实际操作后通过原生 `submit_work({workAction})` 工具提交现有动作协议。工具严格校验动作并登记原始调用收据；成功提交后拒绝重复提交和后续工具操作。控制器只从同角色、任务、阶段、工单的成功收据恢复结构化动作，再执行原有证据与验收检查；即使随后模型返回空白或文本，也不会把伪调用解析为执行。该提交只是角色动作，不是验收通过，工作格式修复轮也可原生提交。成功工具调用后的Pi结束消息只是本地原始参数回显，由pi.policy.terminal_handoff标记，不是提供方文本、不增加模型调用；真正动作来源仍是匹配的工具收据。

作者可用 `publish_artifacts`，也可在 `submit_work` 中显式提供 `publishPaths`，发布自己选定的文件。作者在工作动作中引用文件路径或本工单的发布收据。发布后，同伴可以按版本导入私有沙箱检查。退回意见送到原工单作者，作者可重新发布并请求复核。

在正式最终运行和下述专项开发运行中，只有同伴接受后，控制器才向作者开放该工单的交付轮。作者通过 `request_github_delivery` 单独排队，或在这一轮调用 `submit_work({workAction,githubDelivery:{paths,message}})`。运行时核对已接受文件与当前发布记录。每个实际工具操作独立保存收据，组合调用通过 `parentToolCallId` 关联子操作。排队成功记录为 `pending-not-pushed`。普通开发运行仍可按需申请 Git 交付。

同一工单的同伴诊断只请求一次。证据再次被拒时，若负责人已有新工具观察，控制器保留具体的拒绝原因并允许负责人继续修复。重复同一提交且没有新观察时仍会停止。修复后仍须以实际发布和验收证据确认任务结果。

## 证据与验收

运行收据记录真实角色、阶段、工单、工具参数、结果及源文件快照。最少动作检查只证明Agent确实执行过某类操作，不证明完整任务正确。正式检查还要覆盖原题每条要求、实际内容与当前版本。

系统验收角色须在工具检查之后发布 `acceptance/task-1.json` 或 `acceptance/task-2.json`，逐条列出ID、passed/failed/unverified、实际收据与产物路径。系统未提供矩阵、没有实际测试、证据错误或仍含未核实要求时，退回系统Agent。独立审计只读冻结产物和既有收据，可否决错误结论，不能代执行缺失操作。审计回复通过 `--answer-audit REQUEST_ID --attempt ATTEMPT --answer-file JSON` 提交，并绑定冻结快照SHA。

最终套题要求先提交干净候选，再用 `--begin-suite SUITE_ID` 冻结源码、配置、题包、验收模块、模型配置和实际Docker镜像；三场景分别用 `--live --phase final --suite SUITE_ID ...`。候选变化须明确关闭旧套题并重新完整运行，旧消耗和失败保留。原始报告的execution与quality分开，不能把completed或MOCK通过当作成绩。

正式成品的远端推送另有入口。`--deliver-suite SUITE_ID` 只接受三个最终场景六阶段全部独立通过的冻结快照和已被审计的真实 Agent 交付请求。它校验原始文件字节、收据与 Git 目标，将结果导出到 `deliverables/teacher-mid/` 并推送至现有 origin/JiongleHe。失败重试复用已有导出及提交。报告与交付按账本预约顺序选择每个场景最新已结束的运行。交付要求所有运行均已结算、用量完整且所选三个运行通过。导出元数据与所选 attempt ID 绑定。当前尚未发生正式成品推送。

## 私有 QA 交接专项

运行 `npm run jionglehe:handoff -- --help` 可离线查看入口。专项使用独立的开发题包和一次性 attempt ID。只有开发角色初始持有 `src/range-total.mjs`，需求规定函数对半开区间求和。QA 需要按开发角色的发布记录导入文件，自行编写 `qa/range-total.test.mjs` 并执行。发现失败后，QA 退回同一工单；开发角色修复并发布第二版，QA 再导入、执行同一条命令、核对结果并复核。

2026-11-19 先获准单独使用 64 次 DeepSeek 开发调用，全部结算后，用户又为新一轮授权最多 48 次。专项累计上限为 112 次，Mid_Test 账本仍保留 170 次。专项账本位于 `.cache/jionglehe-handoff-development-64/handoff-development-64.json`。首次使用 `npm run jionglehe:handoff -- --initialize-budget` 初始化。显式操作 `--authorize-additional-48` 可在同一账本登记本次追加授权，重复执行会保留已有额度。用 `--show-budget` 查看合计余额。运行命令为 `npm run jionglehe:handoff -- --live --attempt <唯一ID> --max-calls <本次上限>`，本次上限须在专项可用余额内。

同目录的 `attempts/<唯一ID>/` 保存每次运行的记录。`controller/task-1/board.json` 保存复核决定，`evidence/tool-*.json` 保存角色、命令、工作目录和观察结果。从第三次专项实跑所用版本起，会话收尾时也会审计已有收据，包括后续工单未完成的情况。`handoff-audit.json` 分开记录交接证据判定与整个会话的执行结果。`handoff-result.json` 保存会话结果和调用量。判断断言是否覆盖需求，要阅读 QA 自己写的脚本和实际输出。专项结果与老师六题分别报告。详细验收条件见[本版计划与 Goal](jionglehe-review-first-plan.md)。

若本专项已结算的原工单具备完整的 A 失败、退回、B 复测通过及接受记录，而开发角色尚未成功排队，可以在同一账本余额内运行 `npm run jionglehe:handoff -- --live --resume-delivery <原运行ID> --attempt <新运行ID> --max-calls <上限>`。入口核对原始发布物和 QA 收据，在新的开发私有沙箱中恢复已接受的字节，由开发 Agent 提供路径和提交说明并调用交付工具。新运行单独保存来源摘要、恢复记录、真实工具请求及 `handoff-recovery-result.json`。已有成功排队或尚未结算的恢复尝试会阻止重复交付。[专项实跑与关联验收记录](jionglehe-private-qa-live.md)

成员示例配置的单次角色执行超时为420,000毫秒，以容纳真实搜索转发、网页读取和模型轮次；模型轮数与调用额度不变，每条搜索请求仍最长120秒。工具超时取消后禁止登记迟到的成功收据；每次模型执行返回前最长等待3秒收尾，仍有工具未结束时永久阻止该运行时后续角色调用，保留实际用量和错误。搜索完整返回对象限制为24,000字符，原始内容另存归档，分页和截断显式标注。

真实三场景、六任务、最终指标和推送交付尚未完成。现有平台与工具检查结果在完整回归结束后记录，未来官方Final Test Set未提供，不作通过声明。

Peer review supports an explicit, strictly parsed `verdict: "continue"` while the reviewer finishes its own inspection. The same reviewer receives the pending submission and at most eight recent receipts from that review order. Concrete `revise` still returns to the owner; only `accept` accepts work. Five consecutive continuations without novel file facts or tool observations terminate the review; changing receipt IDs, timestamps or summaries does not establish progress. This does not replace the original testing role or independent acceptance. Coverage currently consists of offline MOCK plumbing regressions.

最终阶段的冻结审查请求带有 `requireDeliveryManifest:true`。独立审查者只从既有冻结产物识别完成任务所需的交付文件，在 `--answer-audit` JSON 中填写 `requiredDeliveryPaths`；不把来源附件或审查材料一概列作交付。全部通过的回复必须提供非空、无重复的准确路径，且每个文件均有本阶段原角色实际工作模式的成功 `request_github_delivery` 收据，路径、字节数和SHA一致。缺少交付请求时返回failed或unverified并说明缺口，由系统Agent自行补交付和复测；审查者不能代排队。清单冻结到独立回复及验收结果中，开发阶段旧审查接口仍兼容省略。

## 四角色 QA 与 Git 交付专项

个人分支的 `--vnext` 使用独立额度，从原始 A 开始运行四角色开发场景。2026-11-19 的实跑在同一会话内完成了 QA 退回、修复复测和 B 的 Git 排队。后续 QA 工单因引用其他工单的收据而停止。设计、运行命令、逐项证据与整场结论见[同伴验收与 Git 交付报告](jionglehe-accepted-delivery.md)。

后续版本通过 `--work-contracts` 启动。两轮真实运行中，最终 QA 都引用了本工单的正确复测收据，开发与发布两张工单都通过；历史引用校验分别阻止了最终 QA 的首次提交。计划、Goal、用量、首次提交和最终版本的只读回放记录见[四角色工单的职责与验收](jionglehe-work-contracts.md)。
