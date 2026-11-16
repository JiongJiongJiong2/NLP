# 第二版真实 DeepSeek 验证记录（2026-11-16）

本轮已经使用本地 `.env` 的真实密钥，经固定版本 Pi 调用 DeepSeek。连接和工具兼容性通过；三次受控软件场景尝试都没有完成交付流程。不能将本轮写成第二版端到端通过，也不能据此宣称三项架构机制提高了完成率。密钥、原始对话和运行目录没有进入提交。

## 固定范围与复现材料

这是探索性开发检查。保留老师软件场景的 lead、dev、qa、release 四个原始角色提示和两个顺序阶段，将任务简化为预约引擎与使用统计函数。阶段一生成 `booking-v1.mjs` 与 Markdown 用法，阶段二增加 `usage-v2.mjs` 并要求保留前一模块；没有测试完整网页、交互图表、部署或老师其他两个场景，不能计为原版 Mid_Test 通过。

模型配置为 `deepseek-flash`，接口为 `https://api.deepseek.com`，不可变服务端模型快照版本 unavailable。Node 为 v24.15.0，Windows，本地工作目录 `E:\github\NLP`；依赖锁 SHA-256 为 `5a077516053c38ec1166246dfa14d51b77283d04e17d46709c174fc964d97052`。三个尝试分别从干净源代码提交开始，使用新 adapter、新工作区和相同输入，不读取其他尝试的答案或经验。

每次场景上限为 40 次角色执行、64 次逻辑模型调用，每次执行最多 6 次模型调用；单次执行超时 90 秒，场景另设 8 分钟上限。三个架构开关与本人经验注入均开启。每种配置只运行一次，没有择优报告；这三次包含源代码、输出上限和接口参数调整，不是同条件重复，更不能作为速度或成功率对照。

原始场景来源为 `benchmarks/mid-test/pack.json`，本地派生场景名为 `software-core-v2-dev`。固定需求、逐次 manifest、SHA-256、运行脚本、结果索引及独立检查保存在被忽略的 `.planning/2026-11-16-jionglehe-v2-live/`。输入 brief 的 SHA-256 为 `e4b90b41f332e986569ee757ffb2d060440b9a13df690a2d005876b9362c7980`；完整派生提示与实际配置在各次 manifest 中。真人接口使用固定 brief 回放，协议标为 `controlled`，不是实际用户回答。这些本地材料尚未打包成公共评分器，仓库新克隆不含原始运行证据。

## 实际调用与失败

两次小探针各完成一次真实工具调用与最终回复，共 4 次逻辑模型调用。后一次显式关闭 thinking，捕获到的 thinking 消息数为 0。

| 场景尝试 | 本地源代码提交 | 输出上限 / thinking | 耗时 | 逻辑调用 / 工具调用 | Pi 累计 token | 结果 |
| --- | --- | --- | --- | --- | --- | --- |
| initial | `e24f92d` | 2048 / 服务默认 | 68.28 秒 | 11 / 13 | 52,648 | 两阶段均失败，规划未覆盖全部角色，修复及后续回复触及输出上限 |
| repaired | `4d092ba` | 4096 / 服务默认 | 136.56 秒 | 23 / 27 | 150,158 | 两阶段均失败；QA 输出长度及开发调用上限中断，生成了两份模块 |
| nonthinking | `9a25a29` | 4096 / 显式 disabled | 117.56 秒 | 46 / 54 | 215,698 | 两阶段均失败；复核反复读取/统计文字，耗尽单次执行的 6 轮上限 |

连同两个探针，本轮合计 84 次逻辑模型调用、96 次工具调用，Pi 报告的累计 token 为 420,445。此数来自共享 SDK 的 usage 汇总，不是独立对账的计费 token 或费用；逻辑调用也不等于包含 SDK 重试的物理 HTTP 请求数。

逐次目录均在本地 `runs/`，对应 runId 为：

```text
session-JiongleHe-v2-live-initial-software-core-v2-dev-86302974-f2fb-43ec-80ac-35bbef3955e1
session-JiongleHe-v2-live-repaired-software-core-v2-dev-7c799afe-5368-4f4a-a089-a45a3d1e61fc
session-JiongleHe-v2-live-nonthinking-software-core-v2-dev-63bd3bab-f932-492e-8733-4be145b314ea
```

各目录保留 `session-report.json`、`events.jsonl`、阶段快照、看板和输入 manifest。独立检查输出仅在 repaired、nonthinking 目录中；initial 没有模块可供验收。原执行报告的质量字段保持 `pending`，没有登记人工通过评审。

## 产物独立验收

验收脚本在生成产物之外编写，模型不可见；固定 17 项检查的 SHA-256 为 `ac69bb1d3a2fa4f55c0c9f1bc22e72283d4bf242af3448aa04e6fd6f632b7850`。检查同房间冲突、相邻边界、跨房间、取消释放与保留记录、返回对象副本、非法输入、时段截断、取消率及输入不可变性。先静态检查生成代码，再用清理过凭据环境的子进程执行，只授予 Node 文件读取白名单并设置 15 秒上限。没有执行模型自行声称通过的测试。

repaired 与 nonthinking 的两组模块均通过同一套 17 项检查，但补充的缺陷复现仍失败，因此固定案例通过不能代表完整需求正确。这些补充检查在看过代码后编写，明确作为诊断，不冒充预先冻结的测试分数：repaired 的两个模块拒绝合法 `.000Z` 时间；nonthinking 接受该格式，但暴露可直接修改的 `store.records`，且接受 `2026-02-30` 被 Date.parse 自动归一化。nonthinking 阶段一未交付预约模块，阶段二重新构建它，因此跨阶段保留条件也未满足。所有生成文件保持原样，没有人工修好后再计入模型成绩。

本地复查命令如下；它们是此次开发检查脚本，不是公共平台已集成的领域评分入口：

```sh
node .planning/2026-11-16-jionglehe-v2-live/verify-artifacts.cjs repaired
node .planning/2026-11-16-jionglehe-v2-live/verify-artifacts.cjs nonthinking
```

## 已修复与仍未解决

真实运行促成两项实现修复：规划提示明确只做当前阶段且每个原角色均须有工单；一次格式修复现在携带有界原回复和具体校验原因。另增加可选 `runtime.thinkingMode: "disabled"`，通过 Pi 请求钩子实际发往接口。DeepSeek 在两项参数均省略时默认开启 thinking，内部 `thinkingLevel: off` 并不足以关闭服务端模式；repaired 的 24 条 assistant 消息中有 20 条含 thinking，而显式关闭后为 0。[DeepSeek 官方文档](https://api-docs.deepseek.com/api/create-chat-completion/)

默认离线行为、通用 UST/HKGAI 配置和事件 v1 外层保持兼容。新增 DeepSeek 专用预设可通过 `--config configs/jionglehe/deepseek.example.json` 选择。改动后 `npm run check` 的 112 项测试、类型检查与构建通过，`npm run demo` 与第二版离线演示通过。

当前主要问题仍是每次执行缺少有效的工具预算引导和失败恢复：角色能反复复核文字，整个工单却因 6 轮耗尽终止；静态同伴复核也会接受不满足原需求的实现。上下文选择视图在三次真实运行的 19 次角色执行中均被使用，但没有触发自动改图、资料查询动作或自动求援路由，不能称这三类适应行为已完成真实效果验证。下一步个人实现应先解决有界执行与可执行验收反馈，再测更大场景；本轮不继续扩大付费尝试。
