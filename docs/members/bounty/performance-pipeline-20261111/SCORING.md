> 当前执行状态：原1812档已明确获批并运行G36+D首题三根，合计64次学校请求；D因fetch失败缺少usage停止。后续DR/A/C/M均未运行。下文保留实施过程记录，最新真实结论见RESULTS.md和live-full-v1/final-report-v1.md；课程高层入口v2是独立离线版本，不混入本次比较。

# 新评分链：结构化事实与全文复核分开

状态：已实现评分模块与离线正反样例，真实数据和批次入口待接线。本文件不修改旧评分或历史成绩。

公开目标可以通过 requiredFields 声明需交付的事实字段，模型在 claim.findings 填值。私有 Gold 保存合法判断、字段可接受值和必要证据包，独立评分检查目标完整性、字段值、来源真实性、哈希和必要引用组合。字段按Unicode/空白规范化精确匹配，不能靠解释包含一个关键词就通过；数据构造时必须枚举真实可接受的值并公开要求字段键，不能临时改gold以适应模型答案。

该检查不能自动判定自由解释和Markdown的语义一致性。`gradeFinal`只返回structuredPass；`gradeSealed`要求绑定同一outputSHA256的全文核对记录，缺记录时rootPass=null（待评），不会用字段通过冒充根完成。复核记录必须写实际reviewer及局限，实施者自审不得声称独立人工或盲审。明确不一致即rootPass=false。运行状态、结构合法、结构化事实、全文根通过和方法合规分别报告。

运行封存只依赖seal.ts，不依赖score.ts或Gold；score.ts在NLP_PERFORMANCE_EXECUTION=1时触发导入canary。离线测试证明pipeline可在该环境加载、scorer被拒绝；这是代码接线的防误用检查，不是隔离宿主用户的OS安全边界。模型工具不暴露任意文件路径、评分模块或Gold。正式运行入口还须强制设置该环境和固定评分版本。

输出必须先写output.json，sealScoreInput以独占创建保存output字节哈希、公开任务哈希与语料哈希。评分核对封存并要求实际runtime answer解析后等于final；不能后台改根。复核不能修订答案。封存重复与字节变动拒绝，旧封存不回写。

当前回归覆盖：正确字段、解释措辞变化、相同真实引用但错误结构化推断、缺必要引用、把不足判否定、错版本、多余重复背景引用、伪造/过期哈希、漏目标；正文与字段矛盾不能由自动字段检查豁免，需全文复核。额外真实且不矛盾的背景材料不应自动毁掉根；“背景”的相关性与矛盾由全文复核判断。尚待用真实多目标任务和独立评分进程验证全套数据。

## 阶段O收尾：实验采用可自动验收的结构化备忘录

原自由正文模式保留，依旧需要绑定输出的真实复核，不能由Codex或额外LLM替代人类后声称“无模型裁判”。为使首轮实验不依赖逐根人工判断，按EXPERIMENTS第2节允许的结构化范围，新增公共deliveryFormat=structured-memo-v1，D/C/M全部28题和所有方法统一采用。

最终claims只含预先声明的verdict、findings与完整引用，不含自由解释。scope/条件也必须是公开要求的字段，不能添加未验收的新事实。prepare_final只验证格式和来源，并由**已提交的原始字段**生成固定Markdown；不读取gold、不修正标签或值。模型须把返回的完整JSON/Markdown作为其实际root回答原样提交。评分验证真实root解析值与final一致、Markdown与同一公开renderer完全一致。输出后追加一句矛盾正文或偷偷改字段均拒绝，不由后台改写模型答案。因此该模式不需要LLM judge，rootPass可自动计算。

这是有限协议事实/条件备忘录的代理任务验收，不声称自动验证任意自由文本论证、模型内部推理或现实世界所有有效证据。worker解释仍属未验证材料；只有最终已交付字段计分。除必要证据外的真实背景引用不会自动毁掉根；正文只称其为read references，不把每个背景都说成主证。

私有标注增加evidenceRequirements：每个必要事实的来源要求取AND，每项可有多个完整引用包取OR。构题脚本在模型试跑前枚举所有**相同字面来源锚**的出现位置，包含跨片段情况，避免只认首次出现。它不穷尽语义不同措辞的所有替代依据；这一保守边界在报告披露，不看C结果后改gold。确认材料作者已知的局限不变。OAuth迁移题已明确token endpoint Section5.1，UUID例子改用有效格式，均发生在任何学校模型试跑/冻结前。

新增离线反例：同源错误字段、规范化正文后追加错误断言、未请求的新事实、真实额外背景、合法替代引文、未涉及事项误判refuted。三种方法在实际Pi根返回同一规范格式并独立封存评分的脚本测试通过；不代表模型能力结果。

独立单根命令已可运行：`node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/performance-pipeline-score.ts --output OUTPUT --task PUBLIC_TASK --corpus PUBLIC_CORPUS --gold PRIVATE_GOLD --out NEW_GRADE`。可选`--plan`核对冻结公开/评分文件，写入独占新grade，不联网、不加载.env；正式按阶段终结后批量调用仍待batch controller接线。默认demo:performance-pipeline现使用规范结构化备忘录，保存公开task/corpus、实际output与seal及明确标注的fixture-gold；后者只是合成演示标注，绝不是实测题Gold向真实模型注入。`--freeform`保留旧工程演示。

批次验收增加了两层封存：先有每根 `output.json.seal.json`，所有计划行成为 submitted/failed/not_run 后才写独占 `batch-terminal.json` 与 SHA256。独立批次评分先校验所有已存在输出的哈希，再打开 gold；任一输出被改动则拒绝整批评分。未运行项仍保留在计划分母中，另列已尝试分母，禁止把服务边界后的缺失当成模型已失败或悄悄删除。T* 对失败和未运行均记600秒，是预定惩罚指标，不是已发生的服务耗时。当前报表尚未提供完整确认集配对区间和 token 覆盖分析。

最新合成链路证据：`runs/performance-pipeline-20261111/offline/demo-Jmr8pZ/grading-summary.json`，15根在全部封存后由独立规则评分进程验收。15/15只验证脚本 fixture 与封存评分的一致性，不证明真实模型能力或三人性能收益。

批次规则报告现已单列实际调用计数覆盖、真实完整 usage / synthetic / unavailable 根数、已知输入/输出/总 token，以及每个成功根分摊的已知调用。任一根计量不完整时，总数只能作为已知下界，journal 预留量不能冒充实际 HTTP 数。没有学校单价依据，因此人民币等货币成本仍写 unavailable。请求区间使用并集计算 busy wall、至少两请求重叠时间、额外重叠容量与 peak；请求时长相加不是端到端耗时，非请求墙钟也不能冒充可避免闲置或纯交接耗时。
