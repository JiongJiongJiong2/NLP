# 独立课程入口 v2：自然语言需求到文本产物

本文记录早期v2开发状态。最新真实验收、V7委派交付及当前范围见[2026-11-16交付](evidence-debate-20261116/README.md)；下文历史待授权／未运行状态不代表当前进度。

这一版本在原性能实验因计量边界停止后新增，不混入原D/C/M，不改冻结pipeline/session/scheduler或评分器。原始实验源码保存在批准计划快照；新增成员模块和package命令有独立指纹。

## 输入与执行

用户提供自然语言需求、约束和可用Markdown/TXT路径。输入不含targetIds、requiredFields、任务图或答案。Owner先返回自己的问题清单、范围说明和产物文件名，再由既有E3-DAG组织两worker工作并最终交付。生成的问题清单是待核对的工作范围，不是事实或隐藏验收真值。

复用PiRuntime、相同三角色、ResourceLedger、来源服务、角色文件与过程规则、聊天/HITL、WorkUnitAuthority和QuickJS；没有第二模型SDK。初始需求派生也在同一根24逻辑/24HTTP、120工具、12派发、600秒预算中，保留最后6次调用给根。来源从用户文件形成不可变快照；example.invalid只是本地来源的惰性标签，未联网抓取。

Owner通过private_write真实写入文件，宿主仅原样导出并计算哈希，不替模型补答案。结构/来源/文件校验不等于语义质量通过。未获新范围批准时live在加载学校密钥前拒绝；原1812格式的批准文件不能用于新课程样例。每个scopeHash的请求账本是全局固定位置，不以换out目录获得新额度。

代码：`src/strategies/bounty/course-natural/entry.ts`；成员CLI：`examples/course-natural.ts`；脚本客户端：`src/strategies/bounty/course-natural/fixture.ts`。这是独立课程适配器，不是第三种性能候选。

## 已运行的两个离线案例

| 案例 | 原始输入 | 实际产物与验收 | 边界 |
| --- | --- | --- | --- |
| 多维护说明决策 | 三份完整虚构维护说明；14天离线、可人工处理冲突的自然语言需求 | comparison.md、decision.txt；两worker packet和文件；条件化推荐与保修例外一致 | 12次synthetic Pi调用，0学校请求；不能称为HKGAI自主推理成绩 |
| 规则与代码 | 一份公开验证规则、两个公开样例；要求写检查器与说明 | check-report.md、validator.txt；Researcher实际调用QuickJS；另7个未传给角色的输入验收通过；process访问被拒绝 | 同为12次synthetic调用；独立验收测试与角色自测分开，不是学习新技能 |

数据：`examples/course-natural/{maintenance,code}.json`及sources目录。原输入只描述需求，没有预分配的字段或图。Mock客户端的计划、回答与代码是显式脚本，因此只证明接口/权限/落盘/预算/验收可连通，不证明模型能自主得到这些内容。

产物：`runs/course-natural-v2/maintenance-final-v2/run/`、`code-final-v2/run/`；验收记录：`runs/course-natural-v2/course-e2e-acceptance-v1.json`。每份plan旁保存source-snapshot及manifest，可在后续开发变化后查看当时源码；禁止把源版本变化后的重跑冒充原案例。

## 已验证命令

从NLP目录使用Node22.23.4与锁定依赖；每次创建新计划目录，不重放已开始scope。

```sh
export PATH="/private/tmp/nlp-bounty-toolchain/node_modules/.bin:$PATH"
COURSE_RUN=$(mktemp -d "$PWD/runs/course-natural-v2/repro.XXXXXX")
npm run course:natural -- plan --mock --input examples/course-natural/maintenance.json --out "$COURSE_RUN/maintenance"
npm run course:natural -- run --plan "$COURSE_RUN/maintenance/plan.json" --out "$COURSE_RUN/maintenance/run"
npm run course:natural -- plan --mock --input examples/course-natural/code.json --out "$COURSE_RUN/code"
npm run course:natural -- run --plan "$COURSE_RUN/code/plan.json" --out "$COURSE_RUN/code/run"
```

原项目npm run check与npm run demo通过；受限沙箱若拒绝本地SSE/tsx IPC，可按已授权本地测试方式运行，不能把EPERM当成学校模型失败。

## 真实课程演示的独立待执行范围

两份具体live proposal已准备：`runs/course-natural-v2/live-proposals/maintenance-v2/plan.json`与`code-v2/plan.json`。各24逻辑/24HTTP/600秒，合计最多48次、20分钟，单输出4096。模型请求仍是原合法HKGAI入口；实际返回标签/思考行为和价格未知，已知4096上限可能截断reasoning，不能承诺通过。

这两份proposal不是批准文件，不能消费原性能计划的1748未用预留。只有收到针对新scopeHash的明确授权，才保存独立`course-natural-authorization-v2`记录（decision、scopeHash、24/24/600000、model/baseUrl和实际用户原文），再使用run的--authorization。这些新范围尚未授权，因此只交付具体计划与未运行说明。

私聊/群聊、相互委派、HITL、角色CRUD和本地Git使用既有独立功能证据，不强迫每例调用全部工具。真实GitHub写入仍未授权；组员身份、贡献、截图及正式闭集不伪造。
