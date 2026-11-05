# 悬赏协作底座下一轮修复交接

日期：2026 年 11 月 5 日，香港时间。接收人：继续维护 NLP 仓库的执行 Agent。

请按本任务书完成代码修复、离线验证和下一轮真实校准计划。可以修改公共底座；不要把现有工具、提示词、阶段边界当作不可修改的条件。保持公共能力通用，并让 single、fixed、bounty 同时获得这些能力。全程不调用 Codex subagent，不创建额外对话。

本任务的目标是修复已经暴露的三个问题：无效工具调用无法有效恢复、整合决策混淆旧草稿与新交付、缺少检查后继续修复的能力。响应完整性保护已经有效，必须保留。完成这些工作后，再判断是否具备开展真实校准的条件。

本交接不授权新的真实模型调用。旧计划的十二次额度已经用完。请先完成所有可以离线完成的工作，提交具体、可审阅的代码和新计划；只有用户随后明确授权该新计划，才执行其中列出的真实调用。不要为了准备计划先做付费冒烟。

**一、工作目录与基线**

仓库：[NLP](</Users/somers/Documents/ChatGPT/NLP-course project/NLP>)。实际路径为 `/Users/somers/Documents/ChatGPT/NLP-course project/NLP`。

本交接核对时，当前分支为 `ZiruiHuang`，HEAD 为 `02b66dd`，工作区干净。旧真实校准运行于冻结提交 `0c0cb1c08794a642ee792a8225346ccc08c4f0b9`。开始时重新检查 `git status` 和 `git log`；如果已有后续工作，在其基础上判断修复状态，不重置或覆盖他人的修改，不自动切回旧 bounty 分支。

先阅读以下资料：

- [仓库规则](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/AGENTS.md>)、[开发契约](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/docs/development-contract.md>)、[研究契约](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/docs/research-contract.md>)。
- [十二次真实校准结果](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/docs/members/bounty/foundation-results-2026-11-05.md>)、[上一份交接](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/docs/members/bounty/foundation-next-handoff.md>)、[当前产物底座契约](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/docs/artifact-foundation-v2.md>)。
- [本次独立离线复核](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/foundation-independent-audit-2026-11-05.json>)。这是派生诊断记录，不是新真实实验，也不是原实验成绩的改写。
- [原始真实证据目录](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/foundation-live/foundation-calibration-926bfca8-4316-4e5f-936c-03fe5de985bb>)，包括 plan、execution、grading、summary、completion、事件和封存产物。

`runs/` 被 Git 忽略。若在另一台机器接手，需要迁移证据目录并核验已有哈希；只有代码仓库不等于拥有原始证据。证据缺失时仍可做通用工程修复，但不得声称已重新核验历史产物。

Pi 保持 0.57.1，QuickJS 保持 0.31.0，沿用锁文件。全部模型调用继续经过公共 PiRuntime，不修改 node_modules，不绕开计量，不自动换模型。不要输出 `.env`、密钥或认证头。默认 demo、测试和本阶段全部验证保持离线。

**二、已经确认什么，尚未确认什么**

| 项目 | 已确认事实 | 判断边界 |
| --- | --- | --- |
| 实际交付 | 六次历史认领快照中，helper 提交并公开接受 3/6，owner 整合 1/6，根任务独立通过 0/6 | 已出现真实交付与整合；这六次没有重新执行自主发单和竞标 |
| 原始参数完整性 | 七次参数无法严格解析，却报告 `tool_calls` 和 DONE；六次 reported output 为 2048，另一次为 8192，全部被新底座拦截 | 输出上限与这批异常密切相关；不能据此指定上游某个组件为唯一原因，也不能外推到全部历史故障 |
| 无效调用循环 | 第 5 次尝试中，另有 25 次完整 JSON 工具请求，均为 `edit_file({})`；原始长度和哈希匹配空对象，实际 schema 缺四个必填字段 | 可以定位这些请求为何不能编辑；没有完整历史反馈记录，不能断言模型没有收到错误或为什么没有纠正 |
| 整合版本错误 | 第 8、11 次的新 helper 源码语法有效、公开通过；owner 两次都引用第 187 行括号错误拒收，该错误属于旧 owner 草稿 | 拒收理由对应错误版本已确认；混合输入造成模型混淆是强假设，仍需输入对照验证 |
| 语义错误 | 第 6、7、8、11 次正式交付都通过原公开样例，但均独立失败；公开规格补测也能复现错误 | 不必读取隐藏测试就能证明代码不完全符合题意；不能把公开通过解释成正确 |
| 工程能力 | 原轮次 106 项测试及离线夹具通过，严格写入保护、版本编辑、凭据完成和统一预算已实现 | 工程测试通过不等于模型能力，也不证明合作收益 |

第 5 次尝试共使用 32 次调用，约 176 秒，根时间上限 600 秒；没有成功修改或提交。这个例子的直接限制是无效调用耗尽次数，而非总时间用尽。不要把延长总时间当作此故障的充分修复。

两份被错误语法理由拒收的 helper 产物，也确实存在语义问题。即使把这两次全部自动整合，本轮仍不会因此得到正确答案。不要为了改善整合率取消 owner 的拒绝权。

本交接补充了上一份报告的第 82 行判断：那 25 次错误已能缩小到空参数调用及缺必填字段，不再笼统写成“原因未知的完整 JSON 工具错误”。保留原报告作为历史记录，在新的修复报告中注明补充证据。

**三、需要修改的代码范围**

以下是职责分配，不要求机械地把全部逻辑塞进已有文件。新增辅助文件可以，但必须接入真实调用路径。

| 文件 | 主要修改 |
| --- | --- |
| [pi-runtime.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/runtime/pi-runtime.ts>) | 在公共工具循环记录并分类完整性、schema、预算及执行错误；把结构化诊断送入后续请求；实现有界恢复；保留实际用量 |
| [integrity-stream.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/runtime/integrity-stream.ts>) | 保留原始完整性判断，补足诊断关联信息；不得把残缺参数的容错空对象当作真实空参数 |
| [wire-stream.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/runtime/wire-stream.ts>) | 保留单逻辑调用单 HTTP、结束原因和 usage；只在必要时补脱敏传输诊断，不加入隐含重试 |
| [artifact-runtime.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/runtime/artifact-runtime.ts>) | 连接公共诊断和产物恢复状态，传递真实阶段剩余资源；恢复不重置根预算 |
| [artifacts.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/services/artifacts.ts>) | 新增不提交的检查能力、按哈希记录诊断、对外提供验证后的候选事实；保持提交凭据和身份边界 |
| [code-executor.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/services/code-executor.ts>) | 复用隔离执行器运行自拟输入；保持输入只读、时间/内存/输出限制及取消 |
| [artifact-strategies.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/strategies/bounty/artifact-strategies.ts>) | 分离代码阶段与整合阶段的上下文；以真实交付凭据构造候选输入；同步 fixed、bounty 和 snapshot 三条整合路径 |
| [v2-protocol.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/src/strategies/bounty/v2-protocol.ts>) | 核对旧协议使用者；新增产物整合 schema 时，不直接破坏旧 `IntegrationSchema` 的调用方 |
| [foundation.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/evaluation/foundation.ts>)、[foundation-run.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/evaluation/foundation-run.ts>) | 把新能力和配置接到三种方法的真实入口，冻结新 profile、检查额度和提示词版本 |
| [foundation-calibration.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/evaluation/foundation-calibration.ts>) | 为下一轮建立独立版本计划或新增入口；现有计划固定十二次，不能直接复用来执行新矩阵 |
| [summarize-foundation.py](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/evaluation/analysis/summarize-foundation.py>) | 汇总各层失败、恢复效果、自拟检查和版本对应，不改旧 grading |
| [foundation.test.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/tests/foundation.test.ts>)、[runtime.test.ts](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/tests/runtime.test.ts>) | 增加下述必要回归；可以拆分为新的测试文件 |

公共事件外层继续使用已有版本约定。新事件和字段应说明语义，不能将旧 `toolCalls` 从请求单位悄悄改成成功执行次数。若公共类型或凭据语义必须变化，明确版本和迁移；本任务通常不需要改动已有 ArtifactReceipt v2 的完成语义。

**四、修复 R1：工具错误必须可识别、可恢复、可停止**

当前 `ArtifactService.tools()` 的 catch 只能记录进入工具实现后的错误。Pi 的参数 schema 校验可能先于 `tool.execute()`，因此仅改该 catch 捕捉不到 `edit_file({})`。当前 `pi.tool_execution_end` 又只记录 `isError`，缺少可分析的错误信息。

请在公共运行层完成以下行为：

1. 保留 wire 完整性验证，然后按实际注册工具 schema 校验完整参数。校验失败不能执行工具副作用。可以在进入 Pi 执行前预检，或结合 Pi 的错误事件归一化；验证规则必须与实际参数接收规则一致，不能通过宽松转换让坏参数通过。
2. 每个工具请求产生一份可关联的诊断，至少含 `taskId/workUnitId`、actor、logicalCall、toolCallId、toolName、错误阶段、稳定错误码、参数摘要、缺失字段或字段路径。参数摘要优先使用长度、哈希和字段名，不默认存完整代码或对话。
3. 错误类别至少区分：原始 JSON 不完整、schema 不合法、未知工具、旧 baseHash、operationId 冲突、预算拒绝、取消、工具执行错误。可使用 `WIRE_ARGUMENTS_INVALID`、`TOOL_SCHEMA_INVALID` 等命名，但它们是本任务拟新增的标识。
4. `edit_file({})` 的反馈必须明确指出缺少 `baseHash`、`operationId`、`mode`、`text`。允许提示模型从当前状态读取真实哈希、改用短片段；不要代替模型补代码、伪造参数，或从隐藏答案生成修复。
5. 保留一份有界的最近诊断，在下一次正常模型请求中提供。不能只写日志却不进入模型上下文。相同诊断在预检和 Pi 事件中出现时，用 toolCallId 去重，避免计算成两次失败。
6. 区分“参数 JSON 完整”“schema 合法”“获得预算授权”“工具实际执行”“文件改变”。完整性授权不等于参数合法，工具生命周期开始也不等于成功写入。

特别注意：wire 解析失败时当前适配器可能以 `{}` 占位，但原始增量仍保留。它应被记为原始 JSON 异常；只有原始字节确实是 `{}` 的请求，才记为空参数 schema 错误。

建议采用下面的最小恢复策略，实施时将阈值写入可冻结配置：同一工作单元、同一产物版本，连续两次出现同类无效工具请求，向下一次模型请求附加一次结构化恢复提示；若下一次仍重复同类无效请求，结束该工作单元并返回 `tool_recovery_exhausted`。这意味着该序列允许三次无效请求，不允许继续消耗二十多次。

重复识别至少结合工具名、错误码、缺失/非法字段和目标版本。仅更换 toolCallId 或 operationId 不应清空计数。`get_state` 成功也不代表已经修复编辑参数；成功的有效编辑可以解除对应故障状态。普通公开测试失败、首次有效检查和不同的新测试，不应被误当作参数错误循环。

该策略只控制无效调用的恢复，不能强制发悬赏。策略层收到阶段失败后，依已有公开状态自主决定继续、求助、换帮手或停止；所有后续动作仍消耗同一根预算。single 必须获得同样的诊断和恢复机会。

若 Pi 在某类传输错误后已经终止整个工作单元，不要暗中重启 Agent。保留明确的阶段失败和恢复状态，由现有调度层决定下一工作单元。新增任何重启行为都要计入派发与调用，并在计划中声明。

**R1 验收：**通过真实 Pi 工具循环和本地合成 SSE，证明空参数被识别、诊断可见、无文件副作用；脚本下一步改为合法参数时能继续；脚本持续重复时按阈值终止。不能仅直接调用 `service.edit()` 的单测就认为覆盖了该问题。

**五、修复 R2：整合只评估明确标识的候选版本**

当前 `execute()` 把 `state(owner)` 无条件附加到整合提示末尾；这个 state 含旧源码、旧语法错误和“修复当前草稿”的 pending 提示。`integrate(ref)` 同时把 helper 新源码放在前文，造成两个版本和两套任务指令混在一起。

请拆出专用的整合上下文构造函数。代码执行、求助决策、整合决策不再统一追加同一份完整恢复状态。整合输入的核心结构建议如下；这是接口草案，不是已存在的 API：

```ts
type IntegrationInput = {
  originalTask: string;
  currentOwner: {
    role: 'current_owner_draft';
    hash: string;
    syntax: SyntaxDiagnostic;
    // 若需比较旧源码，放在这里；不附带“下一步修复旧草稿”的指令。
    source?: string;
  };
  proposedCandidate: {
    role: 'proposed_helper_delivery';
    ref: string;
    hash: string;
    source: string;
    receiptId: string;
    syntax: SyntaxDiagnostic;
    publicCheck: { artifactHash: string; passed: boolean };
  };
  resources: unknown;
};
```

该输入由服务验证后的事实构造，不接收模型自报的 `syntaxValid`、`passed` 或签名。核对 ref、源码哈希、凭据、actor、目标和对应检查结果；不匹配时在进入决策前报错，不能让模型来猜哪一份有效。

建议将 `integrate(ref)` 改为接收实际 ArtifactReceipt 或等价的可信交付对象。同步修改 fixed 的最终交接、普通 bounty 的 accepted 路径和 snapshot 恢复路径，避免只修其中一条。

产物整合决策至少返回 `action`、`candidateHash`、`reason`，并可新增明确的理由类别。建议新增 `ArtifactIntegrationSchema`，放在成员层单独文件或现有协议文件中；保留旧 `IntegrationSchema`，直至其全部旧使用者显式迁移。

调度器必须检查返回的 candidateHash 等于待评估候选哈希。引用旧哈希属于协议错误，不能整合，也不能记成一次有效候选审查。保留 owner 因语义担忧、信息不足或认为当前版本更合适而拒绝的权利。语法诊断由执行器提供，模型的自然语言判断不能覆盖服务事实。

不要尝试用简单关键词匹配来“证明”自然语言理由正确。哈希校验能够阻止引用错误对象，却不能证明模型理解了代码。离线测试负责验证输入分离、可信事实绑定和执行边界；真实输入对照负责观察模型是否仍把旧错误当作新候选的问题。

本轮维持整合决策单次调用上限。若返回不合法 JSON、错误哈希或其他协议错误，明确记录并按策略返回，不能隐含追加“再问一次”。后续若增加修复决策机会，应先调整并冻结所有受影响方法的预算规则。

**R2 验收：**构造 owner 旧版语法错误、helper 新版语法正确的场景；检查完整序列化输入、候选哈希和服务事实；分别覆盖合法整合、合法语义拒绝、错误哈希、伪造/过期凭据和取消。合法拒绝后 owner 内容保持不变；合法整合后 root 凭据绑定实际新版本。

**六、修复 R3：允许检查后继续工作**

保留 `check_submit` 的现有契约：真实编译、执行不可变公开样例、成功后签发凭据并立即结束工作单元。不要把它改成“先提交再继续修改”。

新增一个所有方法共用、不提交的检查工具，例如 `run_checks`。建议参数如下，名称可调整，行为必须明确：

```ts
type RunChecksArgs =
  | { expectedHash: string; mode: 'public' }
  | {
      expectedHash: string;
      mode: 'custom';
      cases: Array<{ input: JsonValue; expected?: JsonValue }>;
    };
```

`public` 模式只运行原有不可变公开样例；`custom` 模式执行 Agent 自己提供的输入，可返回实际输出及与其自拟 expected 的比较。`expected: null` 是合法期望值，不能用真假值判断它是否存在。没有提供 expected 时只报告观察结果，不能标成通过。

必须明确区分期望值来源：`immutable_public_spec_examples` 与 `agent_supplied_expectation`。自拟 expected 可能写错，比较相符只说明与该期望一致，不能签发“任务正确”结论，也不能代替独立评分。需要共享给 owner 的测试证据必须显式传递，并绑定候选哈希；不自动共享私有会话。

建议最小边界为：每次 custom 调用 1–8 个 JSON 输入，每个根任务累计最多 64 个 custom case；总输入字节、单项输出和执行时间继续受执行器限制。阈值在新 profile 中固定，三方法一致，计数跨 actor、阶段和恢复工作单元共享。若调整这些建议值，在冻结计划前说明理由。

每次工具请求继续消耗公共工具请求单位；额外记录 custom case 请求数、实际执行数、超限拒绝数和耗时。为 custom cases 单独维护根级计数，不把一次批量工具调用虚报成多个模型调用，也不因换帮手重置额度。

复用 QuickJS 执行器，不增加宿主 eval、shell、文件或网络桥。执行时对当前源码拍摄不可变快照并校验 expectedHash；结果始终绑定被检查的哈希，若期间工作版本变化，结果必须标为非当前或拒绝作为当前检查。取消和执行超时须受工作单元及根剩余时间约束。

`run_checks` 无论通过或失败都不得发布文件、签发完成凭据、结算悬赏或结束工作单元。允许这样的实际轨迹：

```text
edit_file → run_checks(public) → run_checks(custom)
→ 根据结果局部修复 → 再检查 → 明确调用 check_submit
```

更新 `get_state` 的 allowedActions、按哈希记录的最近检查和剩余 custom case 额度；更新代码阶段说明，让 Agent 知道可以先检查再提交。不要强制要求每题额外调用检查：已有正确简单任务仍可直接提交。

**R3 验收：**检查完成后没有 receipt，下一轮确实还能修改；正式提交仍必须通过原服务验证。相同能力经 single、fixed、bounty 的入口可见，不能只给 bounty 增加测试工具。

**七、公开规格回归材料**

以下四例来自[公开题目](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/evaluation/fixtures/cooperation-dev-v2/problems.json>)，已用于独立离线诊断。将它们放入新的开发回归文件，例如拟新增的 `evaluation/fixtures/foundation-repair-public-regressions.json`；不得改写原冻结数据和原评分。

| 用例 | 输入 | 预期 |
| --- | --- | --- |
| copy-null | `{"document":{"a":null},"ops":[{"op":"copy","from":"/a","path":"/b"}]}` | `{"ok":true,"value":{"a":null,"b":null}}` |
| move-value-to-root | `{"document":{"x":1},"ops":[{"op":"move","from":"/x","path":""}]}` | `{"ok":true,"value":1}` |
| preserve-own-proto-key | `{"document":{"__proto__":{"x":1}},"ops":[]}` | `{"ok":true,"value":{"__proto__":{"x":1}}}` |
| reject-noncanonical-index | `{"document":["a","b"],"ops":[{"op":"replace","path":"/01","value":"z"}]}` | `{"ok":false}` |

`__proto__` 用例应从 JSON 文件或 `JSON.parse` 构造，不能用会改变对象原型语义的 JS 对象字面量替代。原始 no-op seed 能在相同执行器中保留该属性，可作为执行环境对照。

复核结果：第 6、7、8、11 次正式产物均丢失自己的 `__proto__` 键；第 8 次还接受 `/01`；第 11 次还错误拒绝复制 null 和移动到根。它们均通过原五个公开样例。历史 artifact 封存后不再修改；在离线回归里断言这些旧产物能复现已知错误，而非要求历史错误产物现在通过。

这四例属于已经公开分析过的开发材料。若在新真实计划中直接提供给 Agent，必须为全部方法提供同样内容并冻结为新任务版本；若只用于离线工程诊断，则不自动注入真实提示词。不得随后把它们宣称为未见测试或泛化证明。

自拟测试能力的价值，应在新任务或未公开的独立保留集上检验，不能仅靠把这四个答案写进提示词后通过旧题来证明。

**八、离线验收矩阵**

新增测试应针对实际失败边界，不追求单纯增加数量。下面的项目全部需要明确证据：

| 编号 | 场景 | 必须观察到的结果 |
| --- | --- | --- |
| T1 | 本地 SSE 返回残缺 JSON，却有正常 tool_calls 标记 | 拒绝副作用；归因为 wire 参数异常；保留 usage，不伪装成普通空对象 |
| T2 | 真实 Pi 工具循环收到完整 `edit_file({})` | schema 错误含四个必填字段；没有文件改变；诊断与逻辑调用关联 |
| T3 | T2 后脚本模型发出合法短编辑 | 下一请求包含恢复信息；合法编辑执行；没有隐藏 HTTP 重试 |
| T4 | 空参数持续重复 | 按冻结阈值结束阶段；改 operationId/get_state 不绕过计数；保留全部消耗 |
| T5 | 正常只读检查、不同自拟测试、可修复的语义失败 | 不误触发“重复无效参数”终止 |
| T6 | 旧 owner 无效、新 helper 有效 | 整合输入明确分开角色、源码与诊断；候选检查哈希正确，无旧 pending 指令混入 |
| T7 | 整合 JSON 引用旧哈希/假凭据/旧凭据 | 不导入、不产生 root receipt，错误可区分；合法语义拒绝仍被允许 |
| T8 | 合法整合与提交期间取消 | 保留原有提交前后语义；不能凭文件存在或自然语言补成功 |
| T9 | run_checks 通过/失败/无 expected/null expected | 结果与来源标识正确；没有提交；还能继续修改；null 不是“未提供” |
| T10 | 检查旧哈希、检查时取消、超时、过大输入、根 case 额度耗尽 | 明确拒绝或中断；不重置额度，不执行超额副作用；结果不冒充当前版本 |
| T11 | 自拟测试只读与隔离 | 不改变候选文件、输入、公开样例或其他 actor；无宿主能力泄露 |
| T12 | 三方法实际入口 | 相同工具 schema、执行限制和根预算；owner/fixed/snapshot 的整合分支均覆盖 |
| T13 | 历史正式产物的公开规格复核 | 校验封存哈希后复现已知错误，执行环境对照正确；不读取隐藏用例 |
| T14 | 缺少显式 live opt-in、重复执行或源码/config 不匹配的新真实计划 | 在任何模型请求前拒绝；离线 dry-run 不需要真实密钥；执行 Agent 只有获得用户对该计划的授权后才能启用 live opt-in |

T1–T4 至少有一组经过本地 HTTP SSE 服务、wire 适配器、integrityStream、Pi Agent 参数校验和实际工具包装器，不能全部使用直接方法调用或 trusted-mock-object 替代。HTTP 仅指本地测试服务，真实 provider 请求必须为零。

检查恢复提示的测试，应该观察下一次实际发出的本地请求或 mock stream 接收的上下文；只检查某个构造函数生成了字符串，不足以证明已经接线。

新诊断和新增检查同时覆盖成功与失败路径。不要将检查失败后的程序自动改成已知参考解，以制造一次真实成功；参考解只能作为明确标记的离线夹具。

**九、实施顺序和可运行验证**

先做 R1 的诊断与有界恢复，再做 R2 的版本输入和整合协议，然后做 R3 的不提交检查工具。每步补相应回归。最后统一更新提示词、入口、fixture、分析脚本与公共契约，避免出现“工具实现了，但真实策略没有注册”的情况。

允许按诊断恢复、整合输入、检查能力、评测和文档拆成可审阅提交。修改公共行为后按仓库要求运行 check/demo，最后完成一次覆盖最终源码的完整检查。不要只引用修复前的 106 项测试结果。

使用 Node 22/24。以下均为离线命令；必须在仓库根目录执行，保持 mock 配置。若使用现有临时工具链，先确认其路径存在；不修改系统 Node。

```sh
cd '/Users/somers/Documents/ChatGPT/NLP-course project/NLP'
npm run check
npm run demo
npm run example:member

npm run evaluation:artifact -- --method single --config configs/bounty/code-mock.json --fixture --out runs/foundation-next-offline-single-UNIQUE
npm run evaluation:artifact -- --method fixed --config configs/bounty/code-mock.json --fixture --out runs/foundation-next-offline-fixed-UNIQUE
npm run evaluation:artifact -- --method bounty --config configs/bounty/code-mock.json --fixture --out runs/foundation-next-offline-bounty-UNIQUE
```

`UNIQUE` 必须换成未使用标识；这些入口要求新目录。三种方法的 fixture 都要覆盖新检查工具和对应整合 schema，不能仅沿用旧 fixture 后宣称新路径已测。

新计划入口名称、dry-run 命令和精确参数由实现完成后补入交付文档，不能把尚不存在的 CLI 当成现有功能。保留旧计划入口的历史复现语义。原 `foundation-calibration.ts` 固定十二次及条件门槛，新矩阵需要独立版本和验证，不能靠手工多跑入口绕开尝试上限。

无需运行付费模型验证“本机密钥是否可用”。离线评分器可以作为独立命令检查离线夹具，评分内容不得进入 Agent 的运行上下文。不要读取隐藏用例以决定实现、提示词、求助触发或候选版本选择。

**十、什么条件下才能继续真实实验**

分三个阶段验收。代码完成、真实链路可靠和合作有效是三个不同结论。

**阶段 G0：允许申请小型真实校准。** 下列条件全部满足后，提交新计划供用户授权：

- R1–R3 已实际接入，T1–T14 有可定位的离线证据；最终 `npm run check`、demo、成员示例和三方法离线入口通过。
- 所有离线验证没有真实 provider 请求；没有破坏严格参数检查、原子版本、凭据真实性、取消或统一资源账本。
- 新增公开回归与旧实验数据分开；旧 seal、产物、plan、grading 未改写；修复前后的版本与配置可定位。
- 对新检查额度、重复错误阈值、候选整合 schema 和阶段提示词完成版本冻结；single/fixed/bounty 使用同一公共能力。
- 新真实计划已经具体列出每个试验单元、顺序、源材料、调用上限、时间上限、输出上限、整体上限、停止条件、评分时机和输出目录。不得遗留影响比较的待定参数。
- 源码、测试、配置、任务和提示词处于可复现的冻结状态。用户随后授权这份具体计划；旧十二次授权不自动延续。

离线全部通过不要求提前证明真实模型能解对所有题。G0 的作用是避免带着可复现工程缺陷花钱；真实模型的行为和正确率需要下一阶段观察。

**阶段 G1：仅做小型诊断校准。** 推荐以下最多六个试验单元作为新计划起点，实施 Agent 可以在授权前提出调整并说明原因：

| 单元 | 内容 | 目的与上限 |
| --- | --- | --- |
| A1–A4 | 第 8、11 次的两个公开候选场景，各做一次旧整合输入和一次新整合输入 | 共 4 次单调用决策；同模型、同候选、同执行器事实，唯一主要变量是整合输入结构；每次 1024 输出、30 秒 |
| B1 | 原始 Patch 起点运行一次新底座 single | 检查完整工具使用、检查和交付；最多 32 调用、600 秒、代码输出 8192 |
| B2 | 一个预定历史合同快照运行一次 helper 和可选 owner 整合 | 检查恢复与交付；helper 最多 12 调用/180 秒，owner 最多 1 调用/30 秒；代码输出 8192，整合输出 1024；带入历史消耗且根不超过 32/600 |

按上述方案，最多六个试验单元，新增模型调用最多 `4 + 32 + 12 + 1 = 49` 次；单逻辑调用单 HTTP 的约束继续生效。49 是上限，不是必须花完的额度。新入口必须同时限制试验单元总数和新增调用总数，不能只有每题上限。

A 组重建公开候选上下文时，可以离线重新编译、执行原公开样例并产生本次诊断所需的真实验证记录；不能伪造旧服务签名，不能把它统计为一次新解题成功。旧输入条件也使用当前安全的公共运行层，不恢复旧的不安全写入路径。A 组两份候选都存在语义错误，合法语义拒绝不算失败；观察重点是是否引用正确版本，是否继续编造旧版语法错误。

A 组两条件使用同一个新版输出 schema，并提供相同的候选标识、源码和执行器事实；旧条件保留原有混合布局，新条件按版本明确分组。这样比较的是上下文组织方式，不是逐字重放历史请求。不得因为旧条件没有 candidateHash 可读、或只给新条件增加验证信息，制造一个必然失败的对照。四次决策只提供局部机制证据，不支持统计显著性结论。

B1 与 B2 的起点不同，所以不能用二者分数比较 single 与 bounty。B2 仍是认领点恢复，不能据此声称重新验证了自主发单。两次 B 单元只提供诊断证据，不能代表稳定成功率。

停止规则必须写进新计划：认证失败立即停；源码/config/封存哈希不符、越权副作用、预算越界或错误凭据立即停；连续三次明确服务故障停。A 组新输入若仍明显引用旧版语法错误，记录结果并停止进入 B 组，回到离线分析。普通内容错误按计划进入失败分母，不能为了拿到成功而追加尝试。

所有独立内容评分在计划停止或全部运行结束、产物封存后统一执行。保存全部尝试、取消、未运行项和已知费用信息；usage 不可用时标 unavailable。未获得正确交付时，指出剩余故障层，不修改同一计划继续抽样。

G1 后分别回答：空参数重复是否被有界恢复或停止；模型是否实际使用新的检查能力；整合是否引用正确候选；实际提交是否语法有效；公开检查是否通过；独立内容是否通过。不能用一个“成功率”混合这些层次。

**阶段 G2：允许准备合作方式比较。** G1 没有暴露未解决的基础设施故障后，才准备独立的新比较计划。正式比较至少包含同底座、同模型、同工具能力、同根预算的 single、fixed、bounty。阶段资源分配可以体现方法差异，但必须预先声明。

先用从原始任务开始的小型 pilot 观察自主求助、竞标、交付与整合；保持自愿，不用隐藏结果触发，不强制发单。记录完整分母和零求助情况。只有实际观察到“自主求助—认领—交付—整合—独立正确”的轨迹，才称完整成功链路得到验证；没有发生时如实报告，不因等待它出现而无限追加实验。

如果系统稳定而所有方法仍在 Patch 上失败，先将问题归入任务能力/语义验证研究，制定新的开发方案；不要继续把每次内容错误都解释为底座故障，也不要筛掉难题制造成绩。若多 Agent 与 single 一起改善，优先将共同收益归于新公共能力，再分析方法间额外差异。

“不丢失性能”需要在预先冻结、与开发材料分开的任务上做配对比较，报告通过率差值、不确定性、调用与 token 成本。若采用非劣效标准，先明确用户接受的退步幅度和判定方法；少量题同分不能证明不降性能。本轮修复任务不承诺这一研究结论。

**十一、最终需要交付的材料**

1. 实际代码改动清单、提交标识和兼容说明，明确 R1/R2/R3 分别落在哪些函数与调用路径。
2. 离线验证报告，逐项对应 T1–T14，附最终 check/demo/入口结果、日志路径、实际测试数量和零真实请求证据。
3. 新的公开规格回归文件及可重复的离线审计入口，保留历史产物哈希和 expected/actual；不提交密钥，不覆盖旧报告。
4. 更新后的公共能力文档，说明 run_checks、错误反馈、恢复阈值、整合输入及所有预算含义。明确哪些接口新增、哪些原语义保留。
5. 新真实校准计划和可用命令，含版本、矩阵、最多新增调用、终止规则、评分时机和哈希校验。准备完成后再向用户申请该计划的执行授权。
6. 一份简洁交接结论：已修复并离线验证的事项、仍需真实观察的事项、尚未定位的上游问题、未完成工作及其具体阻塞。

本轮不顺带实现历史策略演化、并行、GAIA、AgentBench 或奖励系统。后续可以研究让 helper 专门寻找最小反例或审查某条规格；当前先提供所有方法公平可用的验证能力，并证明它确实接到了模型工作流程。
