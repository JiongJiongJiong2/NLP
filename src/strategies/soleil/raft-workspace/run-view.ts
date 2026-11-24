import { lstatSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { TraceEvent } from '../../../core/contracts.js';
import { listArtifacts, readArtifact } from './artifacts.js';

export interface RunView {
  id: string; title: string; provider: string; status: string; following: boolean; elapsedMs?: number;
  agents: Array<{ id: string; name: string; status: string; action: string; activities: Array<{ sequence: number; timestamp: string; taskId?: string; title: string; detail?: string }> }>;
  results: Array<{ taskId: string; title?: string; status: string; answer?: string; error?: string }>;
  artifacts: Array<{ path: string; bytes: number }>;
}
type ObjectValue = Record<string, unknown>;
const object = (value: unknown): ObjectValue => value && typeof value === 'object' && !Array.isArray(value) ? value as ObjectValue : {};
const array = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const secrets = Object.entries(process.env).filter(([key, value]) => /(?:key|token|secret|password)/i.test(key) && value && value.length >= 8).map(([, value]) => value!);
// Display text is bounded, and never includes machine-local absolute paths or credentials.
function text(value: unknown, limit = 300): string {
  if (typeof value !== 'string') return '';
  let safe = value;
  for (const secret of secrets) safe = safe.split(secret).join('[REDACTED]');
  return safe.replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sk-|ust-)[A-Za-z0-9_-]{16,}/g, '[REDACTED]')
    .replace(/(?:[A-Za-z]:[\\/]|\/(?:Users|home|tmp|private|mnt)\/)[^\s"'<>]+/g, '[local path]')
    .replace(/\b(api[_-]?key|password|secret|access[_-]?token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]').slice(0, limit);
}
function read(root: string, name: string): string {
  try {
    const path = join(root, name), stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 32 * 1024 * 1024) return '';
    return readFileSync(path, 'utf8');
  } catch { return ''; }
}
function json(root: string, name: string): ObjectValue {
  try { return object(JSON.parse(read(root, name))); } catch { return {}; }
}
function events(root: string): TraceEvent[] {
  const source = read(root, 'events.jsonl'), lines = source.split('\n');
  // A writer can be in the middle of appending the last record.
  if (!source.endsWith('\n')) lines.pop();
  const result: TraceEvent[] = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    let event: TraceEvent;
    try { event = JSON.parse(line) as TraceEvent; } catch { break; }
    if (!event || event.schemaVersion !== 1 || event.sequence !== result.length + 1 || typeof event.runId !== 'string' ||
      typeof event.type !== 'string' || typeof event.timestamp !== 'string' || !event.data || Array.isArray(event.data) || typeof event.data !== 'object' ||
      (result[0] && result[0].runId !== event.runId)) break;
    result.push(event);
  }
  return result;
}

const publicArtifact = (path: string) => !/(?:^|[\\/])(?:\.env(?:[.\\/]|$)|(?:config\.json|events\.jsonl)(?:[\\/]|$)|[^\\/]*(?:secret|credential))/i.test(path);
export function readRunArtifact(runDirectory: string, path: string): Buffer {
  if (!lstatSync(runDirectory).isDirectory() || !publicArtifact(path)) throw new Error('Artifact is unavailable');
  return readArtifact(join(runDirectory, 'artifacts'), path);
}

/** Read-only runtime projection; success does not imply validated task correctness. */
export function readRunView(runDirectory: string, following = false): RunView {
  if (!lstatSync(runDirectory).isDirectory()) throw new Error('Expected a run directory');
  const config = json(runDirectory, 'config.json'), report = json(runDirectory, 'report.json'), summary = json(runDirectory, 'summary.json');
  const trace = events(runDirectory), started = trace.find(event => event.type === 'run.started');
  const completed = [...trace].reverse().find(event => event.type === 'run.completed');
  const view: RunView = {
    id: text(trace[0]?.runId || report.runId || basename(runDirectory)),
    title: text(report.name || config.name || summary.scenario || 'Recorded run'),
    provider: text(report.provider || summary.provider || object(config.runtime).provider || started?.data.provider || 'unknown'),
    status: 'queued', following, agents: [], results: [], artifacts: [],
  };
  const agents = new Map<string, RunView['agents'][number]>(), taskStates = new Map<string, { agentId: string; status: string }>();
  const titles = new Map(array(config.roleMapping).map(raw => { const role = object(raw); return [text(role.id, 100), text(role.title)] as const; }));
  const agent = (raw: unknown) => {
    const id = text(raw, 100) || 'run';
    let found = agents.get(id);
    if (!found) { found = { id, name: titles.get(id) || id, status: 'queued', action: '等待执行', activities: [] }; agents.set(id, found); }
    return found;
  };
  const resultMap = new Map<string, RunView['results'][number]>();
  let roots: unknown[] = [];
  try { roots = array(JSON.parse(read(runDirectory, 'tasks.json'))); } catch { /* Run setup may still be writing. */ }
  for (const raw of [...roots, ...array(report.results)]) {
    const root = object(raw), taskId = text(root.id || root.taskId, 100);
    if (taskId && !resultMap.has(taskId)) {
      const firstLine = text(root.prompt, 1000).replace(/^Original dataset request:\s*/i, '').split(/\r?\n/).find(line => line.trim());
      resultMap.set(taskId, { taskId, title: text(root.title || firstLine, 140), status: 'queued' });
    }
  }
  for (const event of trace) {
    const data = event.data, taskId = text(event.taskId, 100), owner = event.agentId ? agent(event.agentId) : undefined;
    if (event.type === 'member.soleil.blackboard.plan_published') {
      const plan = object(data.plan);
      for (const raw of array(plan.steps)) {
        const step = object(raw); if (typeof step.agentId !== 'string') continue;
        const worker = agent(step.agentId), stepId = `${taskId}-${text(step.id, 100)}`;
        taskStates.set(stepId, { agentId: worker.id, status: 'queued' });
        worker.activities.push({ sequence: event.sequence, timestamp: text(event.timestamp, 40), taskId: stepId, title: '已派工 · 待执行', detail: text(step.prompt, 700) });
      }
      if (typeof plan.finalAgentId === 'string') taskStates.set(taskId, { agentId: agent(plan.finalAgentId).id, status: 'queued' });
    }
    let title = '', detail = '';
    if (event.type === 'member.soleil.blackboard.plan_published') { title = '已发布分工'; detail = text(object(data.plan).reason, 600); }
    if (event.type === 'task.started') {
      title = '开始执行任务'; if (owner) taskStates.set(taskId, { agentId: owner.id, status: 'working' });
      const root = resultMap.get(taskId); if (root) root.status = 'working';
    }
    if (/^task\.(completed|failed|skipped)$/.test(event.type)) {
      const status = event.type === 'task.completed' ? 'success' : event.type.slice(5);
      title = status === 'success' ? '任务执行结束' : status === 'failed' ? '任务失败' : '任务跳过';
      detail = text(data.error, 600);
      if (owner) taskStates.set(taskId, { agentId: owner.id, status });
      if (resultMap.has(taskId)) resultMap.set(taskId, { ...resultMap.get(taskId), taskId, status,
        ...(status === 'success' && typeof data.answer === 'string' ? { answer: text(data.answer, 12000) } : {}),
        ...(typeof data.error === 'string' ? { error: text(data.error, 1000) } : {}) });
    }
    if (event.type === 'runtime.model_call_started') title = '等待模型响应';
    if (event.type === 'runtime.model_call_finished') title = '收到模型响应';
    if (event.type === 'runtime.model_call_interrupted') title = '模型请求中断';
    if (event.type === 'runtime.model_call_retry') {
      title = '重试模型请求';
      const retries = data.transportRetries ?? data.idleRetries;
      if (typeof retries === 'number') detail = `重试次数 ${retries}`;
    }
    if (event.type === 'runtime.output_continuation') { title = '续接模型输出'; detail = `续接次数 ${Number(data.continuations) || 0}`; }
    if (event.type === 'member.soleil.blackboard.published' && typeof data.assignedAgentId === 'string') {
      const assigned = agent(data.assignedAgentId); taskStates.set(taskId, { agentId: assigned.id, status: 'queued' });
      title = `派工给 ${assigned.name}`; detail = text(data.reason, 600);
      assigned.activities.push({ sequence: event.sequence, timestamp: text(event.timestamp, 40), taskId, title: '收到派工 · 待执行', detail });
    }
    if (event.type === 'member.soleil.blackboard.claimed') { title = '已认领任务'; if (owner) taskStates.set(taskId, { agentId: owner.id, status: 'working' }); }
    if (event.type === 'member.soleil.blackboard.finished') { title = '黑板任务结束'; detail = text(data.error || data.status, 500); if (owner) taskStates.set(taskId, { agentId: owner.id, status: text(data.status, 30) }); }
    if (event.type === 'member.soleil.blackboard.message') { title = 'Agent 交接'; detail = text(data.content, 1200); }
    if (event.type === 'member.soleil.blackboard.artifact_saved') {
      title = '产物已保存';
      detail = [text(data.path || data.artifact, 300), text(data.sha256, 16)].filter(Boolean).join(' · ');
    }
    if (event.type === 'member.soleil.context.lookup') { title = '查阅共享上下文'; detail = `${text(data.toolCallId, 100)} · ${array(data.entryIds).map(value => text(value, 80)).slice(0, 12).join(', ')}`; }
    if (event.type === 'pi.tool_execution_start') title = `正在调用 ${text(data.toolName, 80)}`;
    if (event.type === 'pi.tool_execution_end') title = `${data.isError === true ? '工具报错' : '工具返回'} · ${text(data.toolName, 80)}`;
    if (event.type === 'session.final') title = '已记录答复，等待任务状态确认';
    if (event.type === 'session.partial' || event.type === 'runtime.output_truncated') title = '输出截断，保留已生成内容';
    if (/^member\.soleil\.fusion\.(artifact|browser|calculation|source|review)$/.test(event.type)) {
      const receipt = object(data.receipt);
      const kind = event.type.split('.').at(-1) as 'artifact' | 'browser' | 'calculation' | 'source' | 'review';
      title = { artifact: '文件工具记录', browser: '浏览器检查记录', calculation: '数值复算记录', source: '来源检索记录', review: '审阅记录' }[kind];
      detail = ['tool', 'status', 'registered', 'artifact', 'sha256', 'title', 'url', 'inlineScriptsChecked', 'error'].flatMap(key => {
        const value = receipt[key]; return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? [`${key}: ${text(String(value), 180)}`] : [];
      }).join(' · ');
      detail = `call: ${text(data.toolCallId, 100)} · ${detail}`;
      const finding = object(receipt.finding), repair = object(finding.repair), recheck = object(finding.recheck);
      for (const [key, value] of Object.entries({ findingId: finding.findingId, artifact: finding.artifact, issue: finding.finding, change: repair.change, recheck: recheck.finding, passed: recheck.passed, originalCall: object(finding.originalCheck).toolCallId, recheckCall: object(recheck.observation).toolCallId })) {
        if (typeof value === 'string' || typeof value === 'boolean') detail += ` · ${key}: ${text(String(value), 250)}`;
      }
      for (const raw of array(receipt.observations).slice(0, 8)) {
        const step = object(raw); detail += ` · ${text(step.action, 40)} ${text(step.text || step.selector, 120)}${typeof step.matched === 'boolean' ? ` matched=${step.matched}` : ''}${step.error ? ` error=${text(step.error, 150)}` : ''}`;
      }
      for (const raw of array(receipt.steps).slice(0, 8)) { const step = object(raw); detail += ` · ${text(step.name, 40)} (${text(step.operation, 30)}) = ${typeof step.value === 'number' ? step.value : '?'}`; }
      detail = text(detail, 2200);
    }
    if (title && owner) {
      const target = owner;
      target.action = title;
      target.activities.push({ sequence: event.sequence, timestamp: text(event.timestamp, 40), ...(taskId ? { taskId } : {}), title, ...(detail ? { detail } : {}) });
      if (target.activities.length > 200) target.activities.shift();
    }
  }
  // Report results override event projections; partialAnswer deliberately never becomes an answer.
  for (const raw of array(report.results).length ? array(report.results) : array(summary.results)) {
    const result = object(raw), taskId = text(result.taskId, 100), success = result.status === 'success';
    if (!taskId || !resultMap.has(taskId)) continue;
    resultMap.set(taskId, { ...resultMap.get(taskId), taskId, status: success ? 'success' : text(result.status) || 'unknown',
      ...(success && typeof result.answer === 'string' ? { answer: text(result.answer, 12000) } : {}),
      ...(typeof result.error === 'string' ? { error: text(result.error, 1000) } : {}) });
    if (typeof result.agentId === 'string') taskStates.set(taskId, { agentId: agent(result.agentId).id, status: text(result.status) });
  }
  const runtimeStatus = report.status || summary.runtimeStatus || completed?.data.status;
  const failed = trace.some(event => event.type === 'run.error' || event.type === 'strategy.failed');
  const unfinished = runtimeStatus || failed ? 'interrupted' : following ? 'working' : 'incomplete';
  view.status = runtimeStatus ? text(runtimeStatus) : failed ? 'failed' : trace.length ? unfinished : 'queued';
  const elapsed = report.elapsedMs ?? summary.elapsedMs ?? completed?.data.elapsedMs;
  if (typeof elapsed === 'number' && Number.isFinite(elapsed) && elapsed >= 0) view.elapsedMs = elapsed;
  for (const worker of agents.values()) {
    const states = [...taskStates.values()].filter(task => task.agentId === worker.id).map(task => task.status);
    worker.status = states.includes('working') ? unfinished : !runtimeStatus && !failed && states.includes('queued') ? 'queued'
      : states.includes('failed') ? 'failed' : states.includes('success') ? 'success' : states.includes('skipped') ? 'skipped' : 'queued';
  }
  for (const result of resultMap.values()) if (result.status === 'working') result.status = unfinished;
  view.agents = [...agents.values()]; view.results = [...resultMap.values()];
  // Artifacts are served only from this run's contained artifact directory, never config.workspaceRoot.
  try { view.artifacts = listArtifacts(join(runDirectory, 'artifacts')).filter(item => publicArtifact(item.path)); } catch { /* Directory may still be written. */ }
  return view;
}
