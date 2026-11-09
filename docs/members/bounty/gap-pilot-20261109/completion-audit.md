# 新试点的离线完成审计与真实阶段缺口

本表对应新goal的授权边界①，不是研究已完成。当前真实提供方请求0；旧smoke批准只覆盖已结束的单题，旧STOP_D、所有旧授权和封存不变。完成所有离线事项后才能申请一份新P/条件Q审核包。

| 明确要求 | 可复核材料 | 当前证据与限制 |
|---|---|---|
| 核对旧资产、保持STOP_D/旧封存 | asset-audit.json、prior-assets-sha256.json、baseline-r1日志 | 3507旧文件未变、159份outer seal；原R1签名/计量只读复核；真实smoke仅单人通过 |
| 新ID、最小可辨识问题、R/H边界 | design.md、pilot-v3.ts、R/V测试 | C/V计算干预不同；R/H相同，故只有工作流问题可辨识，不采购身份优势对照 |
| 固定普通任务/家族/顺序/分母 | evaluation/data/gap-pilot-v3.json、原freeze/原文跨度、审核计划files | 4题P/4题条件Q、4家族互斥；选中题无旧实际模型attempt。作者/文体/小语料高天花板限制如实保留 |
| 自然发单与不发单/无决策 | researchPrompt、实际resultCount、选择日志、direct/no-decision夹具 | 最多4调用总前缀，合法continue_self可续至自然request/finalize/stop；末轮yield不强迫peer；实际零命中证明、全部公开目标列表（跨目标已读前提不漏派）；不补付费决策或后来点 |
| 相同前缀/语料/工具与强单人预算 | wholeRootContinuation、配对envelope、checkpoint/预算测试 | C/V均全部剩余20调用/600秒根资源，导入观察/进度、新密钥；两者同样bounded-state-reset，无完整隐含思维连续性声明 |
| 接/拒/正反报告/真根 | signed service、pilot协议测试、持久fixture与本地SSE | 接单按实际工作，不买accept轮；拒单、负报告、错误拒绝、反证均验；不能当真实模型能力 |
| 来源、实际请求与隐私 | inspectAttemptV2/ContributionV2、原Bearer回归、local SSE body比对 | 同unit读权/引用/签名、盲packet、key不落盘、projection哈希；真实过程还需逐请求审计 |
| 错误/预算/停止 | 首次部署HTTP/SSE错误回归、BatchMeter、独立stage timer与单次marker | 所有HTTP/逻辑fsync预留、源漂移/usage缺失/取消/部署等停止；无重试或started恢复 |
| 全流程mock dry-run、强负例、可回放demo | gap-pilot CLI、mixed/direct/no-decision/refusal夹具 | 自动review仅fixture；P正门控、Q拒绝、篡改decision阻断、不重复和无live授权已测；模拟零token不能通过真实Q |
| 判分/贡献与条件Q冻结 | review模块、schema、全部请求分母、纯门槛矩阵 | 前缀先审，再去映射匿名源文语义，全部C/已选V含失败；贡献不能只看adopt；已读事实的unknown澄清另需合法C判断/解释错（非仅格式/漏引用）与V对、正式必要解释及owner使用，不能算新事实或假称先前错误。P资金1.5档不是效果成功；Q严格逐点不增算量 |
| 全仓验证和默认 | npm run check/demo日志 | 最终181项全仓测试/两套类型检查/构建及默认demo通过，日志/确切冻结点在审核包；不以一个测试结束 |
| 完整新额度包 | clean源码、P/Q计划及外层SHA256、dry-run与未授权拒绝探针、export | 所有独立离线事项后生成；最多240逻辑/HTTP、7200秒执行；价格/revision/seed未知，旧额度不转移 |
| 真实P与按门槛Q、封存/失败分析/go-stop | 尚无 | 必须新授权；当前不能把mock结果填入真实性能表，也不能宣称研究goal完成 |
| 默认、演示、课程清单 | usage.md、原团队归属表 | 默认S/C、可演示R/W，真实collab收益未知；团队正式闭集/HITL/网络/CRUD/截图等待团队，不代验 |

批准后执行者持续执行全部已授权阶段，不逐里程碑索批；P失败/机会不足则离线分析收尾STOP，P通过且授权Q则自动跑冻结Q并收尾。无批准不发一条真实请求。每轮读取runs/gap-pilot-20261109/progress.json的stage/hash/spent/stop/next字段；记录与开始标记只认一次，不以“继续goal”当新额度。
