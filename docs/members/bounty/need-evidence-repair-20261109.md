# Need Evidence：STOP_D 后离线修复记录

2026-11-09，Asia/Hong_Kong。原实验 commit `4bb0f5d9d4bc8ee0dc2341cbd236863b1cc5e83d`、最终报告 commit `203353e7d68270bcf379f209a4d77f42da82443b` 和 **STOP_D** 原样保留；没有重跑旧D/E、修改其判分或重签旧封存。本轮是独立工程修复，真实提供方调用为0，不构成协作收益、模型部署可用或性能改善证据。

## 修复与兼容边界

`src/trace.ts` 原先在任意字符串匹配 `Bearer <词>`，误将公开标题“RFC 6750: OAuth 2.0 Bearer Token Usage”变成 Bearer [REDACTED] Usage。现在保留公开裸文；已配置secret依旧在任意位置替换，结构化敏感键整项替换，未知bearer值仅在明确Authorization/Proxy-Authorization头语境中替换。没有把已知凭据保护关掉，也不允许审计钩子接收请求认证头。无法凭裸文识别任意未知secret，这是明确的识别边界。

`src/runtime/wire-stream.ts` 新增明确部署错误分类与 `pi.deployment_error` 事件，识别非2xx JSON/文本错误及200 SSE error帧；事件只含status、请求模型和固定reason，不回显服务错误体。`evaluation/need-evidence-run.ts` 在收到事件时立即取消整根并设置batchStopReason，现有batch入口据此停止后续题，首次明确部署错误不再等连续3失败单元。普通路由404仍不当作模型错误。公共事件外层版本仍1，不更换Pi、不增加HTTP重试；其它策略的调度政策没有自动改成此成员的全批熔断。

完整兼容说明见 `docs/development-contract.md` 的2026-11-09离线修复增量。原STOP_D服务端错误中的另一模型名仍只是服务端错误证据，不能追认本轮修复已证明真实服务部署。

## 本地SSE复现与修复证据

全部HTTP只发往127.0.0.1，使用合成API key；进程带 `evaluation/analysis/offline-network-guard.mjs`，禁止其它地址。传输使用共享Pi和真实工具循环，不用mock调用代替本地HTTP。

| 回归场景 | 修复前实际观察 | 修复后断言与结果 |
|---|---|---|
| 公开Bearer标题进入检索结果、helper交付和后续phase/wire | phase与wire投影哈希失败 | 本地server收到的每个原始body逐字等于保留projection；SHA256全部相等，原标题仍在，签名/引用链及phase检查通过 |
| 先成功一次工具SSE，再HTTP404明确model不存在（错误模型名可不同于请求模型） | 总4请求，预期只2请求 | 恰好2请求：1成功+首个404；仅1工作单元，无后续helper/owner/final请求或逻辑预留 |
| 首个HTTP200 SSE error帧明确model不存在 | 总3请求，预期只1请求 | 恰好1请求、1逻辑预留、1部署错误事件；无后续工作单元/请求 |
| 合成凭据保护 | 原配置secret替换能力保留为约束 | server在Authorization头收到合成key；错误故意回显key，全部落盘attempt文件不含该key；header不进body/projection |
| 分类边界 | 普通404并非明确部署证据 | 明确model/deployment错误为true，普通Not Found和无模型证据的404为false；缺usage仍记未知，未改成免费 |

另有 `tests/need-evidence-smoke.test.ts` 用公开RFC单目标完成真实本地SSE的搜索→读取→校验→根输出，恰好4调用、1根、0派单，并逐请求比对server收到的body；这只是离线接线证明。日志 `single-smoke-local-sse.log`。

新增/扩充测试：`tests/need-evidence-deployment.test.ts`、`tests/need-evidence-wire.test.ts`、`tests/config-trace.test.ts`。初次修复前3个SSE回归全部按上述缺陷失败，日志 `runs/need-evidence-repair-20261109/before-fix-sse.log`；修复后定向8项通过，日志 `after-fix-sse.log`。临时SSE服务与合成attempt由测试正常清理，复核者可按源码重新生成，不把这些合成内容写入旧封存。

复现命令（Node24.22.1，仓库根）：

```sh
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx --test tests/need-evidence-wire.test.ts tests/need-evidence-deployment.test.ts tests/config-trace.test.ts
NODE_OPTIONS='--import=./evaluation/analysis/offline-network-guard.mjs' npm run check
NODE_OPTIONS='--import=./evaluation/analysis/offline-network-guard.mjs' npm run demo
```

最终全仓 `npm run check` 通过：typecheck、evaluation typecheck、170/170测试、build；默认demo通过（2/2 mock任务、4逻辑调用、3工具调用，非在线成绩）。完整日志为 `release-full-check.log`、`default-demo.log`。先前全仓检查日志也保留，不覆盖。

修复前对旧runs、原R1及原导出包建立3439文件SHA256清单，修复后逐文件核对changedOrMissing为空，原decision仍STOP_D。证据 `preexisting-manifest.json` 与 `preservation-proof.json` 位于独立repair runs目录。此核对不尝试将旧受损wire投影判为有效。

## 独立冒烟计划

新入口 `evaluation/need-evidence-smoke.ts` 只为单题工程校准，不继续D/E。plan/dry-run不加载.env；run须有新的显式用户授权文件与精确plan哈希，且凭据读取和execution-started均在授权检查之后。调用和HTTP各4硬限、单根120秒、每响应2048 token、单actor S、无helper/记忆/重试/恢复。固定已知RFC6750公开单题，不择题求成功。

验收、出域和停止条件见 `need-evidence-single-smoke-plan-20261109.md`。可审核的plan.json在修复源码clean commit后生成，source字段绑定确切commit/tree/Node/lock及文件哈希。只做离线dry-run和未授权拒绝探针；本轮不创建授权记录、不加载真实凭据、不执行在线冒烟。后续即使获准也至多一根，任何失败封存停止，不挪用旧R1或D/E余额。
