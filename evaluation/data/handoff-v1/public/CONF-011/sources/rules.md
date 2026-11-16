# Synthetic confirmation rules: 工单优先级
输入对象impact只能为low或high，security为布尔，ageHours为有限非负数。非法返回invalid。合法security=true返回P0；否则high且ageHours>=4返回P1；其余high返回P2；low且ageHours>=24返回P2，其余low返回P3。
