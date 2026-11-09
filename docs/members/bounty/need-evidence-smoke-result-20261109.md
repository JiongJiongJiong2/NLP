# smoke-bearer-20261109：一次在线冒烟结果

2026-11-09，Asia/Hong_Kong。结论：**PASS_SINGLE_SMOKE_ENGINEERING**，仅表示这份已知公开单题的单Agent工程验收通过；原STOP_D及全部旧封存不变，不恢复D/E，不推断协作收益、统计性能或服务长期可用。本次授权已执行完毕，无后续在线请求许可。

## 身份、授权和执行

用户明确授权 HKGAI 单题、单Agent、一次尝试，最多4次逻辑调用、4次HTTP、120秒，验收失败/未知即停止、不重试。冻结plan SHA-256 `11d978cb17d8c6ed7727fce091e405d6ab407bb69e1c006af793a7db1e127205`，源码commit `ea79d037bc9d6c482079bf0ab0ae0b5b84fe25f6`；授权记录 SHA-256 `1cca1ceb21cb26219e75b3e0eea27168791eb4890e82956a1b37f2bfa8a77eab`。启动前和逐模型请求前校验冻结身份，源码及输入未改。此文档为执行后新增，不参与冻结试验输入。

实际走共享Pi0.57.1、HKGAI api1.hkgai.net/v1，请求模型 `t2_hkgai-v3_fp8_1m_e7`、temperature0、每请求max_tokens2048。仅A、S路径、一个实际final根，从空状态开始，无helper、跨题记忆或前缀回放。没有重跑、自动HTTP重试、额外故障注入、改模型/地址或继续其它实验。

## 逐项验收

| 验收项 | 结果 | 权威证据/口径 |
|---|---|---|
| 一次合法实际根 | 通过 | sealed output的根runtime成功，只有1个A/final phase，题ID及corpus哈希匹配，未用子任务伪装根 |
| 根答案及语义 | 通过 | t1=refuted；解释指出原文禁止在同一请求使用多种token传递方法，直接反驳题目中的允许性断言；实施者封存后复核，无独立人工声明 |
| 必要原文引用 | 通过 | 唯一引用rfc6750/p1，真实read事件属于本根A；原文逐字包含在保留RFC完整原件中，passage SHA-256为4752fc832635b6626c73e531224b9659c82d0e192f19fff4a1eacccfa5ae9675；Section 2说明与原文标题一致 |
| 公开Bearer标题进入实际请求 | 通过 | 第1次尚未取得检索结果；第2、3、4次实际送模body均完整含“RFC 6750: OAuth 2.0 Bearer Token Usage”，不存在误脱敏的Bearer [REDACTED] Usage |
| phase/wire/attempt完整性 | 通过 | inspectAttemptV2 valid=true、issues=[]；4/4 wire body重算SHA256相等，phase哈希及完整文件seal均通过；body来自冻结传输实际使用的字符串审计钩子，不声称另有远端抓包 |
| 凭据保护 | 通过 | 冻结runner逐文件扫描全部sealed attempt，实际配置key未出现；离线复核使用该结果，不再次加载凭据。审计钩子不接收认证头，实际key不写入报告或导出 |
| 请求模型与参数 | 通过 | 4请求模型与冻结值相同，temperature0、max_tokens2048，无配置漂移。服务端实际revision/底层路由未提供，按预注册局限保留，不将请求名当作实际revision证明 |
| 请求成功与完整usage | 通过 | 4/4 HTTP200，4/4 SSE正常结束且usage完整一致，无认证/明确部署错误 |
| 调用与墙钟硬限 | 通过 | 实际及持久预留均4逻辑/4HTTP，单根29973.595041ms＜120000ms；8条预留记录，无退款；工具4单位，派发1 |
| 首次明确部署错误后停止 | 本次条件未触发 | 在线部署错误事件0，不以此声明在线重新测到错误停止。修复commit的本地SSE分别验证HTTP404-after-tool和HTTP200 SSE-error首次明确信号后零后续请求；未为补测追加在线请求 |
| 失败/未知停止与单次约束 | 通过 | 所有本次必验项均已确定；机械ended最初为AWAIT_SOURCE_SEMANTIC_REVIEW，封存后完成语义/标题/来源复核才形成最终结论；没有改变机械原件或再试 |

原文核心规则是客户端不得在每个请求中用多于一种方法传递token；“有三种可用方法”并不允许在一个请求组合多种。根答案的说明和唯一证据充分，不需要其它协议、部署事实或隐含gold。答案中的“Adopted”只是A对本题原文的表述，实际没有helper，不计协作贡献。

## 逐请求计量

| 逻辑调用 | HTTP | 输入token | 输出token | 总token | reasoning分项 | 公开标题 |
|---|---|---|---|---|---|---|
| 1 | 200 | 2572 | 205 | 2777 | 79 | 尚无检索观察，不要求出现 |
| 2 | 200 | 3664 | 86 | 3750 | 8 | 完整保留 |
| 3 | 200 | 4134 | 310 | 4444 | 38 | 完整保留 |
| 4 | 200 | 4649 | 243 | 4892 | 0 | 完整保留 |
| 合计 | 4/4成功 | 15019 | 844 | 15863 | 125 | 3次实际续轮保留 |

reasoning125是服务报告的输出分项，已包含在844输出里，不能再次相加；缓存字段也不另加到prompt_tokens。usage完整率4/4，没有缺失。服务价格/金额封顶仍未知，不提供虚构金额或收费推断。该单题已知工程校准不形成新准确率/延迟优势估计。

## 封存与复核入口

原始目录：`runs/need-evidence-repair-20261109/smoke-bearer-20261109/`。

- plan/task/corpus、authorization、execution-started、reservations、execution-ended和live-console完整保留。
- `attempt/`保存原始根答案、实际phase/wire请求、来源访问、trace、ledger和文件seal；不改写原件。
- `final-review.json`及sidecar为逐请求和逐项复核，SHA-256 `7d5c613026d18ad45d79c2578ebe8dc12814db563b0c7cd10b17d7dea937a9bd`；独立保存review-smoke.mts及执行日志。
- `preservation-after-smoke.json`核对旧3439文件未变、原repair两个导出包哈希未变、STOP_D不变；新增本次1尝试4请求不移入旧实验分母。

独立导出放在 `runs/need-evidence-smoke-exports/`，不覆盖旧包，不含.env/node_modules。包含本地审计私有轨迹，只作本地复核材料，不擅自公开或push。重放seal无需凭据；重算完整冻结plan需检出ea79d03、匹配Node24.22.1/锁文件及原路径，不能以报告后的源码身份重跑旧started计划。

本次授权仅此计划，已用完4请求且验收结束。即使存在其它历史余额，也不进行第二次冒烟、D/E恢复或新的在线研究；未来工作另行冻结、另行授权。
