# Raft 风格本地协作工作区

这是功能分支上的单频道 MVP，复用 PiRuntime、`runExperiment` 和 Soleil 共享任务板。启动：

```sh
npm run workspace
```

浏览器访问 `http://127.0.0.1:4317`。输入普通消息只会保存在本机；使用 `@board-dispatcher` 创建任务后，派发 Agent 会读取任务板和 A/B/C 能力，通过黑板发布目标 Worker 与派发理由。对话和任务列表都会显示派发过程。也可直接提及 `@worker-a`、`@worker-b` 或 `@worker-c`，作为人工指定；Dispatcher 仍会检查该目标是否满足任务能力要求。只有指定 Worker 会执行适配度确认并认领任务。完成后任务进入待审查；“请求审查”会让 `worker-b` 检查结果，之后由人类批准或退回，获批任务可关闭。

默认使用离线 mock，只用于验证界面和运行链路，不代表任务答案或审查质量。若已在仓库根目录 `.env` 配置 UST 的三个变量，可通过 `RAFT_WORKSPACE_PROVIDER=ust npm run workspace` 使用真实模型；该模式会产生 API 调用和费用。任务和消息保存在 Git 忽略的 `.cache/raft-workspace/state.json`，运行记录在忽略的 `runs/`。

当前范围是单进程、单频道、本机存储的演示：尚无自动任务拆解、Agent 持续后台监听、多频道/线程、独立记忆与工作目录、真正并行执行或认证。当前 Worker C 负责写作与综合，只能返回文字，运行时没有文件创建或任意代码执行工具。退回修改会标记任务并提示用户重新 @Agent 发起后续任务；不会自动重跑。仅绑定 `127.0.0.1`，不要把服务端口暴露到公网。

自动拆分、共享产物目录和受限研究工具目前通过独立的 [Mid_Test 命令](mid-test.md) 验证；网页尚未使用该计划层。测试中的成功与失败、恢复记录和交付边界见 [实际试运行报告](mid-test-report.md)。
