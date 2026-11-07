# 离线轨迹：未复现时保留正确草稿

运行 `evidence-ehelp-copy-01-c66c3508-2b16-4927-a719-31699acabd57`。正常成员策略入口、指定 B 仅用于工程夹具；动作是脚本化的，执行和检查真实经过 Pi/QuickJS，不是模型能力成绩。源码 `189c7a0d6ce9c153ac1a4dfa2fb199c137bf4335`，当时工作区 clean。

[原始事件](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-clean-v1/evidence-ehelp-copy-01-c66c3508-2b16-4927-a719-31699acabd57/events.jsonl>) · [封存输出](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-clean-v1/evidence-ehelp-copy-01-c66c3508-2b16-4927-a719-31699acabd57/output.json>) · [独立评分](</Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-clean-v1/grading.json>)

初始部分草稿：`183d7c5c48a371d17f9f8e31ddac14494da8949a16b59abd2cd7e4fbd70582bd`。Owner A 先实现 guard，检查正值复制与缺字段样例，然后在实际工作轮调用 yield_work，询问 R-null。

请求/认领/执行同一版本：`7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25`。合同 `verify-8b4c9fd8-6149-4045-b466-5f80ea54b959`，核验单元 `inspect-80e99e3e-3902-4fbe-8f26-2789d7dab44d`。

公开规格 R-null：已有自有键的值为 null 时仍应成功复制。Helper 使用检查 `e2aca6b5-82c4-4d1a-af04-27db0d0d4332`，shareEvidence=true，实际输出由服务取回；其预期起初只是 agent 假设。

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
    "ok": true,
    "document": {
      "a": null,
      "b": null
    }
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

交付状态 `not_reproduced`；报告 `56317d1d-47c4-4cc9-b55f-6b68a9f86ee9`。该时点 ownerHash 等于目标哈希，ownerChanged=false，rootCompleted=false。观察交付不修改 owner，不交回完整替代程序，不调用 integrate。

| 事件序号 | 实际动作 |
| --- | --- |
| 16 | A 编辑自己的草稿 → `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 31 | A public 检查 `1f497cc7-3da5-4a66-a62e-86c50fe3e6ed`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 43 | A 从当前工作轮请求核验；根仍未完成 |
| 54 | B 导入指定版本 → `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 56 | B 在指定版本认领单规则核验 |
| 71 | B custom 检查 `e2aca6b5-82c4-4d1a-af04-27db0d0d4332`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 83 | B 完成观察工作单元；owner 草稿未变，根仍未完成 |
| 103 | A 显式决定 `retain`，current=true |
| 121 | A custom 检查 `86083fa0-5e7b-4ff5-b158-be590c4e96e7`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 136 | A public 检查 `71541dd8-7c11-4351-90e6-60b2ce80b0dc`，passed=true，版本 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25` |
| 152 | A 独立获得 scope=root 凭据 `f2a947e6-7138-4933-8f25-d6911592239b` |

Owner retain 后没有任何编辑；重新检查同一输入和公开样例，再提交同一版本。最终哈希严格等于求助时哈希。

最终哈希 `7d1dbad70790c956e9e0f12b9ffbb6e0948104dad451c6fa19b4638d47361d25`。独立评分：签名根提交有效=True，最终程序留出测试通过=True，有效反例=False，未复现有独立支持=True。
本次 9 次合成逻辑调用、11 工具请求单位，端到端 515.7 ms；真实 HTTP=0，真实模型 token 不适用。

只读重放：

```sh
node --import tsx evaluation/evidence-help.ts --action replay --directory "/Users/somers/Documents/ChatGPT/NLP-course project/NLP/runs/evidence-help-engineering-2026-11-08/normal-clean-v1/evidence-ehelp-copy-01-c66c3508-2b16-4927-a719-31699acabd57"
```
