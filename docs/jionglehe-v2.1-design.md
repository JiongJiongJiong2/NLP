# JiongleHe v2.1 设计冻结（2026-11-16）

状态：design-frozen，按 [版本计划](jionglehe-v2.1-plan.md) 开始构建；尚未通过发布门槛。沿用原四角色与 v2 的三个架构开关，新增成员 v2.1 接入，不改变旧版默认行为。

## 执行与接收状态

每个模型执行仍最多六轮，总预算仍由公共运行器控制。可选运行策略实际限制可用工具：规划/重规划/建议/复核仅读文件，工作可读写；v2.1 不提供 text_stats/read_shared/直接真人工具。同一次执行重复的相同只读请求只允许一次；每次执行最多八个工具调用。最后一个剩余模型轮次移除工具并明确要求按当前协议提交有证据的结论或不足，不靠提高轮次上限。

工单状态为 draft → independent-check → peer-review → accepted；不满足独立条件的 done 返回原负责人修正。代码检查先于不可变 accepted；阶段整体检查先于阶段记忆提交。每工单最多四个工作轮次，一次已知用量的运行失败恢复（仅长度/轮数耗尽），一次格式修复；仍走公共 context.execute，新执行和所有失败消耗均累计。取消、未知用量、凭据/网络等错误不作为可重试的工单失败。已 accepted 的工单与文件不重做、不覆盖，后续修正只能用新工单/新版本显式替代并重验依赖；阶段二无法弥补阶段一未交付。

独立检查失败仅把检查 ID 与违反的公开契约描述传给模型，测试源码、保留输入与预期值不注入提示。前次失败不会被改写为成功。对代码执行采用静态内容检查、清理环境的 Node 子进程、文件读取白名单和 15 秒超时；这是受控代码验收边界，不承诺通用恶意代码安全沙箱。

## 受控软件 API v1

阶段一须由 Agent 生成 `booking-v1.mjs`、Markdown 用法和四角色有意义的工单产物。模块只用内存与标准 ECMAScript，不读取环境、文件、网络、不启动进程或动态生成代码。固定房间 A/B。导出 `createStore()`（独立且不暴露可变内部记录的 opaque handle），`book(store,room,start,end)`（返回带唯一非空 id、room/start/end/status:active 的副本），`availability(store,room,start,end)`，`cancel(store,id)`（首次取消 true，未知/已取消 false，保留记录并释放时段），`listBookings(store)`（所有记录的防御副本）。为使失败插入的 ID 原子性可观察，ID 格式在本次设计冻结时明确为每 store 独立的 booking-1、booking-2 等顺序字符串，仅成功插入递增，取消后不复用。

时间接受合法 UTC `YYYY-MM-DDTHH:mm:ssZ` 与 `YYYY-MM-DDTHH:mm:ss.sssZ`，包括 `.000Z`；拒绝非法日历日期/时刻、未知房间和 end<=start。冲突判定为同房间 active 的半开区间重叠；失败插入不得修改记录或消耗 ID；相邻时段与不同房间可以同时预约。禁止调用者通过返回值、handle 的公开可变属性或伪造 handle 操纵内部记录。

阶段二保持阶段一模块字节不变，生成 `usage-v2.mjs` 和 Markdown 用法，导出纯函数 `summarize(records,from,to)`，返回 `{byRoom:{A:metrics,B:metrics},totals:metrics}`。metrics 必须有 activeCount/reservedMinutes/cancelledCount/cancellationRate，允许无关诊断字段。仅选与 [from,to) 相交的记录，active 预约时长按范围截断为分钟，cancelled 只计取消数，rate=cancelled/(active+cancelled)，空分母为0；总计合并两房间。不得修改输入。浮点分钟/比率用绝对误差 1e-9 验收。非法范围抛错。Stage 1 与 Stage 2 的独立检查分别只加载该阶段必需模块，阶段二重验预约核心和文件保留。

## 测试冻结与预算

将过去17项基础案例与毫秒、非法日历、opaque handle/直接篡改、ID原子性及阶段保留合并为必需套件。开发 case 为 `dev`，最终为 `final-a`、`final-b`，各使用预先固定且不同的时间/预约/取消数据，输入生成规则、验证器在开发前落盘并留哈希。领域 verifier 不向模型注册任意执行工具；控制器管理它，模型只获得结构化结果摘要。

真实调用使用持久化 ledger，总256，probe最多4、dev最多124且最多两个场景、final预留128。每次启动先预留该次最大逻辑调用，完成后按实际用量结算；进程丢失未结算的预留不得自动释放。单场景最多64。不得通过重启 CLI/新任务ID清空账本；真实请求须显式 live，默认 demo 和 tests 继续离线。

最终两次在干净候选 commit、新工作区、新 adapter、同一配置执行，分别使用 final-a/final-b，四角色两阶段均完整交付且独立验收全通过。冻结运行代码、配置、提示词、题目与验证器哈希；只追加结果文档时可发布新 commit，但上述文件哈希必须保持一致。全部失败保留。未触发的改图/自动求援等行为只报告为未观察到，不宣称收益。
