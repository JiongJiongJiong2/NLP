# 依据、假设与本次范围

本次以用户明确要求为边界：先在本地搭建团队共同底座，基于 Pi Agent，暂不实现个人分支，预留学校 UST LLM API。会议纪要和分享讨论用于了解项目背景，其中的建议、待办和时间安排不自动等同于本次执行授权。

## 项目材料

已读取用户提供的 `nlp-project会议概览.txt`，并参考同目录的 `nlp小讨论.txt`。纪要标注由 AI 生成，因此其中的名称和措辞需要结合上下文理解。例如纪要中的 “Pipe Agent” 按用户本次明确指定的 “pi agent” 处理；不据此引入另一个框架。仓库不复制完整私人会议文本，只保留与架构有关的概括。

[分享讨论：NLP 项目方向比较](https://chatgpt.com/share/6ae8529f-5750-83e8-8e86-aafbb05736de) 的可见内容涉及有条件的经验记忆、按需组队、独立证据与反例，也强调在共同任务和相同总预算下比较完成情况与耗时。本次只使用这些内容来确定可扩展边界，没有替用户选择其中一个个人方向，也没有据分享页中的研究引用推导已验证的实验结论。分享页可见内容不等于完整课程要求或全部历史对话。

## 上游依据

运行层使用 Pi 的旧命名空间版本 `0.57.1`，实现接口以该版本的源代码和已安装类型声明为准：

| 依据 | 用途 |
| --- | --- |
| [Pi Agent 包定义](https://github.com/badlogic/pi-mono/blob/v0.57.1/packages/agent/package.json) | 包名、依赖和运行环境 |
| [Agent 实现](https://github.com/badlogic/pi-mono/blob/v0.57.1/packages/agent/src/agent.ts) | Agent 状态、事件与自定义响应流 |
| [Agent 循环](https://github.com/badlogic/pi-mono/blob/v0.57.1/packages/agent/src/agent-loop.ts) | 工具执行、结束与错误路径 |
| [模型及消息类型](https://github.com/badlogic/pi-mono/blob/v0.57.1/packages/ai/src/types.ts) | 自定义模型和协议兼容选项 |
| [OpenAI Completions 适配](https://github.com/badlogic/pi-mono/blob/v0.57.1/packages/ai/src/providers/openai-completions.ts) | UST 兼容接口预留的实现路径 |

使用包依赖而非复制整个上游仓库，是为了让共同层保持小而清楚。锁文件固定安装结果；没有把“旧版”解释成某个未提供的私有 fork。

## 已确定与待补充

已确定的是统一接口、Pi 执行层、离线流程、基线调度、预算、结果和日志，以及团队扩展位置。课程研究方向仍由团队决定，四类讨论方案均未实现。

UST 的实际协议、base URL、认证方式、模型 ID、上下文大小和工具调用能力尚未提供。本版本按 OpenAI Chat Completions 兼容网关预留配置；如果学校协议不同，需要替换运行层适配，不能仅通过填入地址保证兼容。当前验证不消耗真实 API，也不宣称真实模型效果。

GitHub 远端、成员权限、具体评测数据集、AgentBench/AgentBoard/harness 的版本与格式，以及原始课程评分细则也尚未确定。它们不阻碍离线底座运行，但在正式实验和展示前需要补齐。
