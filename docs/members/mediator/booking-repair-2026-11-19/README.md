# 会议室预约修复对照

在 `liyuanjian` 分支的 `0fd9828` 版本上进行了一次配对试验。题目限定为修复原预约页的冲突检测、取消权限、历史保留和重新预订。两组使用同一份原网页、同一段 QA 反馈、相同软件角色定义和同一模型。编辑文件的角色均为 dev，最多使用 4 次模型调用。委员会组先运行原三轮 Mediator 讨论，以纯文字纪要向开发提供建议。两组均受 19 次总调用上限约束，单人组只启动一次开发角色。顺序为开发单独修、委员会协助后修。每组一次。

| 版本 | 浏览器验收 | 模型调用 | 场景执行耗时 |
| --- | ---: | ---: | ---: |
| [原页](../mid-test-2026-11-19/software/task-1/meeting_room_booking_system.html) | 1/7 | — | — |
| [开发单独修](direct/meeting_room_booking_system.html) | 6/7 | 2 | 16.4 秒 |
| [委员会协助后修](committee/meeting_room_booking_system.html) | 6/7 | 14 | 50.6 秒 |
| [实验结束后另行修复](repaired/meeting_room_booking_system.html) | 7/7 | — | — |

七项检查覆盖完全相同、完全包含和部分重叠的区间，相邻时段与不同房间，其他用户尝试取消，取消后重新预订并刷新，以及旧格式预约记录。每项使用独立浏览器环境。对复合检查，只有所有操作符合预期才算通过。

两组都能阻止重复预约和代他人取消，都保留了取消记录，却继续把已取消的时段算成占用。两次调解发言均要求澄清如何在表格中显示取消状态，未提出正式候选，最终未达成正式共识。这个案例没有观察到额外验收收益。比较包含三个角色的讨论、调解和纪要，无法单独估计调解者发言的净效应。单次试验也不足以估计平均效果。

另行修复的页面让查询与预约共用同一项占用判断，只统计有效记录。取消时仅匹配当前姓名和时段的有效预约，旧记录仍可读取。7/7 仅覆盖本次修复用例，教师整题的质量评审仍为 pending。

[浏览器逐项结果](browser-results.jsonl) · [开发组运行报告](direct/session-report.json) · [委员会组运行报告](committee/session-report.json) · [调解者发言与投票结果](committee/observations.json)

从仓库根目录用 `node --import tsx examples/mediator-booking-check.ts <HTML文件路径>` 可离线复验。配置好原模型环境后，`node --import tsx examples/mediator-booking-repair.ts` 会重新发起两组真实模型调用，并将新会话保存在 `runs/booking-repair-pair/`。
