# Soleil 架构接入公共场景平台

测试对象为 `feature/soleil/blackboard` 的共用协作引擎。公共平台来自 `origin/codex/mid-test-platform`，本轮获取时尚未合并到 `origin/main`。接入在独立工作树进行，没有向 main 合并成员架构或更改远端分支。

`evaluation/platform/adapter.ts` 通过公共 SDK 的 `runScenario`、`ScenarioAdapter` 和 `SessionOptions.runtimeFactory` 接入。成员引擎的每次实际执行经 `StageContext.execute` 发起，公共网关记录所有规划、Worker、内部检查和最终交付调用。任务 ID 有一对一别名表；成员和平台调用总数在每场景结束时核对。没有通过另一个 SDK 绕过计量。

引擎只增加可选的运行器包装接口和消息证据捕获，保留原计划/任务板、记忆、文件与恢复机制。平台目录、题包和原有测试保持来自该平台提交的原始字节；PiRuntime 的公共消息捕获/离线 stream 接口与成员已有截断、截止时间、停流恢复功能合并。

每场景保留四个原始角色、两个依次公布的原始阶段。同场景共享当前文件、可见对话和显式记忆，不提前读取下一阶段题目。第一阶段文件由公共平台独立快照，第二阶段继续使用原文件。第一阶段失败不擅自跳过第二阶段。`configs/soleil/scenario-platform.json` 继承通用默认预算：每场景 120 次模型调用、40 次执行，每次角色执行最多 30 轮/600000 ms；真实单次输出仍默认 16384 tokens 和最多两次续接。阶段预留只在本次额度内分配。历史报告中的 100 次、24 轮/180000 ms 是当时条件，保持原样，不将新旧预算实验直接混为一次运行。

成员的研究工具属于本次系统的工具条件：允许域名内 HTML/文本检索、受限文件操作、显式记忆和 HTML JavaScript 语法检查；不包含通用代码执行或浏览器验收。该试运行检验单一系统接入和交付，不作为不同系统同权限条件下的排名。

```sh
TMPDIR=/private/tmp npm run check
TMPDIR=/private/tmp npm run scenario:soleil -- --provider mock --output runs/platform-mock
TMPDIR=/private/tmp npm run scenario:soleil -- --provider ust --env-file /absolute/path/.env --cutoff 2026-11-21 --output runs/platform-live
```

macOS 的 `/var`、`/tmp` 路径经过系统符号链接，公共 workspace 安全检查会拒绝这些路径。使用真实临时目录 `/private/tmp` 可保持检查原样通过；这是测试运行环境设置，未放宽链接检查或修改模型预算。

真实问答采用 `live-human`。运行器把问题写入输出目录 `human/question-*.json` 并等待真人回复。把实际回答写入同 ID 的 `.answer.json`，内容为 `{"answer":"实际回复"}`。问题未收到真人回答时不模拟用户，执行超时后记录为 expired；后续重试必须独立留存，不覆盖原失败。

`manifest.json` 保存成员/平台/main 版本、题包和源码哈希、实际预算、信息截止日、provider/model 及自定义工具条件；`run-results.json`、平台 `summary.json/csv` 保存逐阶段结果。完整模型消息、工具输入输出、对话、成员计划/黑板、别名与各阶段文件快照可检查。全部结果位于 Git 忽略的 runs 目录，已知密钥脱敏。

平台没有教师官方自动评分器。`execution=completed` 表示提交完成，`quality=pending` 保持待独立验收。mock 仅证明工程链路，不能登记为任务质量通过。
