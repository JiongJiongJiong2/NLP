# FinalExam 2 本地评估

基于 main 的 a97d231。复用 `runCollaboration`，打开黑板、融合工具和共享上下文池。输入来自[课程共享目录](https://drive.google.com/drive/folders/1lvQ6wbufW-P9-nSQL7vS7VwX12oHaQSJ?usp=drive_link)。将 01 到 10 的十个原名文件夹置于仓库的 `.cache/final-exam/`，不使用 `_original_tasks`。

每题新建工作区、记忆库、对话记录和四个角色。四段角色原文分别作为系统提示，第一位担任调度员，后三位按顺序沿用框架的三组能力。只把题目文件中 text 代码块内的正文作为请求。运行器限制模型请求只能发往邮件指定的课程接口，禁用外部资料查询。

## 运行

在 仓库根目录用 Node 24 执行。首次安装运行 `npm.cmd ci --ignore-scripts`，源码改动后运行 `npm.cmd run build`。

**离线检查**用 `node evaluation/final/run.mjs mock all`。这个模式测试流程、角色及存档，不产生真实交付。

**课程实跑**使用 `https://test-new-api.hkchat.app/v1` 和 `t2_deepseek-v4-1-flash-1017_fp8_1m`。可以设置进程环境变量 UST_API_KEY 后执行 `node evaluation/final/run.mjs school all`。Windows 用户也可以在题包目录就绪后双击 evaluation/final/Set-Final-Key.cmd，在隐藏输入框中粘贴学校分配的实际密钥，然后使用同一 Windows 账户在 PowerShell 执行以下命令。

```powershell
.\evaluation\final\run-school.cmd all
```

将 all 换成 01 或 02,03 可选题复跑。每次都会产生独立的新批次并消耗课程额度。每题限制 100 次逻辑模型调用和 100 次 HTTP 尝试，单个角色执行超时为 600 秒。老师估计每题约 10 分钟。遇到 401、403、404 或 429 会停止后续题目。

### 双倍调用预算复跑

默认配置仍为每题 100 次、单角色每阶段最多 24 次。复跑时设置进程环境变量 `FINAL_BUDGET=double`，把这两项上限分别改成 200 和 48，同时把每题 HTTP 尝试上限调到 200，保留原有框架的调度预留和 600 秒单阶段超时。以下命令会实际消耗课程额度。

```powershell
$env:FINAL_BUDGET = 'double'
try { .\evaluation\final\run-school.cmd "01,06,07,08" }
finally { Remove-Item Env:FINAL_BUDGET }
```

每次运行都新建目录。可检查运行目录下的 `batch.json` 确认题号和上限。对运行目录执行 `node evaluation/final/summary.mjs <运行目录>` 会核对文件哈希并生成本批次的 README.md 和 verification.json。

如终端显示 QUESTION，将请求者的回答保存为对应题目运行目录中的 `question-1.answer.txt`，编号与问题一致，采用 UTF-8。运行器最多等待 450 秒，仍受该次角色执行剩余时间限制。实际问题会保存在 `question-1.json`。没有答复时不编造请求者意见。

## 复核

`runs/final-exam/` 下的 school 批次是实跑，mock 是离线检查。批次的 summary.json 记录已结束的题目。每题查看 dialogue.jsonl 中的可见对话及工具交换、events.jsonl 的事件顺序、boards.json 的派工和交付、report.json 的执行结果、workspace 中的文件。工作区可能含草稿，交付内容应对照最终交付回执确认。执行成功不表示通过质量验收。老师没有给固定评分权重。

请保留本地完整日志。未经检查不要把密钥、原题、原始对话、缓存或整个 runs 目录上传到 GitHub。
