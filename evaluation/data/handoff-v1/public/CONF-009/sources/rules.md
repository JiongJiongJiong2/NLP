# Synthetic confirmation rules: 停车费
输入对象minutes为0至1440的整数，permit为布尔。非法返回字符串invalid。合法permit=true费用为0。否则前30分钟免费，超过30分钟的部分每开始60分钟收5，日封顶40。返回数值费用。
