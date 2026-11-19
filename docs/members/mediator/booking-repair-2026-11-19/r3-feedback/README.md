# 同一条浏览器反馈下的一次返修

本次在 `liyuanjian` 本地工作区复用 r3 三轮委员会，检验两组都看到真实失败记录时的返修效果。共用[上一轮开发组的网页](../r3/direct/meeting_room_booking_system.html)，SHA-256 为 `d95adde8ccb8b7fab4f31e9cfb525a2d11d94cd4d86d6dcc8f0a1fe1c797335e`。选择同一份文件可排除两份旧实现之间的差异。运行记录确认，两组初始工作区都只有这一份 HTML。开跑前的归档记录和事后对起点的复测均为 6/7。

两组收到同一条反馈：Alice 取消后已显示取消记录，Bob 预订原来房间和时段时，期望出现一条有效记录，实际为零，测试尚未执行到刷新。两组都得到同一需求、原始代码和一次 dev 返修机会，开发最多调用四次。委员会组先讨论再交给同一开发角色。没有向任一组提供人工修好的页面。唯一一次配对运行按开发组、委员会组的顺序进行。

| 条件 | 独立浏览器结果 | 逻辑模型调用 | 执行耗时 | 文件核对 |
| --- | ---: | ---: | ---: | --- |
| [单开发组](direct/session-report.json) | 6/7 | 2 | 17.1 秒 | 提交文件和起点逐字节相同。取消后重新预约依旧失败。 |
| [委员会组](committee/session-report.json) | 0/7 | 14 | 54.3 秒 | 修改了 HTML，但内嵌脚本含多余的右括号，脚本编译报错 `Unexpected token ')'`。 |

两组平台执行均为 completed。七项验收口径沿用[原实验](../README.md)。委员会组各项都在建立或读取第一条预约时中断，因此七项失败可以由同一个语法错误解释。只读检查还发现查询条件会把已取消记录算作占用。原始快照未经过人工纠错。

[调解记录](committee/observations.json)显示，调解者明确指出应只把有效预约计为冲突，两次均为澄清，均未提出正式候选。三轮最终记录为未达成共识。讨论提出了正确方向，执行产物却未通过验收。单开发组声称已释放时段，实际没有文件变化。本次单题单次实验未观察到调解带来的交付收益，无法单独估计反馈或调解的平均效果。

* [浏览器逐项结果](browser-results.jsonl)
* [开发组实际提交](direct/meeting_room_booking_system.html)
* [委员会组实际提交](committee/meeting_room_booking_system.html)
* 配置模型环境后运行 `node --import tsx examples/mediator-booking-repair.ts --follow-up` 可重跑本条件并产生新会话。
* 可用 `node --import tsx examples/mediator-booking-check.ts <HTML文件路径>` 对归档文件做离线复测。
