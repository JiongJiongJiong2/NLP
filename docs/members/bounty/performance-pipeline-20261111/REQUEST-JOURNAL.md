> 当前执行状态：原1812档已明确获批并运行G36+D首题三根，合计64次学校请求；D因fetch失败缺少usage停止。后续DR/A/C/M均未运行。下文保留实施过程记录，最新真实结论见RESULTS.md和live-full-v1/final-report-v1.md；课程高层入口v2是独立离线版本，不混入本次比较。

# 持久额度、请求归属和恢复

阶段O。RequestJournal为单一独占写者，根内三个角色可异步并发。逻辑请求和HTTP分别同步预留、append+fsync后才能等待/发出；每项绑定计划、阶段、attempt、实际unit及actor。HTTP还必须关联尚未发送的逻辑预留，核对实际请求body摘要、model、temperature和输出上限；同一逻辑预留至多一个HTTP。没有新SDK、自动重试或隐式HTTP重定向。

账本记录**预留**，原始Pi报告记录实际逻辑调用/HTTP事件与已知usage，两者不能混作同一分母。已预留但后续校验/取消而未发送的额度不退款，照实列为预留未发送；未知usage不补零。单元结束/失败不会归还已消费额度，根收尾预算仍由公共ResourceLedger独立保护。异常/写盘失败会poison账本，禁止后续请求。

attempt必须在计划并已获阶段gate后以唯一ID开始；started/终态持久化。再次开启账本时未终结attempt记interrupted，禁止重放。独占锁仍在时不假定进程已停：recoverStoppedWriter核对同一plan、用系统PID查询确认为ESRCH后归档旧锁，活进程/无法核实/身份不符均拒绝。恢复不退款、不重发原根，只允许后续未启动项。锁恢复并不提供Pi进程上下文快照。

UserAuthorization检查新计划SHA、源码SHA、指定部署/地址、明确阶段集合、逻辑/HTTP/墙钟上限、单次DR和M后续条件。引用旧R1/D/P/Q计划或改变上限会拒绝。它只校验授权范围，不是用户身份的密码学证明：controller/operator必须保存**真实收到**的用户明确指令，不能从建议文档生成批准。当前没有本次用户授权文件，live executor还未完成；测试中的临时解析向量不是本项目付费许可。

fixture模式独立阻断非localhost模型服务；允许mock和127.0.0.1 SSE。回归证明最后额度只获准一次、HTTP关联不可重复、源/阶段/部署/参数边界、账本重开不重放、死锁恢复保留债务，以及实际Pi根/探测在额度耗尽后不再POST。传输新增redirect:manual，本地302只有首次1次HTTP，无跟随请求。
