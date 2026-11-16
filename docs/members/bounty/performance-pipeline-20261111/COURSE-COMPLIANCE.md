# 课程符合性：阶段 O 的实证状态

2026-11-11。原文为用户课程附件 Pasted text.txt。三角色是本轮设计要求，不是把课程的2–4组员人数误读成Agent数量。以下区分实现、接线及实测，未完成项不能靠接口或脚本名填满。

| 要求 | 已实现/接线 | 已实测证据 | 尚缺/限制 |
| --- | --- | --- | --- |
| 同一HKGAI/DeepSeek | 新管道共用PiRuntime + compatible-sse-v2，可用已有ust配置 | 离线Pi及127.0.0.1 SSE；历史HKGAI不变 | 新线上已获额度并执行64请求；G完整、D部分，服务计量边界停止，不能声称完整性能优势 |
| 高层任务自主分解 | Owner在fixed生成范围检查单，在DAG生成至多6节点图；两种结构；有界并发 | 三结构×五方法15脚本案例、完整控制器本地SSE、依赖/关键路径屏障 | 结构化代理任务D只运行首题；新增高层v2由Owner生成目标/图的mock案例，真实高层自主质量尚未验收 |
| 三角色实际参与 | 两worker需要正式有来源交付，Owner实际根返回 | packets、task.started、modelActors与根ID验证 | 真实主方法合规率待测；不能以三个配置名代替交付 |
| 私聊/含人的群聊 | Conversation本地消息总线；send/read工具已接三角色 | human→指定角色私聊、角色群聊、其他角色不能读私聊 | 已接最小CLI、持久会话和公开任务状态；无外部消息服务 |
| HITL | ask_human工具；未答问题阻断后续请求和写入 | 请求前零扣费拦截、真实Pi同响应ask后写拒绝测试 | 有host回调/交互CLI时同根等待恢复；无回调返回pending。无进程崩溃快照恢复 |
| 角色记忆/演进 | 三私有JSON记忆，根开始快照注入、执行观察更新 | 同角色跨题可读，异角色隔离；不保存gold/答案 | 已接条件过程检索和warm/cold冻结隔离；M因本轮服务边界未运行；预写过程规则的触发/检索不等于学会新技能 |
| 私有文件CRUD | 三角色MD/TXT读写覆盖/删除/list；拒绝路径和符号链接 | CRUD/跨角色/跨根/符号链接测试 | 是闭包约束文件服务，不是隔离任意宿主代码的OS沙箱 |
| 编写/测试/执行代码 | run_isolated_js接既有QuickJS Worker，每次独立guest | solve(3/5)返回4/6；读取process被拒绝 | 纯JS JSON函数，无shell/Python/宿主文件或网络桥；自拟测试不是独立根评分 |
| 互联网检索/数据获取 | 冻结完整RFC检索read/search与来源哈希接线 | 6开发+12确认题来源与切片哈希、必要引文检查 | 冻结语料不等于联网搜索；已接官方RFC范围联网检索/获取并真实GET验收；不是全网搜索引擎，主评估关闭联网 |
| Git commit/push | 已接角色本地仓库工具 | 三角色真实本地commit+bare push，路径/身份/符号链接拒绝 | 外部GitHub push禁用；本地push不算GitHub上传，也不算学生贡献 |
| 根质量/端到端耗时 | 自动计量请求/HTTP/角色/区间；独立canonical结构化评分；自由正文仍需hash绑定复核 | 封存篡改拒绝、评分正反例、canary | 批次run/score/report及冻结已接线并通过完整本地SSE；已获首题根结果，但完整开发/确认与收益未完成；有限结构化验收不代表自由正文NLI |
| 纯文本/简洁UI | Markdown/TXT结果，离线CLI例子 | demo:performance-pipeline | 不开发复杂UI或办公格式 |
| Git历史/组员贡献/课程报告 | 历史提交原样保留，本地新实现持续形成 | 当前Git差异与日志 | 不编造组员贡献、截图、闭集或最终成绩；提交与远程发布未自动执行 |

关键代码：src/strategies/bounty/performance-pipeline/{pipeline,session,state,communication,code-tool,scheduler}.ts。对应测试：tests/performance-{pipeline,actions,concurrency-sse,data,score,scheduler,resources}.test.ts；测试均为离线工程证据。最终交付前逐项更新本表，缺项不因主研究停止而隐藏。

最新阶段证据与计数见progress.json、RESULTS.md及OFFLINE-READY.md。原课程闭集尚未提供，GitHub上传未授权，组员贡献材料未伪造；这些不能由工程测试替代。

新增高层案例证据：`runs/course-natural-v2/course-e2e-acceptance-v1.json`，维护文档→comparison.md/decision.txt，规则→check-report.md/validator.txt；每例12次synthetic Pi调用、0学校请求。Root预算包含Owner需求派生，未预填targetIds/requiredFields/图。两个worker实际packet与文件、7个独立guest验收输入、宿主访问拒绝均有记录。真实模型验收仍是新范围，原1812批准不适用。
