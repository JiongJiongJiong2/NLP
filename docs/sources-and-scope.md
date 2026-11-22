# 依据、假设与本次范围

本次以用户明确要求为边界：在本地搭建基于 Pi Agent 的公共平台，预留学校 UST LLM API。会议讨论的是各成员自己的想法，不是平台需要实现的内容。平台仅提供共用基础设施，具体项目由成员独立决定与开发；不从会议纪要或分享讨论推导平台需求、待办或路线图。

## 项目材料

用户补充的老师项目要求原文见 [课程项目要求](teacher-project-requirements.md)。它是课程要求的参考资料，不代表仓库已经实现或验证其中的所有能力。原文对测试集发布时间同时提到最终提交前 3 周，以及 mid/final 测试集在最后 3/1 周发布；具体对应关系和日期待向老师确认。

已读取用户提供的 `nlp-project会议概览.txt`，并参考同目录的 `nlp小讨论.txt`。纪要标注由 AI 生成，因此其中的名称和措辞需要结合上下文理解。例如纪要中的 “Pipe Agent” 按用户本次明确指定的 “pi agent” 处理；不据此引入另一个框架。仓库不复制完整私人会议文本，只保留与架构有关的概括。

[分享讨论：NLP 项目方向比较](https://chatgpt.com/share/6ae8529f-5750-83e8-8e86-aafbb05736de) 的可见内容涉及个人研究方向的比较，以及任务、预算和耗时等实验考量。这些内容只作为背景材料；公共平台通过通用接口支持成员开发，不把讨论中的方向列为待接入功能。分享页可见内容不等于完整课程要求或全部历史对话。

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

平台范围包括统一接口、Pi 执行层、离线流程、参考基线、预算、结果与日志，以及通用扩展入口。成员的具体研究方向与功能实现由各自决定。

UST 的实际协议、base URL、认证方式、模型 ID、上下文大小和工具调用能力尚未提供。本版本按 OpenAI Chat Completions 兼容网关预留配置；如果学校协议不同，需要替换运行层适配，不能仅通过填入地址保证兼容。当前验证不消耗真实 API，也不宣称真实模型效果。

用户随后授权推送 GitHub，私有远端已建立为 [JiongJiongJiong2/NLP](https://github.com/JiongJiongJiong2/NLP)。成员权限、最终评测数据集及课程评分细则的更多细节仍待确定。AgentBoard 调研和快速评分的建议见 [公共评测设计](evaluation-design.md)，外部评测工具尚未接入。
