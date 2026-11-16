# 课程工具及交互入口

2026-11-11。均通过同一个pipeline/PiRuntime工具工厂接线；性能实验默认network/git关闭，保持冻结语料与各方法工具一致。功能演示与性能评估分开，不能把人工/脚本解答算成模型能力。

Conversation支持本地人→指定角色私聊、角色/人群聊、角色inbox及公开工作单元状态，身份由角色闭包绑定。日志文件权限0600，可重新加载和按human受众查询；不把角色间私聊公开给其他角色。chat CLI可在终止后的日志中继续发消息/查询，不能通过修改日志重放已花费的模型调用。

ask_human有明确host回调时，在当前Pi工具调用内等待真实回答，然后以工具结果进入同一个Agent上下文继续，根ID不变，原预算和600秒截止不延长。humanWaitMs另报且包含在端到端耗时。没有回调或EOF则保留pending并阻断后续模型请求/副作用；取消时晚到回答不应用。持久化的是会话/状态，不是Pi进程快照，**不支持崩溃后偷偷恢复或重跑已启动根**。脚本demo的人类回答明确标作scripted，不代表实际用户批准。

```sh
npm run demo:performance-chat -- demo
npm run demo:performance-chat -- demo --interactive
npm run demo:performance-chat -- send --file runs/performance-pipeline-20261111/my-conversation.json --to researcher --text '核对版本适用范围'
npm run demo:performance-chat -- send --file runs/performance-pipeline-20261111/my-conversation.json --group --text '公开任务说明'
npm run demo:performance-chat -- history --file runs/performance-pipeline-20261111/my-conversation.json
```

RfcNetwork检索真实[RFC Editor公开目录](https://www.rfc-editor.org/rfc-index.txt)，并获取官方/rfc/rfcN.txt。范围限定在协议文本研究，不是通用互联网搜索引擎。无任意URL、重定向、认证或重试；设置取消/15秒超时、目录4MiB/正文2MiB上限，每次正文最多6000 UTF-16单位。验证文档编号，记录URL、获取时间、源原始字节SHA256及切片哈希。来源权限按actor/unit记录，只有实际读取或显式发布包导入可引用；不能把搜索摘要当全文。在线来源不混入冻结主评估。networkHttpAttempts与模型httpAttempts分栏。

RoleGit只访问角色隔离仓库，commit只从该角色MD/TXT私有工作区复制指定文件，防路径/符号链接，使用显式Course Agent身份且禁用hooks/signing/宿主Git环境重定向。临时本地bare仓库通过host显式授权后可真实push。GitHub/外部URL push始终不可用；课程要求真实GitHub上传仍属于外部授权边界，**本地push不等于已上传GitHub**。这些Agent提交不算学生贡献，不用于编造协作历史。

```sh
npm run demo:performance-tools
npm run demo:performance-tools -- --network
```

第一条保持离线，验证三角色独立本地commit+push。第二条额外最多两个RFC官方公开GET，不发模型请求；记录实际网络次数、失败和来源。首次真实网络功能证据为tools-demo/demo-bnrthq：搜索与正文均完成，三次本地push，0学校调用/0外部Git推送。后续新目录不覆盖该证据。CI只使用合成网络响应，不联网。实际Pi循环的网络读取权限、Git提交/本地推送及同根终稿另有脚本集成回归，不代表自主模型效果。
