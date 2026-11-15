# 加入开发

本仓库维护课程项目的公共平台，各成员在此基础上独立选择和实现自己的项目。会议中的想法是背景材料，不是公共平台的功能清单。公共接口与协作约定见 [开发契约](docs/development-contract.md)，实验要求见 [研究契约](docs/research-contract.md)。

## 第一次运行

接受私有仓库邀请后，使用你自己的 GitHub 登录克隆仓库。需要 Node.js 22 或 24 和 npm。

```sh
git clone https://github.com/JiongJiongJiong2/NLP.git
cd NLP
git switch develop
npm ci --ignore-scripts
npm run check
npm run demo
npm run example:member
npm run scenario:demo
```

这些命令使用离线 mock，不需要学校密钥。`check` 检查类型、测试与构建；`demo` 验证公共运行流程；`example:member` 演示通过公共接口接入成员策略；`scenario:demo` 验证老师三场景的两阶段运行链路。它们通过只代表接入和工程行为正常，不代表真实任务的正确率。

需要真实模型时，将 `.env.example` 复制为本地 `.env`，填写学校提供的配置，再按 [README](README.md) 运行 UST 冒烟测试。PowerShell 可执行 `Copy-Item .env.example .env`。`.env`、`runs/`、依赖和构建产物均被忽略，提交前仍应检查自己新增的文件。

## 开始自己的工作

`main` 保存稳定版本，`develop` 集成公共平台改动。成员从最新 `develop` 创建功能分支，主题自行决定：

```sh
git switch develop
git pull --ff-only
git switch -c feature/your-name/your-topic
```

将 `your-name` 和 `your-topic` 换成自己的名称与主题。先参考 [成员接入示例](examples/member-strategy.ts)，通过 `src/index.ts` 导出的入口使用运行器、模型和日志。自己的策略、工具、配置及测试可以在功能分支中开发；目录组织见开发契约。

参加老师题包的共同测试时，阅读 [场景平台说明](docs/scenario-platform.md) 和 [成员场景示例](examples/scenario-member.ts)，导出 `createAdapter(): ScenarioAdapter`，通过 `npm run scenario -- run ... --adapter YOUR_FILE` 接入。四位成员各提交完整系统，分别运行同一场景的四角色；公共层保留任务与角色原文，不合并各人的算法。每个场景创建新 adapter 实例，场景内两阶段保留成员状态、可见对话和文件。

修改通用接口前，在 issue 或 PR 中说明具体调用场景和受影响的使用方。优先保持已有调用兼容，不为尚未发生的个人需求预先规定整个平台结构。Pi 版本和依赖锁文件由公共平台统一维护。

## 提交和合并

提交前查看 `git diff` 和 `git status`。运行 `npm run check`、`npm run demo`；场景接口或 adapter 改动还运行 `npm run scenario:demo`，若修改了旧成员示例，也运行 `npm run example:member`。新增行为应有能说明真实问题的验证，纯文档修改检查命令、链接和事实即可，不必添加重复测试。

推送自己的分支，并向 `develop` 发 PR：

```sh
git push -u origin feature/your-name/your-topic
```

PR 描述具体问题、修改后的行为、检查结果，以及公共接口是否受影响。若声称方案效果更好，附研究契约要求的实验记录；单纯接入平台不要求先证明研究收益。默认通过 PR 集成，`main` 从已验证的 `develop` 发布稳定版本。这里描述的是团队约定；GitHub 分支保护和强制审核是否启用，以仓库设置为准。

## 可复现的最小交付

每个成员首次接入应给出一个明确运行入口、一份不含密钥的配置，以及能复现的离线或小规模运行结果。说明实际使用了哪些公共接口、需要哪些额外依赖，以及仍受哪些平台限制影响。已有入口能满足需要时，直接使用它；确实需要新接口时，随 PR 给出调用示例和兼容说明。

场景实验另记录系统 commit、adapter 版本、模型、资料截止日、协议、资料快照和预算。`session-report.json` 记录执行，独立人工评审另存量表哈希和证据；mock 会话不能登记任务质量。日志、workspace、资料和评审记录都留在被忽略的 `runs/`，不要随 PR 提交私有会话或凭据。

不要把 mock 分数、没有验证器的执行成功或未运行的外部 benchmark 写成能力结论。候选工具和任务集只有在实际接入、验证后才能标为支持。
