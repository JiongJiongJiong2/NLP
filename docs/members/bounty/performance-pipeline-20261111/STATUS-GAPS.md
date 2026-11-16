# 当前差距：离线实现与真实实验分开

2026-11-11。基点 `76dfe410f698f824418a3818d4477e9d77ba6d2e`，当前改动尚未提交。用户设计文件不是已完成结果，也不是付费批准。旧 R1、P 及其原始记录原样保留；本轮已获1812档授权，实际64次逻辑/HTTP尝试；G完成、D3/18后因计量边界停止。

| 项目 | 当前证据 | 剩余边界 |
| --- | --- | --- |
| 模型入口 | Pi两包0.57.1、compatible-sse-v2；配置固定 `t2_hkgai-v3_fp8_1m_e7` / api1.hkgai.net/v1 | G实测支持本窗口width2；请求e7、返回e10标签，物理修订未知；不自动换模型 |
| 编排 | S、E3-fixed、E3-DAG、E2、E3-serial；两个worker正式packet，Owner真实根返回 | 合规模型自主规划与任务质量待 G/D/A/C |
| 预算与并发 | 同根24calls/24HTTP/120工具/12dispatch/600s；宽度1/2/3、取消/drain、持久预留 | 学校服务是否支持有效并发待G；旧余额不可转入 |
| 验收与冻结 | canonical结构化Markdown实际根、封存、独立离线评分；背景/替代证据、错误推理等正反例 | 有限字段代理任务，不是任意自由正文NLI；同一构造者标注，非盲审 |
| 批次 | G→D→一次合格DR→A/C→可选M；签名阶段凭据、源码快照、确认冻结、停止与不重跑恢复 | 新付费批准缺失；D首题S通过、fixed/DAG失败，余15D及DR/A/C/M未运行；不足以作完整比较 |
| 记忆 | 三私有过程记录、实际更新/检索、跨题隔离、固定warm/cold与历史成本 | 真实M因服务边界未运行；过程规则是预写的，历史只触发记录/检索，不称学会技能 |
| 课程工具 | 私聊/群聊/HITL、MD/TXT CRUD、隔离JS、官方RFC联网获取、隔离本地Git工具 | 全网搜索、真实GitHub上传、学生贡献材料和课程闭集成绩未完成或未授权 |
| 研究结论 | 脚本/真实loopback HTTP工程验证，完整计划分母与计量覆盖报告 | 有部分真实失败与开销证据，尚无完整正/负效果结论；默认S |

历史反证保留：R1 S/F均12/12，F/S耗时比约1.544938，S有一次usage缺失。P四个合法根中三个通过，V配对为0，25次HTTP，不能估计协作效果。路径分别为 `runs/text-evidence-plans/r1-frozen-20261108/derived/r1-reviewed-v1/FINAL-REPORT.md`、`runs/gap-pilot-20261109/FINAL-RESULT-R4.md`。

定向文献条件仍为：S必须具备真正的工具并行，不能把函数调度优势冒充多人推理优势；等调用上限不是等token计算量；多候选择优研究依赖在线评分器和更大采样预算，本轮不照搬。[LLMCompiler](https://proceedings.mlr.press/v235/kim24y.html)、[等思考token反方](https://arxiv.org/abs/2604.02460v2)、[Parallel Agent Teams](https://arxiv.org/abs/2611.09798)、[WorkflowArena](https://arxiv.org/abs/2611.12856v1)。最后两项及LLMCompiler已在最终审计中再次核对作者原页；只保留影响本设计的条件，不扩大研究。

停止后已实现独立course-natural-v2高层入口及两个离线端到端案例，原输入无目标/字段/图。它不替代正式闭集或真实HKGAI高层验收，也不消费原性能额度。
