import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join, sep } from 'node:path';

const batch = process.argv[2];
const read = (path) => readFileSync(path, 'utf8');
const tasks = JSON.parse(read(join(batch, 'summary.json')));
if (!tasks.length || tasks.some(t => t.mode !== 'school')) throw Error('Select a school batch');
const titles = ['设备借用','报销审批','校园无障碍报道','宿舍信息核查','模拟投资组合调整','退休提款计划',
  '工作坊报名','失物招领','可重复用杯环保说法核查','校园诊所收费简报'];
const digest = data => createHash('sha256').update(data).digest('hex');
const details = [], rows = [], records = [];
for (const task of tasks) {
  const dir = join(batch,task.id);
  const ws = resolve(dir,'workspace');
  const lines = file => read(join(dir,file)).trim().split(/\r?\n/).filter(Boolean).map(s => JSON.parse(s));
  const events = lines('events.jsonl');
  const messages = lines('dialogue.jsonl');
  const receipt = events.findLast(e => e.type === 'member.soleil.blackboard.delivered' && e.taskId === 'request');
  const failures = events.filter(e => e.type === 'task.failed').map(e => [e.agentId,e.data.error].join(' · '));
  const browsers = events.filter(e => e.type === 'member.soleil.fusion.browser');
  const files = (receipt?.data.files || []).map(f => {
    const path = resolve(ws,f.path);
    if (!path.startsWith(ws+sep)) throw Error('Unexpected delivery path');
    const actual = existsSync(path) ? digest(readFileSync(path)) : null;
    return {path:f.path, sha256:f.sha256, actual, valid:actual === f.sha256};
  });
  const status = !receipt ? (task.files.length ? '有产物，未交付' : '无交付记录') :
    !files.length ? '回执无附件' : !files.every(f=>f.valid) ? '需核对文件' : '已交付';
  const num = task.folder.slice(0,2);
  const title = num+' '+titles[Number(num)-1];
  const link = (name,file) => '['+name+']('+task.id+'/'+file.split('/').map(encodeURIComponent).join('/')+')';
  const secs = Math.round((Date.parse(task.ended)-Date.parse(task.started))/1000);
  const error = failures.join(' / ') || task.error || '';
  const observed = browsers.filter(e=>e.data.receipt.status==='observed').length;
  records.push({id:task.id,status,execution:task.status,seconds:secs,modelCalls:task.calls,http:task.http,
    questions:task.questions,messages:messages.length,error,receiptSequence:receipt?.sequence??null,files,
    browserObserved:observed,browserAttempts:browsers.length});
  rows.push('| '+[link(title,'workspace/'),status,files.length,task.calls,secs,task.questions,link('对话','dialogue.jsonl')+' · '+link('事件','events.jsonl')+' · '+link('报告','report.json')].join(' | ')+' |');
  details.push('### '+title,'');
  if (error) details.push('运行记录显示 '+error,'');
  if (receipt) details.push('交付事件 #'+receipt.sequence+'，负责人 '+receipt.agentId+'。','');
  for (const f of files) details.push('- '+link(f.path,'workspace/'+f.path)+' · '+(f.valid?'哈希一致':'请核对原件'));
  if (files.length) details.push('');
  if (browsers.length) details.push('浏览器工具共调用 '+browsers.length+' 次，其中 '+observed+' 次返回观察结果。此数包含调试操作。','');
  if (!receipt) details.push('没有最终交付回执。工作区保留了该轮中间状态。','');
}
const submitted = records.filter(t=>t.status==='已交付').length;
const total = key => records.reduce((s,t)=>s+t[key],0);
const meta = existsSync(join(batch,'batch.json')) ? JSON.parse(read(join(batch,'batch.json'))) :
  {folders:Array(10),callsPerTask:100,maxTurns:24};
const header = ['# FinalExam 2 融合框架运行记录','',
  '已结束 '+records.length+'/'+meta.folders.length+' 题，其中 '+submitted+' 题有附件且与交付回执的 SHA-256 一致。累计 '+total('modelCalls')+' 次逻辑调用，约 '+(total('seconds')/60).toFixed(1)+' 分钟。','',
  '以 main 的 a97d231 为基础，使用 '+tasks[0].model+'，打开融合工具和共享上下文池。每题分配独立的四个角色、记忆和目录。每题最多 '+meta.callsPerTask+' 次模型调用，单角色每阶段最多 '+meta.maxTurns+' 次，框架另有阶段预留。','',
  '本表只核对交付事件和文件版本。老师未提供固定评分权重，仍需按原题核查内容和功能。点击题名打开工作区，部分文件可能是草稿。','',
  ...(existsSync(join(batch,'review.md')) ? ['[逐题复核、未交付原因和独立测试](review.md) · [回执与实际文件哈希](verification.json) · [原始运行统计](summary.json)',''] : []),
  '| 题目 | 交付状态 | 附件 | 调用 | 秒 | 提问 | 记录 |','|---|---|---:|---:|---:|---:|---|'];
writeFileSync(join(batch,'verification.json'),JSON.stringify(records,null,2)+'\n');
writeFileSync(join(batch,'README.md'),[...header,...rows,'',...details].join('\n'));
console.log(rows.at(-1),submitted+'/'+records.length);
