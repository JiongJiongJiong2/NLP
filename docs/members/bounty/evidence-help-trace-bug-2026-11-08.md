# 离线轨迹：同伴反例促成局部修复

运行 `evidence-ehelp-copy-01-a476b3bc-b5f5-472b-8fd1-2c7b49bdfbfd`。正常成员策略入口、指定 B 仅用于工程夹具；动作是脚本化的，执行和检查真实经过 Pi/QuickJS，不是模型能力成绩。源码 `189c7a0d6ce9c153ac1a4dfa2fb199c137bf4335`，当时工作区 clean。

[原始事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-bug-v1/evidence-ehelp-copy-01-a476b3bc-b5f5-472b-8fd1-2c7b49bdfbfd/events.jsonl>) · [封存输出](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-bug-v1/evidence-ehelp-copy-01-a476b3bc-b5f5-472b-8fd1-2c7b49bdfbfd/output.json>) · [独立评分](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-bug-v1/grading.json>)

初始部分草稿：`183d7c5c48a371d17f9f8e31ddac14494da8949a16b59abd2cd7e4fbd70582bd`。Owner A 先实现 guard，检查正值复制与缺字段样例，然后在实际工作轮调用 yield_work，询问 R-null。

请求/认领/执行同一版本：`bd02956c21f1c7fcf6eaf7e74003e8bae27cb7fda59f672d964389da174f3e87`。合同 `verify-342a3a41-e3ea-4dbe-aebf-f0ecf809e175`，核验单元 `inspect-011441cb-7f36-43f2-aa9b-bb69fb310191`。

公开规格 R-null：已有自有键的值为 null 时仍应成功复制。Helper 使用检查 `9281e049-b4af-4a1c-bb5a-42947c02df54`，shareEvidence=true，实际输出由服务取回；其预期起初只是 agent 假设。

```json
{
  "input": {
    "document": {
      "a": null
    },
    "from": "a",
    "to": "b"
  },
  "actualProgramOutput": {
    "ok": false
  },
  "executionSucceeded": true,
  "agentExpected": {
    "ok": true,
    "document": {
      "a": null,
      "b": null
    }
  }
}
```

交付状态 `suspected_counterexample`；报告 `987849e4-3beb-4dd4-8282-2bee6759ffd3`。该时点 ownerHash 等于目标哈希，ownerChanged=false，rootCompleted=false。观察交付不修改 owner，不交回完整替代程序，不调用 integrate。

| 事件序号 | 实际动作 |
| --- | --- |
| 16 | A 编辑自己的草稿 → `bd02956c21f1c7fcf6eaf7e74003e8bae27cb7fda59f672d964389da174f3e87` |
| 31 | A public 检查 `7393cc6b-7ebc-4a13-81b4-8d0cd4fb8e6a`，passed=true，版本 `bd02956c21f1c7fcf6eaf7e74003e8bae27cb7fda59f672d964389da174f3e87` |
| 43 | A 从当前工作轮请求核验；根仍未完成 |
| 54 | B 导入指定版本 → `bd02956c21f1c7fcf6eaf7e74003e8bae27cb7fda59f672d964389da174f3e87` |
| 56 | B 在指定版本认领单规则核验 |
| 71 | B custom 检查 `9281e049-b4af-4a1c-bb5a-42947c02df54`，passed=false，版本 `bd02956c21f1c7fcf6eaf7e74003e8bae27cb7fda59f672d964389da174f3e87` |
| 83 | B 完成观察工作单元；owner 草稿未变，根仍未完成 |
| 103 | A 显式决定 `adopt`，current=true |
| 121 | A 编辑自己的草稿 → `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 136 | A custom 检查 `3ec0f2d9-a57d-4f77-ad34-5adfda63f22d`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 151 | A public 检查 `2fd9061e-e91a-4990-bfb8-eb14f8505381`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 167 | A 独立获得 scope=root 凭据 `1958f049-8db4-4789-88e6-873981c1d371` |

Owner adopt 后只删除将 null 当作缺失的条件，再用原输入及公开样例复测：

```diff
- if (value === null || !Object.prototype.hasOwnProperty.call(d, x.from)) return {ok: false};
+ if (!Object.prototype.hasOwnProperty.call(d, x.from)) return {ok: false};
```

最终哈希 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25`。独立评分：签名根提交有效=True，最终程序留出测试通过=True，有效反例=True，未复现有独立支持=False。
本次 10 次合成逻辑调用、12 工具请求单位，端到端 562.8 ms；真实 HTTP=0，真实模型 token 不适用。

只读重放：

```sh
node --import tsx evaluation/evidence-help.ts --action replay --directory "/Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-bug-v1/evidence-ehelp-copy-01-a476b3bc-b5f5-472b-8fd1-2c7b49bdfbfd"
```
