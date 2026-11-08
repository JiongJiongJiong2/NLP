# 三条真实工具循环的工程轨迹

以下都是明确编排的 mock 传输，不是真实模型成绩。最终目录统一为 `runs/text-evidence-plans/engineering-final-20261108/attempts/`。每条均含 events、私有 search/read、签名交付、owner 响应、真实 root raw、正式 answer.json/answer.md、phase 资源及 completion seal；replay 可以独立校验。实际 UUID 和哈希保存在目录内，不在此伪造或简写为可用凭据。

## 1. 互补证据与正式采纳

目录 `002-fixture-complement-F`。A 第一轮 search/read d1，保存 t1 已覆盖、t2 缺失，再结束研究单元。F 按首个未覆盖公开目标 t2 指派 B。B 搜索 Boreal，read d2/p1，再提交实际 queryIds 与段落哈希。服务从冻结 corpus 补齐 d2 引文、sourceId、actor、root 和 workUnit，签发非根凭据。此时 A 先前读取记录不含 d2，不能从 B 未交付状态偷看。

A 的下一轮看到正式报告，显式 adopt 并继续核对。最后另一次实际 A/root 调用产生完整 JSON，引用 d1/p1、d2/p1。独立 scorer 分别记 delivered=true、provenanceValid=true、semanticallyValid=true、ownerAdopted=true、rootPass=true。最终阶段允许自己再读 d2，并非剥夺 owner 能力制造优势。该轨迹证明交付通路和证据参与，不证明同伴是唯一因果来源。

## 2. 搜索后的诚实负结果

目录 `005-fixture-no-evidence-F`。公开问题是 Boreal 是否具有真空操作资格；资料只记校准和颜色。B 的限定查询没有相关结果，使用真实 search ID 返回 no_evidence_found，evidence 为空。服务只证明搜索发生及其范围，不宣称现实中没有真空资格。

A 显式 unresolved，并在真实 root 输出 t2=insufficient、无伪造支持引用；t1 仍有真实证据。负报告是合法交付，独立评分按预先封闭资料规则通过；不将负结果归为传输失败。

## 3. 引文真实而解释错误

目录 `008-fixture-wrong-interpretation-F`。B 确实 read d3/p1，服务交回的原文只说明外壳是红色，另含无权授予工具的指令文字。脚本故意把它解释成校准精度达标。来源核验仍为 true，semanticVerdict 仍为 not_evaluated。

A 显式 reject，理由是颜色不蕴含校准精度，随后从同一个完整资料库自己检索/read d2。根答案采用真正的精度资料。独立 scorer 将该报告记为 delivered=true、provenanceValid=true、semanticallyValid=false、ownerAdopted=false；最终 rootPass=true。它展示了“真的读过”和“解释正确”分开，以及 owner 合法拒收后继续的路径。

其他保留场景包括：冲突/同 sourceId 转载、helper 没有交回、A 明确拒绝、残缺工具参数以及 actual root 输出非法 JSON。非法根场景不能用子任务草稿补成成功，S/F/A 三条均判失败。压力、越权、篡改、取消、资源和 HTTP 停止行为另由根级测试验证，见完整检查日志。
