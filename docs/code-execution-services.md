# 受限 JavaScript 执行与私有工作区

这是实际代码修复任务所需的通用服务扩展，不包含任何悬赏策略。`src/services/code-executor.ts` 提供 `executeCode(code, inputs, { signal, timeoutMs })`；`src/services/workspaces.ts` 提供 `WorkspaceStore` 的私有文本文件、公开检查、显式导出/导入和关闭/等待接口。现有 Task、TaskResult、runner、trace v1 与默认 demo 保持原语义。

`executeCode` 用独立 Node Worker 托管 QuickJS WebAssembly，每个输入创建新的 guest context。候选为 ES module，导出同步 `solve(input)`，输入只读，输出必须可 JSON 序列化。guest 不注册宿主函数或模块加载器；文件、网络和进程接口不提供给候选。每个 guest 限制 16 MiB、256 KiB 栈和 150ms 计算窗口；整批默认 2000ms，上层取消或超时会等待 Worker 终止后再返回。代码上限 64 KiB、输出上限 64 KiB/用例、最多 64 个用例。Worker 的 Node 堆另限 64 MiB。

QuickJS 以固定 `quickjs-emscripten@0.31.0` 添加到公共依赖，Pi 两个包保持 0.57.1。这是依赖与公共扩展改动，应独立审阅。[上游文档](https://github.com/justjake/quickjs-emscripten/tree/v0.31.0) 说明了 guest 默认没有宿主功能，以及内存与中断接口。本服务当前支持纯 JS 函数，不执行 shell、Python、Node 项目或其他 OS 任务。

文件服务给每个 Agent 建立私有目录，只允许 candidate.js、notes.md 和只读 public-cases.json。身份由调用方闭包绑定；文件名不能包含路径，符号链接和非普通文件被拒绝。执行器只接收候选源码和 JSON 输入，不获得工作区、仓库、评测端或凭据路径。只有显式 export 产生可公开导入的 SHA-256 产物，导出内容持久保存并校验哈希，后续修改不改变旧产物。候选无法自行创建宿主符号链接或文件。

调用方应通过 `consumeTool(signal)` 计入文件/协调工具预算，并用 `track()` 跟踪整个异步工具（包含事件写入）。结束时先取得最终候选，再 `await close()`；close 拒绝新写入、取消并等待运行中检查，之后才可冻结结果。默认 64 次预算只覆盖显式接入的工具；Pi 内置工具仍由 runtime 计量。公开验证的执行次数与运行时模型调用分别报告。

PiRuntime 新增可选 `createMockStream(agent, task)`，只在 provider=mock 时用于离线集成夹具；真实 UST 传输忽略该选项。它仍走相同 Pi 工具循环和调用计量。不得把脚本化夹具当作模型效果。

验证包含 guest 越权/循环/分配/输入修改、跨身份路径与符号链接、内容哈希、关闭后写入、取消等待，以及 offline transport 无法覆盖 live provider。测试保持离线。评分端不能作为 Agent 工具提供；最终验收应在输出和产物冻结后另行执行。

## 产物服务 v2

以上基础执行函数的隔离边界保留。新增 checkSyntax 使用 QuickJS compileOnly，不执行代码；WorkspaceStore.write 使用原子替换，旧 write_file 返回草稿/语法诊断。ArtifactService 增加哈希绑定的增量编辑、幂等操作、显式恢复、版本档案及检查/发布/提交凭据。新 ResourceLedger 是 artifact-v2 的权威总预算，替代 legacy 默认64次文件预算的计量职责；新 profile 的工具单位覆盖协调服务，无法与旧 Pi 工具数直接混称。

新工具、签名、确定性完成、文本兼容和评分版本详见[产物执行底座 v2](artifact-foundation-v2.md)。新原始证据另存 runs，历史成绩不以新规则重算。


## 产物修复v3的只读检查

ArtifactService.run_checks现可只读检查已绑定版本，不签发完成凭据；public使用不可变样例，custom使用Agent自己的JSON输入及可选期望。共享case预留、来源标识、版本变化/取消/超时、显式shareEvidence规则见[产物契约](artifact-foundation-v2.md)。它复用同一QuickJS Worker，不增加宿主eval、shell、网络或文件桥。expected为null与未提供不同；Agent自拟期望比较成功不等于独立正确。新case计量不改变原工具请求单位含义，语法/公开检查/提交/整合/独立评分继续分开。
