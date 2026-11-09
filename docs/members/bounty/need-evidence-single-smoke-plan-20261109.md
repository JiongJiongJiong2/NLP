# 独立单题在线冒烟计划（尚未授权）

2026-11-09，Asia/Hong_Kong。目的仅为检查离线修复在课程提供方上的最小接线：公开Bearer原文、来源/投影校验、凭据保护、明确模型错误停止。原STOP_D不变，不是D/E恢复，不比较机制、准确率或延迟，不声称独立helper有增益。即使冒烟成功，也不能改变旧实验完整性或STOP_D结论。

## 冻结输入与执行入口

- 仅使用公开RFC6750/p1原文及标题（来自已保存的oauth corpus）；一个已知校准问题：“是否允许在一个请求中用多种方法传递bearer token？”预期refuted，必要引用rfc6750/p1。预先公开答案用于工程验收，不能作未见题效果。
- 独立单Agent A、S路径，一次真实根，从空状态开始；无helper、无跨题记忆或缓存，无前缀回放。只有一个公开摘录，明确不依赖外部搜索/私有gold。
- 沿用共享Pi0.57.1，HKGAI `https://api1.hkgai.net/v1`，请求 `t2_hkgai-v3_fp8_1m_e7`，temperature0；revision/seed未提供，不把请求名当作服务端实际revision证明。
- 本地context预算32768，reserve1024，每响应max_tokens2048（显式发送，可因空间不足缩小），单次messages/tools输入字节估计界31743；该估计不是服务tokenizer或精确计费保证。
- 实际执行代码为 `evaluation/need-evidence-smoke.ts`，复用 `runEvidenceAttemptV2` 与公共Pi；单题task/corpus在clean修复commit后由plan生成并哈希绑定。

## 最坏资源与停止

| 项 | 硬上限 |
|---|---|
| 计划真根/尝试 | 1/1，无重跑或恢复 |
| 总逻辑模型调用 | 4 |
| 总物理HTTP尝试 | 4，每逻辑调用≤1，无重试 |
| 真根执行墙钟 | 120秒（另记录宿主预检/封存开销） |
| 每响应/累计请求输出 | 2048 / 8192 token |
| 接纳工具/派发 | ≤96 / 1；无helper |
| 旧额度转移 | 0；不使用R1或D/E任何余额 |

价格及服务端金额封顶仍未知，不提供虚构金额保证。4次是请求/HTTP可执行硬限，不是预计消耗；错误及未完成预留不退款。数据出域仅公开问题/摘录、规则及本题自身工具历史；认证只在请求头，gold/私有标注不进请求。

首次明确部署错误（含HTTP非2xx或SSE error帧）或401/403，立即停止后续请求；上限、取消、超时、身份/来源/哈希漂移、凭据泄漏/计量失守同样停止。任何请求/根失败不追加“修复后再试”，不换模型、地址或问题。一次unknown usage如实保存并使验收不通过，不用0填补；没有新的在线额度授权时连第一请求也不发。

## 必须全部满足的验收

1. 仅一次实际根返回合法结构化答案；t1为refuted，引用rfc6750/p1，解释与原文“MUST NOT use more than one method”一致。封存后另做明确记录的人工/实施者语义核对，不把validate_answer当语义判分。
2. source/task/corpus、attempt seal、phase/wire投影及引用来源链全部可复核；公开“RFC 6750: OAuth 2.0 Bearer Token Usage”在实际送模投影里保持原样。它必须来自实际工具观察/续轮，不能只在未发送的夹具里出现。
3. 已知配置key不出现在任何落盘attempt文件、报告或错误；认证头不进入body/projection；只用新授权的凭据读取路径。
4. 请求模型及参数等于冻结计划，无明确部署/认证错误，全部已发HTTP都有完整一致usage；累计实际调用/HTTP/时间不超上限。没有独立服务revision时保留未知，不宣称验证了实际底层模型。
5. 若触发首次明确部署错误，记录触发事件及截至该点的完整请求序列，之后零新请求/预留/工作单元，结果为STOP_SMOKE而不是成功；错误没出现时不能声称在线重新验证过该错误分支，本地SSE证据单列。

运行器机械检查完成仅输出AWAIT_SOURCE_SEMANTIC_REVIEW，不能自动判工程全通过；语义、公开标题原样进入实际wire及停止边界须结合封存做最终复核。任何一项失败或未知都封存STOP，不新增尝试。

## 执行顺序与授权边界

在clean修复commit生成 `runs/need-evidence-repair-20261109/smoke-bearer-20261109/plan.json` 与SHA256，离线dry-run、无授权拒绝探针通过后，提交该精确哈希供用户新授权。本次没有批准，不能用“继续”或旧D/E授权推定同意。

```sh
node --import tsx evaluation/need-evidence-smoke.ts --action plan --id smoke-bearer-20261109
node --import ./evaluation/analysis/offline-network-guard.mjs --import tsx evaluation/need-evidence-smoke.ts --action dry-run --plan runs/need-evidence-repair-20261109/smoke-bearer-20261109/plan.json
```

后续只有用户明确批准该哈希和≤4次逻辑/HTTP额度，才由执行者调用 `recordSmokeAuthorizationV2`保存原授权文字。之后 `--action run --plan PLAN --live-opt-in HASH` 只执行一次，保留started、逐请求fsync预留、原始投影、trace、sealed attempt和ended；完成后不继续其它实验。本轮只生成计划及离线证明，不执行上述run。
