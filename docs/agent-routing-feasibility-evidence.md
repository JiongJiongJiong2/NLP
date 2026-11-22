# 按任务选择 LYJ 或 HZR 的完整 Agent 系统，现有证据支持到哪一步？

讨论资料 · 2026 年 11 月 22 日

团队最新反馈、双题连跑和本轮人数约定见[课程评测与路由讨论报告](agent-routing-review-2026-11-22.md)。下文的分支记录描述各自归档版本。

## 判断

保留两个独立系统、共享一套外部验收条件，有明确的工程和研究先例。要进一步证明自动分派有价值，需要回答两个经验问题。第一，两套系统是否各自能稳定完成另一套容易失手的任务，或者能以更低成本达到同等质量？第二，接单时能看到的信息，能否预测这种差异？两天适合形成有依据的初步判断。根据目前能取得的课程记录，承诺两天内证明自动分派优于固定使用一套，依据不足。

这里把用户说的“分配”理解为从两个完整系统中选一个接手原始目标。把任务拆给双方、在执行中换队、两队都跑完再挑答案，各自需要不同的输入、预算和评测。下文的工程案例标明了实际选择发生在哪里。

## 课程项目已经留下了什么证据

| 来源 | 能追溯的观察 | 能回答的问题 |
| --- | --- | --- |
| LYJ 的 Mediator，提交 `766f642` | r2 使用 GPT-4o-mini，三场景分别用 28、28、27 次逻辑调用。六阶段全部提交，质量均登记为待评。软件归档披露重复预约问题，两道新闻题交了纪要和调查计划。 | 可以核对委员会确有运行，以及从讨论到交付的具体缺口。[六阶段原始归档](https://github.com/JiongJiongJiong2/NLP/blob/766f642323a20f225438daa1163bc62a57c69692/docs/members/mediator/mid-test-2026-11-19/README.md) |
| LYJ 的 r3 专项对照 | 同一预约缺陷页，单开发和委员会加开发分别用 2 次和 16 次调用，均通过相同的 6/7 项独立浏览器检查。另一次新闻对照给双方同样三篇研究摘要，单记者用 2 次调用获得 2/3，委员会组用 13 次调用，在交接格式检查处终止，没有成稿。每个条件各一次。 | 能区分提出了有效意见、意见被执行、成品通过检查这三个环节。新闻实验比较的是使用给定材料写稿，没有测自主找来源的能力。[预约对照](https://github.com/JiongJiongJiong2/NLP/blob/766f642323a20f225438daa1163bc62a57c69692/docs/members/mediator/booking-repair-2026-11-19/r3/README.md) · [新闻对照](https://github.com/JiongJiongJiong2/NLP/blob/766f642323a20f225438daa1163bc62a57c69692/docs/members/mediator/newsroom-factcheck-2026-11-19/README.md) |
| HZR 的课程系统，提交 `cdf9a8e` | 软件、新闻、基金共六份最终产物按项目冻结量表经独立复核通过。逐题记录保留修订与续跑。55 次历史运行含开发样例和失败，无法把它们用作六题首轮通过率的分母。预约题由独立复核者在冻结副本做浏览器与 HTTP 检查，半导体题有团队运行外校订。 | 可追溯六份交付质量，并区分系统内完成的工作与额外复核。新闻场景归档使用 HKGAI，两边只凭最终状态无法把差距归因于协作机制。[六份交付](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/README.md) · [预约核验](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/owned-task1/review.json) · [新闻会话配置](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/owned-newsroom/session-report.json) |

HZR 分支里还有两份值得结合着读的材料。一份是教师题以外的冷库放行例子，事件能定位到 Verifier 建议改派、Owner 接受、成员调用 `delegate_task`、Researcher 修改事实依据、同一 Verifier 对修改版复验。它说明团队曾完成这样一条协作链。另一份是独立的问答研究，MMLU-Pro 和 HotpotQA 各 140 道留出题、每题两次、共 12 组。固定多 Agent 对照 H_J 在两项上的结果为 83.93% 和 80.01%，强单人对照 S1 为 91.79% 和 82.64%。两份材料分别回答“机制能否发生”和“整套方法是否有稳定收益”，后者的题型和策略与教师课程执行入口也有区别。[协作事件](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/mid-test/collaboration-example/README.md) · [留出集报告](https://github.com/JiongJiongJiong2/NLP/blob/cdf9a8e71ae8de5c4e97f378455c7d5adf9c5f7f/docs/members/bounty/evidence-debate-20261116/README.md)

老师提供三个连续场景，每个场景四个指定角色、两个阶段。预约仪表盘明确要用第一阶段的应用和记录。新闻、基金也要求同一团队延续上下文。六阶段不能直接充当六份彼此独立的路由样本。原题没有官方评分量表、参考答案或可执行测试，公共平台已有场景接入、阶段快照和人工评审记录。讨论“加深测试”时，已经有这些材料可以接着用。[题包说明](../benchmarks/mid-test/README.md) · [评审指南](../benchmarks/mid-test/review-guide.md) · [研究约定](research-contract.md)

## 最接近的研究怎样证实或质疑这个想法

| 原始研究 | 选择对象、对照和结果 | 对课程项目的启发 |
| --- | --- | --- |
| Bischl 等，ASlib | 2014 年 SAT 竞赛案例中，35 个求解器、300 道题。最佳固定求解器解决 77%，每道题事后挑一个能解决的求解器可达 92%。 | 两者之差是可供选择利用的空间；要获得它，还需能在运行前选出合适的求解器。正式检索词是 *per-instance algorithm selection*。[ASlib 原文](https://arxiv.org/abs/1506.02465) |
| Liu 等，Constructive Specification for Plug-and-Play Learnware Agents，2026 | 把 40 个 API 型和 96 个工具增强型 Agent 当作黑盒。在六个已知基准的留出题上，用历史实测建立画像并匹配，平均正确率 86.59%；GPT-4o-mini 阅读候选说明后选择为 74.16%，固定 GPT-4.1 为 83.82%。 | 最贴近用共同测试认识两套现有系统。任务以问答为主。固定 GPT-4.1 是指定对照，论文中这些数值不能直接给出相对整个池子最佳固定候选的提升。[论文表 1](https://openreview.net/pdf/b14d06632d64423693715a27e029182cf474c595.pdf) |
| Yuan 等，FlowBank，2026 预印本 | 运行时为新题选一条预先准备好的完整工作流。在 MATH 上，精选候选的事后最优得分 83.74，实际分派 69.34；保留全部候选后，事后最优升至 92.04，实际分派降至 68.11。 | 一套系统能在某些题上补位，与入口能识别这些题，是两个可被数据分别否定的主张。候选是同一搜索流程产生的工作流，同学各自开发的系统有更多差异。[论文表 2](https://arxiv.org/html/2606.11290v1#S4.SS3) |
| Kim 等，Towards a Science of Scaling Agent Systems，2026 年修订版 | 六个基准、五种架构。统一总 token 预算时，Finance Agent 的单体与中央协调均值为 34.9% 与 63.1%；PlanCraft 为 56.8% 与 28.2%；SWE-bench Verified 为 52.2% 与 50.6%。 | 金融资料可以分头查；连续操作彼此依赖时，交接会消耗预算。任务的依赖结构值得研究，论文没有测试 LYJ 或 HZR。[论文 §4.2](https://arxiv.org/html/2512.08296v3#S4.SS2) |
| Keyu 等，BiCSRouter，ACL Findings 2026 | 选择单 Agent 加深推理或多 Agent 协作，并兼顾预测效果与成本，在 MBPP 与 MATH 对照 15 种基线。 | 已有同行明确将“跨系统选择”当作研究问题。它也调整系统内部配置，任务主要是编程和数学解题。保留现成两队仍可构成有意义的课程研究，构想本身已有先例。[ACL 论文](https://aclanthology.org/2026.findings-acl.947/) |
| Shi 等，AgentSelect，ICML 2026 | 从 40 多个来源整理 111,179 条查询、107,721 种可部署候选、251,103 条正向交互记录，研究根据任务叙述推荐 Agent。 | 能力描述与历史记录可用于推荐，但只知道谁成功过，就难以知道未被选的另一方会不会同样成功。对只有两个候选的课程项目，保留成对的成功和失败很有价值。[ICML 论文](https://proceedings.mlr.press/v306/shi26ac.html) |
| Kumar 与 Saminathan，2026 预印本 | 在四个基准、290 道题和 2,610 个冻结候选结果上评测四种模型路由器。三种总选或几乎总选同一档。唯一明显随题变化的路由器，在四个基准上均未检出优于保持分配比例的随机对照。 | 这是模型档位实验。它给出了简单而有力的反问：假设某入口把 80% 的请求给 HZR，把这 80% 的题随机重排后，结果究竟差多少？[论文与口径](https://arxiv.org/abs/2608.14641) |
| Liu 与 Han，What Does a Harness Buy?，2026-11-18 修订的预印本 | 七种模型、三种 coding harness。若干配置中，更换 harness 与原配置重跑引起的单题成败翻转相近；特定配对里 OpenCode 在一个模型上落后 8–9 个百分点，在另一个模型上领先 14 个点。 | 架构表现依赖模型。两套原装系统的胜负可以指导实际分派。要将胜负解释为某种组织机制带来的优势，则还需要控制模型等因素。[论文 v2](https://arxiv.org/abs/2610.04433v2) |

## 业界如何处理完整任务

**GitHub Agent HQ 保留独立执行系统，由开发者选择。** 2026 年 2 月的产品公告允许将一条 issue 交给 Copilot、Claude、Codex 中的一个，也可同时交给三者，看到独立的草稿 PR 和日志。这里最接近“让两位的架构各自完整存在”。这篇公告的证据是选择权、统一入口和结果可比，未报告自动挑选最优 Agent 的准确率。[GitHub 公告](https://github.blog/news-insights/company-news/pick-your-agent-use-claude-and-codex-on-agent-hq/)

**Amazon Bedrock 按请求意图决定是否直达专家。** 其 2025 年 3 月正式发布的协作功能允许意图明确的请求直接交给专业 Agent，含糊或复合请求可回到主管协调。研究团队在旅行和房贷两个限定场景分别标注约 100 个路由标签，路由分类准确率分别为 90%、92%；端到端目标成功率为 85%、95%，每轮平均路由开销为 751、627 毫秒。产品有自动分派的成熟用例；在两个同样有资格接单的通用系统间预测胜者，仍是另一项实验问题。[AWS 发布公告](https://aws.amazon.com/blogs/machine-learning/amazon-bedrock-announces-general-availability-of-multi-agent-collaboration/) · [Amazon 研究报告表 7、8](https://cdn.amazon.science/bc/1e/1202475d44a6842a065dd4adf9b9/towards-effective-genai-multi-agent-collaboration-design-and-evaluation-for-enterprise-applications.pdf)

**Lyft 把客服请求交给可独立部署的工作流。** 2026 年 5 月的工程文章描述，司机和乘客有各自的入口，司机客服在对话中识别出损坏索赔后，可以转给专门工作流。Lyft 报告上线若干新 Agent 后 AI 解决率上升 16%，并持续看延迟、工具调用与生产对话质量。数字覆盖整批上线变更，文章没有单独估计路由对提升的贡献。[Lyft 工程案例](https://www.langchain.com/blog/lyft-built-a-self-serve-ai-agent-platform-for-customer-support-with-langgraph-and-langsmith)

## 怎样理解“更深层的测试”

**对成品问一个可以证伪的问题。** 以现成的预约题为例，“页面声称取消成功”与“Alice 取消后 Bob 真的能订同一房间和时段，刷新后记录仍正确”会得到不同的答案。新闻题里，稿件是否存在、引用是否支持那个具体主张、作者是否能自行找到来源，分别考查交付、证据判断和检索。申请课程系统 Agent 的能力成绩时，应能追到实际 Agent、工具调用、观察值和必要的返修复测；外部复核可以验证成品质量。τ-bench 用对话后的数据库状态及必要回复判分，还报告 GPT-4o 在零售场景单次成功率 61.2%，同题八次全过的比例低于 25%。加深测试也可以是在同一用例上问清楚“它能多稳定地做到”。[课程评审指南](../benchmarks/mid-test/review-guide.md) · [τ-bench 表 2 与图 4](https://arxiv.org/html/2406.12045v1)

**把“合适”落到用户在意的结果。** 若两套都通过相同六题的最终验收，只用最终通过数评分，则这六题的通过数已经封顶。此时质量门槛相同时谁更快、谁更少需要人工介入、谁第一次就能交付，仍可能有差异。反过来，若关心独特能力，最有信息量的是一方稳定做到而另一方稳定做不到的题，以及这种现象是否在新题上再次出现。将两个系统都跑过之后再挑出的最好结果，只能估算潜在空间；看到了新题描述就做的选择才能反映入口的价值。[ASlib](https://arxiv.org/abs/1506.02465) · [FlowBank 表 2](https://arxiv.org/html/2606.11290v1#S4.SS3)

**保留公平比较所需的上下文。** 同一原始任务、资料权限与截止日、允许的人类协助、重试机会、用量和真实经过，都会影响解释。固定使用 LYJ 或 HZR 是最直接的参照；按领域的简单规则能说明复杂入口多贡献了多少；保持相同比例的随机分派能说明有没有挑对具体题目。若顶层在“定义任务”时还增加了澄清或改写，把相同澄清后的描述给固定系统，才能看出改进来自更好的题面还是选择了更合适的系统。已反复修过的六道题是开发证据，对陌生任务的判断需要另有例子。[项目研究约定](research-contract.md) · [模型路由对照](https://arxiv.org/abs/2608.14641)

**这两天值得讨论的分歧。** 如果 LYJ 从来没有独占通过一题，却能在某类请求上用明显更低的成本稳定交付同样质量，这是否足以让团队选择它？若答案是“是”，路由的核心是质量约束下的效率。若目标是解决原本做不出的题，讨论应追问两位同学各自最有把握举出哪一对胜负会反转的新任务，以及在接单那一刻，什么线索足以让人提前作出选择。
