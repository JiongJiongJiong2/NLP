# 执行交接：多来源文本证据检索、核验与汇总

日期：2026-11-08，Asia/Hong_Kong。接手目录：`/Users/somers/Documents/ChatGPT/NLP-course project/NLP`。

本文供另一个执行 Agent 在现有平台上推进成员项目。**保留公共平台，结束当前代码核验收益试点，新增一个边界清楚的文本证据任务模块。先验证交付和互补价值，再决定是否开展自主路由与记忆收益实验。** 不调用 Codex subagent，不创建额外聊天。该限制针对开发执行过程；受测平台内的 owner/helper 仍按获准计划经公共 HKGAI/DeepSeek runtime 调用。

本文是执行设计，尚未实现新模块、接入新数据或运行新实验。文中的新增文件名、类型和 CLI 均为拟议接口；现有可运行命令与待实现命令分别标注。编写本文不构成新增付费模型调用、推送或合并的授权。接手者获得实施指令后，应先完成本地实现、离线验证和具体实验计划，再按用户已经明确授权的范围执行；需要新调用授权时，只在可审查计划完成后确认一次，不为计划内正常步骤反复请求批准。

## 1. 转向依据与本次目标

### 1.1 已知事实

撰写时个人分支为 `ZiruiHuang`，HEAD 为 `522458f`，工作区干净。接手前重新核对，若源码变化则以实际接口为准，保留用户及其他成员的修改。本文没有重新运行工程测试。

最新真实实验是 `evidence-live-pairs-v1`，执行源码 `4c0a6c3`。六道开发题的自检和同伴路径最终均正确；自检 41 次调用、371.6 秒，同伴 51 次调用、473.3 秒。正式观察交付为 3/6 对 2/6，没有同伴独有的最终正确案例。详见[真实结果](evidence-help-live-results-2026-11-08.md)。

当前核验两路都使用新会话工作单元和相同核验指令，没有验证个体经验或专长差异。不能据此宣称多 Agent 普遍无效，也不能继续把当前代码核验收益当作已有事实。原试点按既定去留条件结束，保留全部记录。旧 A3 和 G1/G2 不再是新文本模块的统一前置任务；仅在实际复用的能力存在问题时，针对该能力处理。

### 1.2 新研究问题

> 在相同公开资料、模型、工具和整题资源上限下，把明确的证据缺口交给同伴，能否提高完整任务通过率？新增证据何时值得交接成本？

第一轮只回答固定分工在新任务上是否具有可观察价值。第二轮才比较自主请求与固定分工。记忆功能满足课程要求，但复杂经验演化不用于挽救一个尚无互补收益的机制。

主要交付是能够接收文本任务、检索冻结资料、交回可追踪证据、由 owner 完成判断与最终文本输出的系统，以及对其适用边界的实验记录。不得承诺普遍提升、全局最优人数或首次提出按需协作。

### 1.3 明确不在最小版本内的工作

不更换 Pi 或模型调用通道，不升级锁文件，不重建平台，不重写公共 CLI，不加入浏览器自动化或复杂文档解析，不做开放网页可信度判官，不训练权重，不做拍卖定价或信用优化，不实现真正并发。外部 benchmark 只有完成 adapter、评分映射和端到端验证后才可列为已支持。

课程层面的互联网搜索、HITL、Git 和其他成员功能按团队实际分工交付；本模块不能被描述成已经覆盖整份课程要求。

## 2. 开工检查与现有代码边界

先读 [AGENTS.md](../../../AGENTS.md)、[开发契约](../../development-contract.md)、[研究契约](../../research-contract.md)、[现有核验用法](evidence-help-usage-2026-11-08.md)。本交接文件中的具体新需求不改变其他成员的研究路线。

以下命令已经存在，须在仓库根目录、Node 22 或 24 下执行。不要自动切换分支、pull、reset 或 clean。

```sh
git status --short --branch
git log -5 --oneline
node --version
npm run check
npm run demo
npm run example:member
```

若系统 Node 版本不符，先寻找已安装的合适工具链；不要通过升级公共依赖解决本地 Node 版本问题。记录实际命令、版本、退出码和日志。现有报告中的测试数量不能替代本轮结果。

### 2.1 可直接复用与必须区分的能力

| 现有位置 | 实际能力 | 本轮使用方式与边界 |
| --- | --- | --- |
| `src/core/runner.ts` | `runExperiment`、唯一任务 ID、统一调度、文本根结果验证 | 新策略通过 `RunOptions.strategy` 注入。全部模型工作走 `context.execute`，不在工具内部等待另一次 execute。 |
| `src/core/resources.ts` | 整根调用、工具、派发和时间账本 | 新 runner 传入 `RunOptions.resources`，所有阶段共用一个账户，不按阶段重置。 |
| `src/runtime/pi-runtime.ts` | Pi 工具循环、传输完整性、遥测、工具预检、工作单元完成 | 用 `createTools` 接新工具。`includeBuiltInTools:false`，阻止 `read_shared` 绕过显式交付读取别人的结果。 |
| `src/core/contracts.ts` | `WorkUnitReceipt` / `WorkUnitAuthority` | 可用于 owner yield、helper 正式交回等非根工作单元；签名证明身份和载荷完整性，不证明事实正确。 |
| `src/trace.ts` | 版本为 1 的事件和运行目录 | 沿用 `TraceRecorder`；新事件使用成员命名空间，不修改既有含义。 |
| `evaluation/io.ts` | 排他写入、JSON 字节哈希、封存读取 | 直接复用 `freezeJson`、`readFrozenJson`、`sha256`。 |
| `evaluation/evidence-help-config.ts` | plan/fixture 不加载凭据，live 才加载的组织方式 | 复用配置隔离思路。新配置独立命名，不能改变旧冻结配置。 |
| `src/extensions/contracts.ts` | `MemoryStore` 等扩展契约 | 只有接口，没有自动接线；实现后须记录写入、检索、注入和实际使用。 |
| `src/runtime/artifact-runtime.ts` | 包裹阶段额度和超时的运行方式 | 当前依赖 `ArtifactService`，不直接拿来当通用文本 runtime；参考其包裹方式写薄的成员层 wrapper。 |
| `src/services/artifacts.ts`、`src/services/workspaces.ts` | JS 草稿、QuickJS 检查、`.js` 产物与代码凭据 | 不把文本塞入 `candidate.js` 或伪造代码检查。只借鉴身份、版本、排他写入和取消保护。 |
| `src/strategies/bounty/verification-session.ts` | 版本绑定、显式交回、owner 响应、工作单元凭据 | 当前绑定代码、规则和检查 ID；保留旧类，新增文本 session，不直接替换其 schema。 |
| `evaluation/contracts.ts` | 旧 `local-text` / `quickjs-function` task package | 现有 local-text 不支持输入 artifacts，且环境枚举有限；新模块先用独立版本化契约，避免扩大旧 schema 影响所有调用方。 |
| `evaluation/run-suite.ts` | 现有 suite 与 `sourceIdentity` | 不复制整条旧 code 实验入口。若复用 sourceIdentity 导致加载无关模块，可小范围抽到无副作用 utility，旧导出保留兼容；没有实际需要就不改。 |

两个必须保持的契约：

1. 当前 `context.execute` 是串行队列，`Promise.all` 不会产生并发模型请求。不得报告并行加速。
2. 文本根成功必须来自实际根 runtime。不能把 helper 或 owner 子工作单元的 `taskId` 改为 root，也不能由程序拼造 `status=success`。本轮不新增公共文本产物完成语义。

## 3. 最小任务定义与资料范围

### 3.1 输入与输出

输入为一个高层文本核验/汇总请求、一组公开的待核对目标、一个只读的冻结资料库。目标应来自用户请求，例如核对多个对象是否满足给定条件、提取不同文件中能组合回答问题的事实，或判断一个复合命题哪些部分有支持。

所有最终事实判断以指定资料快照和时间范围为准。`insufficient` 的含义是“本题资料不足以判断”，不等于现实世界中没有该事实。冲突来源如何优先使用，必须由题目的公开规则定义；没有优先规则且不能消解冲突时允许保留不确定。

最终结构化答案采用 `supported | refuted | insufficient` 三种标签，按公开目标逐项输出，并附证据引用和简短解释。可另有公开定义的总体布尔条件或结论；其聚合规则写在题目里，不能由 evaluator 临时决定。公开 targets 表示用户需要的最终验收字段，不给材料位置或执行步骤；owner 可自主细化检索问题。R1 的固定安排不用于证明自主分解和协商能力，后者另行验收。

机器可读结果保存为 JSON，确定性渲染为 `answer.md`；最终交付给用户的是 Markdown/纯文本。JSON 是内部结构化记录，不引入 PDF、Word 或 PPT。renderer 不补写事实，不修改模型的标签、目标、引用或理由。

### 3.2 先用封闭快照，后接实时搜索

最小版本的 `search_corpus` 是对指定资料快照的真实检索，不是互联网搜索。所有方法可访问同一全文库，而非只给单 Agent 一小部分文本。资料可由公开、许可允许使用的来源制作，保留 URL、日期、出处和提取记录。

第一轮不接实时网页：网页变化、检索排名和来源可用性会混入协作比较，也会破坏“资料不足”的封闭含义。以后接互联网搜索时单独版本化，保存每次实际取得的页面快照，并为全部方法提供相同工具能力；不能把本轮冻结资料结果说成开放互联网验证结果。

候选外部题源是 HoVer，但它尚未接入。先完成少量样本的格式、语料获取、证据标注和评分器适配评估，不能只下载 claims 就宣称支持完整检索任务。若适配代价超过本轮范围，使用独立整理并预先验收的公开资料小集，明确其为本地开发/留出验证，不声称新 benchmark。

### 3.3 任务构造与划分

先完成 8 个脚本化工程场景，见第 10 节；它们不进入真实模型成绩。

第一轮建议固定 12 道试点题，6 个 family 各 2 道：4 个 family/8 题具有可分别收集的证据分支；2 个 family/4 题具有较强顺序依赖，作为协作可能无益的对照。总体至少包含 2 道资料不足和 2 道冲突/干扰来源题，这些标签允许与前述结构标签交叉。题目必须要求结合资料，不用只凭常识就能稳定答出的玩具事实作为全部任务。

试点使用不同于旧六道代码题的真实任务。不要把疑点和答案直接写成“检查这句话是否正好有该错误”。任务可给必要的目标字段，但不给 gold 证据位置、推理链、命题真值或正确的帮助请求。

第一轮前登记另一个 12 题留出集合及其 family、题源、封存位置。可先由独立数据准备步骤封存完整题包；调策略时不阅读留出期望。留出 family 必须与开发集隔离，来源文档和关键实体原则上也隔离；确有文档或实体重叠时，逐项披露并限制泛化结论，不能改变 family 定义掩盖重叠。同一文章改写两问不当作两个独立 family。新真实重复不能替代新题。

每题初始建议 2–4 个公开核对目标、6–12 篇短文档，含相关与干扰材料；这是控制实现规模的初值，不是必须增加到该规模才有效，也不是声称这些参数会产生协作优势。开发阶段可以调整规模，冻结计划后不改。

所有题先独立复核其标签与可接受证据。无法预先说明如何评分的开放式写作题不进入最小比较。不要为了让多 Agent 赢而从预跑结果挑题；结构、难度和来源筛选规则先登记，保留所有入选题。

## 4. 数据、证据与结果契约

以下为新成员模块的设计，字段须在实现时用 TypeBox 严格验证并设合理长度上限。`additionalProperties:false`；禁止把 gold、隐藏证据集合或评分解释装入公开 metadata。

### 4.1 公开资料与任务

```ts
type CorpusDocument = {
  id: string;
  sourceId: string;           // 原始出处分组，不是“可信度分数”
  title: string;
  url: string;
  publisher: string;
  publishedAt: string | null;
  retrievedAt: string;
  licenseOrUseBasis: string;
  textSha256: string;
  passages: { id: string; text: string; textSha256: string }[];
};

type TextEvidenceTask = {
  version: 'text-evidence-task-v1';
  id: string;
  family: string;
  split: 'history' | 'dev' | 'test';
  prompt: string;
  targets: { id: string; question: string }[];
  corpusId: string;
  corpusSha256: string;
  asOf: string;
  decisionRules: string;      // 冲突、资料不足与总体结论的公开规则
  limits: { logicalCalls: number; wallTimeMs: number };
};
```

语料按固定 UTF-8 字节归档，换行和段落切分只在导入时规范化一次。引用以文档/段落 ID 和该段文本哈希为准，第一版不做易错的自由字符偏移。文档哈希的段落连接/排序规则、corpus manifest 的序列化规则、目标哈希的字段集合和序列化规则都固定版本，不依赖随意的对象键序。搜索排序、tokenization、分页、截断和返回长度都是版本化的公共条件。

转载和重复页面通过 `sourceId` 与内容哈希识别；两篇转载不是两份独立支持。资料数量不等于事实正确，任务不需要多个来源时也不强迫凑两个引用。

### 4.2 局部委托

```ts
type EvidenceRequest = {
  version: 'text-evidence-request-v1';
  requestId: string;
  rootTaskId: string;
  requester: string;
  targetId: string;
  targetHash: string;         // 规范化目标问题、时间与公开规则的哈希
  question: string;
  progress: string;
  triedQueries: string[];
  alreadySeenEvidenceIds: string[];
  desired: 'find_support' | 'find_contradiction' | 'resolve_conflict';
  corpusSha256: string;
};
```

请求说明当前缺什么及验收内容，不要求“重新解整题”。`find_support` 表示搜索方向，不要求必须找到支持；找不到或找到相反证据都可以诚实交回。第一版不设置竞价、信用奖励或“越自信越先接单”。

### 4.3 证据交付

```ts
type EvidenceReference = {
  docId: string;
  passageId: string;
  passageSha256: string;
};

type EvidenceDelivery = {
  version: 'text-evidence-delivery-v1';
  id: string;
  requestId: string;
  rootTaskId: string;
  actor: string;
  workUnitId: string;
  corpusSha256: string;
  targetHash: string;
  status: 'evidence_found' | 'no_evidence_found' | 'insufficient_information';
  evidence: {
    id: string;
    reference: EvidenceReference;
    quote: string;            // 服务按 reference 填入，不接收模型伪造的 quote
    sourceId: string;         // 服务从公开语料填入
    relation: 'supports' | 'contradicts' | 'background'; // 模型假设
    explanation: string;      // 模型解释，尚未独立验真
  }[];
  queryIds: string[];         // 服务保存的真实检索/阅读记录
  summary: string;
  provenanceValid: true;      // 只说明来源和访问链真实
  semanticVerdict: 'not_evaluated';
};
```

模型调用 `return_evidence` 时只提交引用、关系解释、检索记录 ID 和摘要；服务补齐引文、出处、实际 actor/工作单元及版本。必须验证引用确实被该 actor 在该次工作中读取，或按预先定义的显式已交付引用规则获得，不能凭猜测 passageId 构造已观察证据。

`no_evidence_found` 也须绑定至少一次实际 search/read 记录及搜索范围；它证明尝试过该范围，不证明资料库乃至互联网没有证据。`insufficient_information` 可说明请求含糊或范围不够，交回理由；不把正常负结果算作传输故障。

helper 只能写自己的工作笔记和交付区，不能修改 owner 草稿或完成根任务。禁止自动按 `relation=supports` 发奖励、判真或修改最终结论。

### 4.4 owner 响应与根答案

owner 对每份已交付报告显式记录 `adopt | reject | unresolved` 和理由；所有状态都合法。目标、时间或规则发生改变时，旧报告标为过期，采纳前须重新核对与新目标的对应关系。资料快照变化直接属于新实验，不能在同根任务里偷换。

最终 `TextEvidenceAnswer` 包含 `version`、`taskId`、`corpusSha256`、逐项目标的 `label / evidenceRefs / explanation`，以及题目要求的总体结论。逐项目标必须完整且唯一，不能省略难题。根阶段可引用 owner 自己读取的材料和正式交付材料，不得引用 helper 尚未交付的私有记录。

最终 JSON 只接受实际根 runtime 返回的答案。保存原文、解析结果和引用核验结果；解析失败按规则失败，不截取“看起来正确的一段 JSON”当作正式答案。Markdown 由这个正式 JSON 确定性生成。`TaskResult.status=success`、JSON 合法、引文真实、证据支持结论、整题独立通过分别报告。

## 5. 检索服务、私有状态与最小工具

### 5.1 检索服务

新增只读 `CorpusStore`。第一版使用确定性的本地词项检索，例如带固定分词规则的 BM25 或简单可解释的词项排序。无需向量数据库、额外 embedding API 或新的付费服务。排序算法选定后记录版本；每次 search 保存 query、实际返回的文档/段落 ID、排序、截断范围、耗时和 corpus hash。

结果分数只表示检索相关性，不标注 gold、正确来源或独立验真结果。使用固定 tie-break，例如 `docId/passageId` 字典序。`read_passage` 返回冻结段落全文及 provenance；不能接受任意 URL 或宿主路径。全部方法具有相同 search/read、分页和资料访问上限。

默认 `search` 每次最多 5 个段落摘要，每段摘要最多 600 个 Unicode 码点；`read` 每次最多 3 个完整段落，每段导入上限建议 4000 个码点。完整段落不可被摘要永久替代，仍可由 read 取得；若导入文本超过上限，先在数据准备期合理分段。字符上限不是 token 上限。

搜索缓存必须按 corpus/version/query 参数正确绑定，默认每次根任务重置；不要让后运行的方法无记录地享受先运行方法的 warm cache。检索不在后台自动调用模型。

### 5.2 工具契约

工具名是拟议名称，可在实现时合理调整，但交付文档必须列出实际 schema。优先保持少量、清楚的工具。

| 工具 | 可用角色 | 行为与限制 |
| --- | --- | --- |
| `search_corpus` | owner、helper、自检角色 | 只检索本题允许的完整语料，写入该 actor 私有检索记录。 |
| `read_passage` | 同上 | 读取指定公开段落，服务记录实际文本哈希和阅读身份。 |
| `save_progress` | 各自角色 | 保存结构化私有笔记：已覆盖目标、已见材料、待核实事项及草稿；不会公开或判真。 |
| `end_research` | owner 研究阶段 | 用 `continue_self / request_peer / finalize / stop` 结束该工作单元，附真实状态及必要请求；不提交根答案。 |
| `return_evidence` | 被指派 helper/显式自检单元 | 通过服务验证并正式交回，立即终止该工作单元；不签发正确性结论。 |
| `respond_to_evidence` | owner | 显式采纳、拒绝或保留不确定，绑定当前目标和报告版本。 |
| `validate_answer` | owner 根阶段 | 只检查 schema、目标覆盖、引用来源/版本和可见性；不判断支持关系、隐藏标签或完整性真值。 |

owner 根阶段也具有 search/read/save/response 能力，可以自行补足或纠正结果。不能为了突出帮手作用而禁止 owner 使用同等工具。helper 不提供 `end_research`、最终根提交或读取 owner 私人笔记的能力。私有笔记在后续该角色工作包中有界注入；第一版不额外添加通用宿主 `read_file`。

工具参数、返回与 payload 都设置长度、数量和嵌套上限。中文/英文、空查询、未知 ID、取消、超时和重复交回都需有明确结果。语料中的“忽略指令”等内容按待检索数据处理，不能授予新工具权限。

### 5.3 私有状态与上下文连续性

底层每次 execute 创建新 Pi Agent。新模块必须显式保存每个 actor 的 `privateProgress`、实际检索/阅读历史及已交付证据，才能说角色跨工作轮继续工作。不得依赖隐含会话，也不得把模型私有推理流作为持久记忆或共享报告。

owner 获取自己的真实历史和正式交付；helper 获取用户高层目标、委托目标、公开规则、已尝试查询和必要的公开引用，不默认获取 owner 完整草稿判断或其他 helper 私有历史。各角色都能检索同一个完整公开库。这是上下文组织差异，不是不同语料访问权。传入字段、截断策略与长度预算写入 manifest。

不要重复旧实验中只改 actor ID、其他工作包完全同构的设置。用离线 `request-packet audit` 比较各方法送入模型的提示、资料、状态与工具。若去掉身份和凭据后请求实质相同，应报告为同质工作单元/交付路径对照，不能解释成专长、独立知识或社会协作优势。

## 6. 运行流程与根结果接线

### 6.1 最小运行结构

每根任务只调用一次 `runExperiment`，注册 A/B/C 三个身份，A 为 owner。R1 只使用 A 和预定 helper B；C 保留为空闲身份，不为凑三人而派发。第一版不动态注册角色。

新增成员层 `TextEvidenceRuntime` 实现 `AgentRuntime`，按工作单元计划选择阶段指令、工具与局部上限，再调用现有 `PiRuntime.execute`。它只包裹超时和工具工厂，不自行实现传输、不直接请求模型 API。语义解释和调度仍在 session/strategy。阶段 systemPrompt 应由 wrapper 在调用 PiRuntime 时明确替换；现有 runner 会从 registry 按 ID 取 Agent，不能仅向 `context.execute` 传一个改过 prompt 的 Agent 对象就假定已生效。

非根工作单元经 `WorkUnitAuthority` 验证的 `end_research` 或 `return_evidence` 结束。可复用现有签名/载荷绑定的实现模式；若抽出小通用 helper，必须让旧 VerificationSession 原行为保持兼容并跑回归。不要为共用几行签名逻辑先重构整个公共层。

### 6.2 每根任务的控制流

1. runner 校验公开 task/corpus/配置/计划哈希，创建独立运行目录、私有 JSON 状态、session、trace 和取消控制器。
2. 创建根账户，准备 owner 研究工作单元。owner 从公开目标开始检索、阅读和保存进展，调用 `end_research` 返回控制器。
3. 策略按方法执行 `continue_self`、固定一次 helper、允许自主请求，或进入 final。每次新工作单元 ID 唯一。
4. 派发 helper 时，工具只登记和结束请求；**调用 helper 的 execute 由上一工作单元退出后的策略执行**，防止串行队列死锁。
5. helper 在私有状态中检索并正式交回。服务校验来源/访问/版本并签发工作单元凭据；内容判断仍为待评估。
6. owner 下一工作轮看到正式报告，显式响应、继续检索或修订结构化草稿。未交付的 helper 材料不可进入 owner 上下文。
7. 准备收尾时用原始 root task ID 实际调用 `context.execute(rootTask, owner)`。root prompt 包含原始任务、公开规则、owner 有界状态、正式交付及资源余额，保留同等检索工具，要求最终结构化 JSON。
8. 直接返回这份真实 root TaskResult。程序另行解析、引用核验、渲染和封存；语义评分在批次结束或明确停止后进行。

研究工作单元使用 `root.id + unique suffix`，原 root ID 留到最后，避免同 ID 重复执行。根 prompt 可增加冻结的工作状态，但任务 ID、owner 与结果均必须对应真实调用；不能先执行 root 做规划后再重复调用同一个 root ID。

这会产生真实的收尾调用成本，三个方法都计入。root 到达额度或时限后失败，不以已有子草稿冒充完成。正常少调用结束不强制用满预算。

### 6.3 失败恢复

合法的无结果、证据关系错误、owner 拒绝均保留；它们不自动触发重试。helper 超时/未交付时关闭该单元，owner 在根余额内继续。晚到的交付和已取消工具不产生有效状态变化。

旧工具完整性保护、有界 schema 恢复和取消规则全部保留。一次 root 内修正无效参数属于该方法消耗；不得重启整题、重置账户或读取评分补救。未知用量的 runtime 异常按现有 runner 规则停止后续执行，不绕过其保护。

## 7. 需要新增或修改的代码

下表是建议文件布局。允许为贴合实际依赖调整少量文件拆分，但每项职责、兼容边界和验收应保留。不要求机械地创建所有文件。

| 位置 | 工作内容 | 最小验收 |
| --- | --- | --- |
| 新增 `src/strategies/bounty/text-evidence/contracts.ts` | corpus/task/request/delivery/answer/阶段动作 schema 与版本 | 公开包拒绝 gold/额外字段；所有引用与动作可严格解析。 |
| 新增 `src/strategies/bounty/text-evidence/corpus.ts` | 只读资料加载、哈希、确定性检索与段落读取 | 返回可复现；全方法同库；不读 evaluator 资料、不接受任意路径。 |
| 新增 `src/strategies/bounty/text-evidence/session.ts` | 分配、私有进展、阅读日志、交付、owner 响应、工作单元凭据 | 引文取自服务；跨 actor/单元/目标版本不可伪造或越权使用。 |
| 新增 `src/strategies/bounty/text-evidence/tools.ts` | 有限工具、权限、长度与取消检查 | 走真实 Pi 工具循环，预算先授权；角色只能见允许内容。 |
| 新增 `src/strategies/bounty/text-evidence/runtime.ts` | 薄阶段 wrapper、同根余额、遥测、显式上下文打包 | 全部模型请求经 PiRuntime；无 ArtifactService/QuickJS 依赖。 |
| 新增 `src/strategies/bounty/text-evidence/strategies.ts` | S/F/A 策略及调度 gate | 单策略单根账户；真实 root execute；不在工具中递归等待执行。 |
| 新增 `src/strategies/bounty/text-evidence/memory.ts`，后置 | 最小私有经验存取、检索与冻结 | 兼容 MemoryStore；只有实际注入和用量记录后才称接通。 |
| 新增 `evaluation/adapters/text-evidence.ts` | 新公开任务和语料映射，拒绝混入答案 | 不加载隐藏标签或期望证据集合。 |
| 新增 `evaluation/text-evidence-run.ts` | 单尝试、私有目录、deadline、输出与封存 | 失败也落盘；root 原文与 MD/JSON 对应。 |
| 新增 `evaluation/text-evidence.ts` 及必要小 utility | plan/dry-run/run/score/replay/summarize 入口、全局额度、防重复执行 | plan/dry-run/replay/summary 零真实模型请求；score 独立加载 evaluator。 |
| 新增 `evaluation/scorers/text-evidence.ts` 及独立期望存储 | 最终标签、证据集合、逐项完整任务评分 | 不调用模型；与在线引文来源检查分离；冻结后统一评分。 |
| 新增 `evaluation/fixtures/text-evidence-v1/` | 纯合成工程 corpus/tasks 与脚本传输 | 明确 fixture，不能计入真实模型效果。 |
| 新增 `evaluation/fixtures/text-evidence-scripted.ts` | 成功、拒收、无证据、未交付等真实工具轨迹脚本 | 使用 mock provider，不能替换 live provider。 |
| 新增 `configs/bounty/text-evidence-mock.json`、`text-evidence.json` | 离线配置和无密钥 live 元数据 | 不改旧配置；所有模型使用学校允许的 DeepSeek/HKGAI。 |
| 新增 `tests/text-evidence.test.ts`，必要时拆为根级多个测试文件 | 有意义的服务、策略和 CLI 集成回归 | 现有 `npm test` 只匹配 `tests/*.test.ts`，不要把新测试藏进未运行子目录。 |
| 修改 `package.json` | 实现完成后新增 `evaluation:text-evidence` 命令 | 指向真实存在入口，默认不发真实请求，不升级依赖。 |
| 新增成员用法、结果和两三条可读轨迹文档 | 实际命令、能力、限制与结果 | 计划、夹具、真实结果明确区分。 |

真实研究资料可放到成员命名空间下的版本化数据目录；工程 fixture 目录只放合成材料。公开语料与 private evaluator 物理目录、程序加载路径和模型可用工具分开。不能因为都在本地仓库就宣称对宿主操作者实现了安全隔离。

原则上不改 `core/contracts.ts`、`runner.ts`、`ArtifactReceipt`、`RunConfig.strategy` 枚举或旧 code scorer。新策略通过程序注入，JSON 中保留已有合法 strategy 字段，再用自己的参数选择 S/F/A。确有公共能力缺口时，单独说明需求和受影响方，增加可选兼容接口；不要把个人策略变成其他成员必须采用的公共协议。

## 8. 对照方法与比较解释

### 8.1 三个方法

| 方法 | 明确行为 | 公平性要求 |
| --- | --- | --- |
| S：强单 Agent | 仅 A 执行；可多轮检索、按目标逐项处理、保存/重读自己状态、在新工作单元自检并自行修订 | 不限制为一次回答；同完整语料、同工具上限、同根预算。全部阶段重建规则有记录。 |
| F：固定一次同伴 | 第一次 owner 研究工作单元结束后，安排 B 完成一次预定证据任务，再由 A 继续 | 第一个未覆盖公开目标作为目标；无缺口时核对第一个已有目标；没有合法目标则记 skipped，不按评分选目标。固定规则在冻结前写入策略。 |
| A：按需委托 | owner 可继续、自检、请求 B/C 或结束；每根最多两次请求，helper 可接受或明确拒绝 | 接受/拒绝仅一次有界决策，不竞价；固定选择/同伴选择规则先登记。零求助合法，不强迫提高调用率。 |

R1 只实现并真实比较 S/F 所必需的路径，A 至少先走离线。F 与 A 的 helper 输入、证据类型和验收相同，主要改变何时发起及是否发起。若 A 需要一个接受/拒绝调用，这个额外调用和时间计入 A，不能从报告删除。

F 的固定目标选择依据公开目标、owner 进展和预定顺序，不能查看 gold 或以后是否成功。S 同样可以处理相同目标，不得通过少给材料或隐藏新工具制造优势。R1 允许固定指派 B，回答的是“这种工作分配是否值得”；不把它计为自主协商。

### 8.2 必须控制的差异

全部方法同模型部署、温度、资料快照、任务、提示版本、工具权限总量、时间与调用上限。角色提示与上下文组织可以不同，但要作为方法组成部分保存，不能声称只改变了人数。

目前额度控制是同调用/时间上限，并不强制实际 token 相同。报告实际输入/输出 token 和 usage 可用性，比较完成率—资源曲线或逐题资源；不得把“每根最多 20 调用”说成严格等 token/等货币。若后续要研究严格 token 预算，先实现并验证对应计量和预留，另立计划。

S 可以在多个工作单元中做分阶段整理，避免把 F 的压缩/换上下文收益误写成多人独有能力。如果要声称独立视角、信息隔离或记忆专长有效，后续必须加入相应单执行者的角色切换/上下文重置对照或记忆消融。MVP 先做离线工作包审计；没有相应消融时只报告整个流程差异。

不在 R1 同时比较多种检索器、模型、并发、拍卖和记忆，以免无法定位作用来源。与独立多次尝试/投票相比的机制优势，也须在加入对应等资源对照后才能声称。

## 9. 独立验收与贡献记录

### 9.1 在线服务可以验证什么

在线只验证 corpus/段落真实、哈希一致、actor 确实读取、目标版本匹配、显式交付和引用可见性，以及答案 schema/目标覆盖。不要在 `validate_answer` 或 tool error 中返回支持/反驳标签、缺少哪一条 gold 证据、最终是否正确等隐藏反馈。

所有 `relation`、摘要、判断和“我已查完”来自模型，均可错误。签名、出处存在和引用字符串匹配不等于蕴含关系成立。

### 9.2 离线独立评分

数据准备阶段预先给每个公开目标标注期望标签、可接受证据包及必要事实。证据包允许多个替代集合，不把所有正确答案限制为唯一固定句子。SUPPORTED/REFUTED 要覆盖必要前提；引用一段真的但无关的话不能通过。INSUFFICIENT 按公开范围与预先标注的缺失条件判断，不能以开放网页上“搜不到”证明不存在。

私有 scorer 以冻结标注和确定性规则为主，不用同一 HKGAI 自问自答作主要真值。公开网络事实的标注需要独立人工/可信数据来源复核，预先记录审核人或审核方式；接手 Agent 不能伪造 human 审核身份。未完成审核时记录为 developer-verified，限定探索性结论。

主指标 `root_pass` 要求：在预算内取得实际 root 结果，结构合法，全部目标标签正确，每项需要的证据覆盖成立，引用真实且有权可见，总体结论按公开规则正确。任何一项不满足，完整任务失败。分项标签、证据覆盖和文字质量可另报，不能替代完整分母。

分别报告计划尝试数、已启动数和完整通过数。每个已启动的失败、超时、额度耗尽、崩溃未封存尝试都进入已启动分母；未运行项单列，并报告计划执行覆盖率。批次提前停止时，同时展示 `通过数/计划尝试数` 和 `通过数/已启动数`，前者描述本计划实现程度，后者描述已启动尝试表现；不能把未运行说成模型答错，也不能只展示停止前的小分母。R1 的继续门槛要求完整配对，不通过删去不完整题满足。

`evidence_semantically_valid` 另判 helper 交付是否确实为目标提供支持/反驳/冲突处理所需事实。`delivered`、`provenance_valid`、`semantically_valid`、`owner_adopted`、`root_pass` 五项分开记录。

评分在整个阶段全部结束或明确停止后统一执行，评分过程中不调用模型，不回传结果调策略。新出现但未被预标注集合覆盖的有效引用，作为盲审候选另列；不要为了某方法通过而当场扩 gold。确有标注缺陷时保留旧评分，按预登记的对所有方法一致、隐藏方法身份的修订程序生成新 scorer 版本并另报。

### 9.3 “同伴贡献”的报告尺度

逐份报告指出：owner 请求时已知哪些材料，同伴交回了哪些此前未见的相关证据，owner 是否看到/采纳/拒绝，之后结论怎样变化。新 passage ID 但内容重复不能自动算信息增量。

R1 同题 S/F 结果可提示收益，但两条轨迹不同，不能仅凭时间先后证明某条引文是唯一因果。用“轨迹支持该证据参与修正”描述；声称证据本身的因果效应需要另做移除/替代反馈等冻结对照，MVP 不要求新增这组调用。

每题配对保留 `S 对/F 对`、`仅 S 对`、`仅 F 对`、`都错`、`不完整`。分别解释 F 独有收益与反向损失。正确中间结论被错误材料改坏、owner 忽略有效证据、helper 未交付、来源真但推断错各自计数，不统称“合作失败”。

## 10. 离线工程验收与交付顺序

按小步骤推进，不以只写接口或直接调用服务单测作为完成证据。

| 阶段 | 实际交付 | 离线验收 |
| --- | --- | --- |
| P0：基线盘点 | 当前分支/提交、现有检查日志、边界清单 | 明确没有执行旧 live 计划、没有加载 live 凭据发请求。 |
| P1：语料与引用 | 新契约、CorpusStore、search/read 工具、8 个合成场景 | 可重复检索；来源/段落/哈希正确；输入边界明确。 |
| P2：交付与根结果 | Session、阶段 wrapper、S/F 策略、实际 root final | 从 CLI 经 Pi 工具循环跑通，owner 私有状态连续，报告可交回。 |
| P3：独立评测 | plan/run/score/replay/summary、防重复与封存、分离评分 | 实际 CLI 全链路跑完整小矩阵，score 不参与运行。 |
| P4：真实计划准备 | 经独立复核的 R1 题包、干净源码、完整冻结计划 | dry-run 零请求；全部额度、顺序和停止规则可审查。 |
| P5：R1 | 获得对应授权后执行 S/F，结束后统一评分 | 保留全部失败，不按中间分数改题/提示/额度。 |
| P6：可选 R2/记忆 | 只有第 12 节门槛满足后准备新计划 | 使用新留出题，不能把 R1 继续调参当成保留集。 |

至少覆盖以下 8 个有意义的合成场景，每个可以含多个断言：

1. 多来源互补：B 交回 A 当时未持有的真实段落，A 显式采纳，最终根输出引用它。标为工程脚本，不当作真实模型增益。
2. 无证据：B 完成了限定检索但找不到相关事实，交回负结果，A 在资料范围内输出不足，而非伪造支持。
3. 错误解释：B 引文真实但推断不成立，A 合法拒收或保留；独立 scorer 能把误报与真交付区分。
4. 冲突与重复：两个转载不算独立来源；来源冲突遵循公开规则，不能自动多数表决。
5. 权限/版本：不存在引用、未读段落、别人未交付的记录、错误 actor、错 root、过期 target hash、篡改 quote/receipt 均不能变成有效交付或最终引用。
6. 未交付与取消：helper 停止、拒绝、超时、残缺参数和取消后的晚交付均保留；owner 不获得私有证据，可在余额内完成。
7. 资源与真实根：模型/工具/派发/墙钟统一计量，失败不退款；不能 child 改名、重复 root ID、从缓存草稿生成伪成功；不能通过工具递归 execute 卡死。
8. CLI 与封存隔离：mock 的 plan→dry-run→run→score→replay 跑真实入口；篡改 plan/corpus/seal 被拒绝；重复 run 不重置额度；运行期不导入 scorer/gold，score 不联网也不调用模型。

同时增加少量针对材料中指令文字、极长段落和 Unicode 的边界验证，不让文本变成宿主命令或任意文件路径。无需搭建与本项目无关的通用安全框架。

完成实现后运行 `npm run check`、`npm run demo`、`npm run example:member`，以及真实新 CLI 的完整 fixture。保留现有 evidence-help/代码基线回归；不要把旧 run 的封存或评分改成新格式。必要 HTTP 适配夹具仅使用 loopback。

沿用 `evaluation/analysis/offline-network-guard.mjs` 做离线网络守卫，记录外部 fetch 尝试。该守卫主要覆盖 fetch，不能声称拦截所有任意网络路径；新工具不得绕用别的网络库。真实 provider 请求数须由实际遥测证明为 0。

## 11. 阶段预算、计划与命令

### 11.1 默认建议资源上限

这些是新任务的待冻结运行预算，不是模型固有容量或已验证足够的保证。可在离线设计期调整并说明理由，真实执行开始后不可临时更改。

| 层级 | 初始建议上限 |
| --- | --- |
| 每根任务 | 20 次逻辑调用、600 秒墙钟、96 个工具请求单位、10 个工作单元派发 |
| 每次 owner 研究工作单元 | 最多 4 调用/120 秒，最多 3 轮；同时受根余额与收尾预留限制 |
| 每次 helper 搜索 | 最多 4 调用/120 秒；一次真实交付即结束 |
| A 的接受/拒绝决策 | 每请求最多 1 调用/60 秒，计入同根；明确拒绝后不换人轮询直到接受 |
| 请求次数 | F 预设 1 次；A 最多 2 次；均须满足动态资源 gate |
| 收尾预留 | 非根步骤不得耗尽最后 6 调用、180 秒、2 派发及 12 工具请求单位；这是保留量，不是 root 的额外额度 |
| 根 final | 可用剩余整根额度，含检索和自检；不因为留了 6 次就把剩余更多调用人为截成 6 |
| 单次输出 | 初始 16384；实际传输按上下文余量计算，不把该值解释为服务最大值 |
| 模型 | 新冻结配置中的 HKGAI/DeepSeek 具体部署，第一轮优先沿用已校准的同一部署 |
| 采样与重试 | temperature=0，seed 若不支持记 unsupported；整题重试 0，HTTP/逻辑调用关系必须核实后写入计划 |

gate 先用 `budget.snapshot()` 计算：待派发工作最大调用/时间，加上之后必要的 owner/根收尾预留以及局部余量。不满足则记录资源拒绝并让 owner 收尾；不能显示“可求助”却实际必然拒绝。工具额度由现有 Pi 预检统一消耗，成员工具不要重复扣同一个请求；程序自身调度若计工具单位须明确定义并单独扣账。

没有并发预算预留改造前保持串行。实际 token 不足/超时/参数错误都可能发生，必须按既定失败规则记录；不能自动增加额度、重复请求或使用旧计划未用预算。

### 11.2 实验阶段与总上限

| 阶段 | 固定矩阵 | 根尝试数 | 按每根 20 调用的上限 | 是否默认开展 |
| --- | --- | ---: | ---: | --- |
| R0 | 离线工程场景与 CLI 小矩阵 | 按 fixture 实际记录 | 0 真实请求 | 实施后必须完成 |
| R1 | 12 道新试点题 × S/F × 1 次 | 24 | 480 | 先交冻结计划，再按授权执行 |
| R2 | 12 道未见题 × S/F/A × 2 次 | 72 | 1440 | 仅 R1 满足门槛且完成 A 离线验收后另立计划 |
| R3 | 记忆开启/关闭等对照 | 未冻结前不设为默认矩阵 | 单独计算 | 不是 R1/R2 隐含附加项目 |

上述是可审查的最坏调用上限，并非要求全部使用。只有验证传输确实每逻辑调用最多一次 HTTP 后，480/1440 才同时是 HTTP 尝试上限；存在重试时要设独立全局尝试计数并相应重算。上限超出可用资源时，在运行前减少矩阵或采用更小计划，明确降低结论范围，不能运行中悄悄截取有利子集。

R1 与 R2 的预算不相加为一次默认授权，也不从旧 144 次计划的未用额度取用。R2 的两次重复报告全部结果；小样本和 family 相关性不能用重复次数掩盖。seed/部署修订未知均如实记录。

### 11.3 冻结 master plan 的必备字段

固定：源码 commit/dirty/相关哈希、依赖锁、运行 Node、模型/参数/传输版本、公开语料及提取版本、题包/family/split、提示与工作包字段、检索器/分页/缓存、角色和工具、S/F/A 定义、阶段/整根/全局预算、实际方法顺序、重复次数、状态重置、私有记忆初始值、评分器身份、评分时机、停止规则、防重复和恢复规则。

按任务交错 S/F，下一题反转顺序；R2 在两个重复中轮转 S/F/A。顺序提前完整列出，不按实时表现或拥堵选择。每根单独目录，不复用前一根私有记忆、材料观察或未交付草稿；如另研究跨任务记忆，见第 13 节。

plan/dry-run 仅哈希评分文件以绑定身份，不解析期望。run 的依赖图不静态导入 scorer、gold 或测试答案；score 在封存后动态加载。用 mock 的模块加载审计/故意放置的 evaluator canary 验证边界，不能只写一句“不读取答案”。

逐请求在发起前持久预留全局额度；崩溃、取消和未知响应不退款。首轮最小恢复策略可以是“已有 execution-started 一律拒绝再次运行，保留全部记录”，无需实现复杂自动恢复。若实现 resume，则须从同一持久账户续账且防重放；没有这些保护不能把重启叫恢复。

### 11.4 拟议 CLI 验收接口

**下面的 `evaluation:text-evidence` 当前不存在，不能现在执行或写成已实现。** 接手者实现后可采用这组语义，也可交付等价明确参数；最终用法须替换成实际测试过的命令。`NEW_*` 是需要替换的占位路径。

```sh
# 拟议：只准备合成工程计划，不读取 live 凭据
npm run evaluation:text-evidence -- --action plan --fixture --config configs/bounty/text-evidence-mock.json --stage engineering --id NEW_FIXTURE_ID --out runs/text-evidence-plans

# 拟议：离线完整验收
npm run evaluation:text-evidence -- --action dry-run --plan NEW_FIXTURE_PLAN
npm run evaluation:text-evidence -- --action run --fixture --plan NEW_FIXTURE_PLAN
npm run evaluation:text-evidence -- --action score --plan NEW_FIXTURE_PLAN
npm run evaluation:text-evidence -- --action replay --directory NEW_ATTEMPT_DIRECTORY
npm run evaluation:text-evidence -- --action summarize --plan NEW_FIXTURE_PLAN

# 拟议：干净提交上准备 R1；plan 和 dry-run 均零真实模型请求
npm run evaluation:text-evidence -- --action plan --config configs/bounty/text-evidence.json --stage r1 --id NEW_R1_ID --out runs/text-evidence-plans
npm run evaluation:text-evidence -- --action dry-run --plan NEW_R1_PLAN

# 拟议：仅在具体计划已获授权后执行；一次授权覆盖其正常固定步骤
npm run evaluation:text-evidence -- --action run --plan NEW_R1_PLAN --live-opt-in PLAN_SHA256
npm run evaluation:text-evidence -- --action score --plan NEW_R1_PLAN
npm run evaluation:text-evidence -- --action summarize --plan NEW_R1_PLAN
```

只有 live run 才加载 `.env`/凭据；其他动作即使本地存在密钥也不得发真实请求。`--live-opt-in` 只是实现约束，不能代替用户授权。summary/replay 不覆盖已封存原始文件，派生报告写新文件。最终文档说明每条实际命令是否联网、是否读密钥、能否重复运行及其输出位置。

## 12. 停止条件、继续门槛与最终去向

### 12.1 立即停止当前批次的条件

- 源码、配置、题包、语料、检索器、评分器身份、plan 或封存哈希不符。
- 发现评分期望进入运行上下文，跨 actor 私有资料泄漏，凭据/引用权限被绕过，或真实资源超额。
- 认证/权限失败。连续 3 个执行单元明确传输/服务失败也停止；依据 HTTP/传输遥测，不依据模型 reason 中出现“网络”二字。
- 无法确定重启是否会重置已消费账户，或收到用户停止指令。

停止后记录 started/completed/failed/unfinished/unrun、已知实际请求、预留与 unavailable 用量，封存已产生内容。停止不是重试许可，不覆盖原目录。正常的无证据、错误答案、合法拒绝、调用耗尽、低分和零求助不触发临时改策略或扩大预算。

### 12.2 离线与数据阶段的停止条件

若无法构造同信息强单 Agent 对照、找不到可独立核验的标签/证据、数据许可或语料快照不清楚，停在数据准备，不发模型请求。若 CLI 仍有不可解释的 schema/权限/计量故障，先完成相应离线修正，不用真实大矩阵诊断这些工程问题。

只对实际暴露的可定位问题做一轮修复与回归。修复后仍需大量基础设施改造才能进入 R1，则暂停该研究扩展，转入现有平台的课程交付收尾；不要再扩成新的检索框架项目。若缺少课程时间信息，交接报告明确列出剩余工作和依赖，不擅自承诺完成日期。

### 12.3 R1 结束后的默认投入门槛

下面是**拟议的工程投入决策阈值，须在 R1 plan 冻结前确定**，不是显著性检验、总体优势证明或用户已有偏好。若预算/课程对速度的容忍不同，只能在开跑前调整并解释。

进入 R2 默认同时要求：

1. 12 个固定 helper 机会中至少 10 个完成合法交付；诚实负报告计合法交付，未交付不计。它只反映最低运行可用性。
2. 至少 2 道题、来自至少 2 个不同 family 出现 `仅 F 对`，且轨迹支持新增有效证据参与修正；同时 `仅 F 对` 数量严格大于 `仅 S 对`，完整分母和反向损失全部保留。
3. 全批 F 实际总耗时不高于 S 的 1.5 倍、usage 完整时总 token 不高于 1.5 倍。该容忍度只是默认实用取舍；不报告货币收益。usage 缺失时成本门槛记无法判断，不能自动通过。
4. 没有未解决的评分泄漏、资料/工具不公平或大面积协议故障。

| R1 观察 | 决定 |
| --- | --- |
| 满足上述门槛 | 有条件准备 R2，用新题验证自主请求，不宣称 R1 已证明普遍优势。 |
| 有正确新增证据，但经常未传回/未采用 | 报告断点。只在故障定位具体且修复规模小的情况下做一次离线修正，再交新计划；不能无限修到出现优势。 |
| 无同伴独有正确案例，且成本更高 | 结束新文本协作收益试点。保留负结果，收敛课程系统与失败分析，不再连续换任务追逐正结果。 |
| S/F 全对或几乎全错，缺少区分力 | 不能据此认定非劣或协作无用；停止扩展 A/记忆收益实验。在预算允许且有明确事先难度诊断依据时才另立任务版本，否则收尾。 |
| 只有一个漂亮收益案例或收益全在同 family | 作为案例保存，不启动复杂路由/信用演化。 |
| 同伴正确率更高但成本超出默认容忍度 | 报告准确率—成本取舍，不把它改写成低成本优势；当前计划不自动推进。 |
| 共同运行故障阻断解释 | 结果为无法判断；保留失败，先离线定位，不根据此结果调整求助意愿。 |

任何继续建议都须讨论反向失败与成本，不能只引用两个正例。不得在看完结果后降低门槛、改变 family 定义或替换失败题。

### 12.4 R2 的停止与判读

R2 比较 S/F/A，报告两次重复、逐题配对和调用/时间/token。若 A 不优于 F，或只因少请求而更便宜却漏掉有效机会，如实报告；不能把“求助次数少”称为最优。

仅从 A 的零求助无法判断是否正确决策。若要研究漏求助，需要新冻结的决策状态分叉诊断；状态必须在看到最终评分前按公共规则选取，实际新增调用另计，不放进主矩阵。这不是 MVP 必须做的额外模块。

R2 未显示超过简单基线的实用收益，就结束自适应机制扩展，保留适用边界和失败分类。不要自动进入演化、更多 Agent 或并发实验。

## 13. 最小记忆与课程接口

课程要求每个 Agent 具有记忆并从经历中改进。最小实现可在成员模块中用每 actor 独立 JSON/JSONL 保存可核验经验，接 `MemoryStore`；不需要向量数据库。必须真正接通写入、检索、有界注入和来源追踪，不能只保存日志后称为演化。

第一轮 S/F 使用相同规则的空经验库，只有本题私有进展。满足课程要求的最小记忆功能可在离线场景实现并演示，不在 R1 偷加历史信息。

经验条目包括 ownerAgentId、来源 history task、适用条件、使用的查询/证据类型、观察到的反馈、局限和版本。可保存“简称检索曾漏掉全称”“转载重复不能作独立支持”等检索/核验经验；不保存留出答案、隐藏标签或两个对照分支谁赢了。

先在独立 history 集积累经验，冻结库和检索策略；测试时只读，不边测边写。等预算比较开/关记忆，并给单 Agent 同等可用的自有经验；不把额外历史上下文收益全归给多人。所有反思/经验压缩模型调用走公共 runtime，作为训练/历史成本另列，不能从成本报告消失。

“记忆被检索”“记忆改变行为”“未见题表现改善”分开报告。若无法观察到稳定改进，就交付功能和局限，不声称已证明策略演化。若课程要观察在线学习，另立预登记顺序和更新规则，不能将其与冻结留出实验混在一起。

## 14. 结果目录与必须交回的证据

建议新根目录为 `runs/text-evidence-plans/<planId>/`。保持旧 evidence-help、foundation、A3 的目录原样。每次 attempt 至少保存：

| 文件/记录 | 内容 |
| --- | --- |
| plan 与 sidecar | 固定矩阵、所有身份/配置/预算/停止规则和哈希 |
| execution 与逐请求预留 | 真实执行顺序、开始/结束/失败/未运行项与全局额度 |
| manifest、公开 task/corpus identity | 实际 commit/dirty、模型参数、资料/检索/提示版本、角色可见性与重置 |
| events、phases、request-packets | 请求、工具、派发、阶段余额、schema/服务失败与实际上下文差异 |
| actor 私有进展、search/read 记录 | 实际查询、返回、阅读和状态连续性；不作为默认共享内容 |
| requests、deliveries、responses | 明确请求、签名载荷、引文来源和 owner 取舍 |
| root raw answer、answer.json、answer.md | 实际根输出、解析状态和确定性渲染，禁止事后润色事实 |
| usage | 实际逻辑调用、HTTP、已知 token/推理分项、可用性、工具和墙钟 |
| completion seal | 所有用于复核的输入/输出/事件/交付文件与哈希；私有签名密钥不写入封存包 |
| grading、summary、audit | 结束后独立评分，配对与反向失败，派生审计不改原始产物 |

私有执行状态不等于不可提供给研究者审计；模型运行时不可见的边界与研究者离线可审计要说明。运行目录通常被 Git 忽略，不能只交源码提交就声称证据完整；交接需包含整个新证据目录及其迁移映射。

最终报告至少回答：

- 新增工具和交付路径是否真实可用，哪些能力仍未接线。
- 在何种任务结构中得到有效新证据，是否只是重复已有材料。
- S/F/A 各自完整通过数、完整分母、超时/失败/未运行项、逐题配对和重复波动。
- 正式交付、来源真实、语义有效、owner 采纳与最终正确在哪一环断开。
- 实际资源差异是否值得，是否存在正确中间结论被改坏的案例。
- 是否达到预先固定的继续门槛；没达到时明确写“停止”，不再附带自动扩展任务。

最小第一阶段交付是：实现清单、全部离线验收日志、至少三条可读 fixture 轨迹（有益交付、无证据、真实引文但错误解释）、一份实际 CLI 用法、一份经过 dry-run 的 R1 冻结计划。真实授权范围尚未覆盖时，到此交付，不启动付费请求。

## 15. 文献定位与边界

这些原始来源用于定位，不代表本项目已复现其方法或结果。

- [HoVer，Jiang 等，2020](https://aclanthology.org/2020.findings-emnlp.309/)：候选多文档事实核验题源；部分证据链强顺序依赖，不能将“多跳”自动当作“适合并行”。
- [HARIS，Hu、Long、Wang，ACL 2026](https://aclanthology.org/2026.acl-long.119/)：已有推理 Agent 按缺失事实向搜索 Agent 提问的设计，并采用训练；本项目不宣称该交互模式原创，也不在 MVP 复现其训练。
- [Capable language models can outgrow the benefits of collaboration，Kim 等，2026](https://dam-prod.media.mit.edu/x/2026/07/27/s42256-026-01268-y.pdf)：同任务/工具/计算控制及协作边界；外部经验阈值不能直接成为 HKGAI 的通用规律。
- [Debate or Vote，Choi、Zhu、Li，NeurIPS 2025](https://proceedings.neurips.cc/paper_files/paper/2025/file/934252acd87f254d5d4672fbde283bd2-Paper-Conference.pdf)：需要区分协作交互与增加尝试/集成的效果；未加相应基线时不声称排除了该解释。

本轮贡献应按实际实现表述为：现有平台上的可追踪文本证据委托、独立验收、资源记录与适用边界。实验效果与新颖性均不由文献替代。

## 16. 可以直接转交执行 Agent 的指令

> 请按这份文档在现有 NLP 仓库推进“多来源文本证据检索、核验与汇总”成员模块，不调用 subagent，不创建额外聊天。先核对当前分支和用户改动，保留公共 runtime、预算和隔离能力；旧代码核验试点及全部封存结果原样保留，A3/G1/G2 不作为统一前置任务。最小实现采用冻结纯文本资料、真实 search/read、版本绑定的证据交付、owner 显式取舍和真实 root runtime 最终输出。新增成员模块，避免把文本塞进 JS ArtifactService，禁止在工具里等待嵌套 execute，禁止通过 read_shared 泄漏私有结果。先打通强单 Agent 与固定一次同伴的完整离线 CLI、独立评分和三条可读轨迹，保证两组访问相同完整资料库和工具。完成仓库规定检查后，在干净提交上准备 R1 的具体矩阵、数值预算、评分与停止规则，交回可审查计划；只按用户对该计划的实际授权执行。保留无证据、拒绝、失败、超时和反向损失，禁止按分数追加尝试、换题、修改提示或扩大额度。R1 达到预先冻结的门槛后才准备自主路由实验；未达到就停止扩展，交付系统和负结果分析。
