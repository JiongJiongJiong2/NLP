import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';

const terminal = new Set(['task.completed', 'task.failed', 'task.skipped']);
const partition = 'member.soleil.blackboard.budget_partitioned';
const evidenceEvents = new Set(['browser', 'calculation', 'review', 'source', 'artifact'].map(k => 'member.soleil.fusion.' + k));
const digest = value => createHash('sha256').update(value).digest('hex');
const optional = file => existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
const seconds = ms => ms == null ? '—' : (ms / 1000).toFixed(2);
const idleLabel = ms => ms === 0 || ms == null ? '关闭' : (ms / 1000) + ' 秒';
const latencyFields = ['firstThinkingMs', 'firstTextMs', 'firstToolMs', 'firstVisibleOrToolMs'];
const increment = (counts, key) => { counts[key] = (counts[key] ?? 0) + 1; };

function fusionReceipt(e) {
  const kind = e.type.slice('member.soleil.fusion.'.length);
  const receipt = e.data.receipt ?? {};
  const evidence = { kind, sequence: e.sequence, timestamp: e.timestamp, actor: e.agentId, taskId: e.taskId,
    toolCallId: e.data.toolCallId ?? receipt.toolCallId ?? null, status: receipt.status ?? null };
  if (kind === 'browser') {
    const observations = Array.isArray(receipt.observations) ? receipt.observations : [];
    return { ...evidence, entry: receipt.entry ?? null, hash: receipt.entryHash ?? null, screenshot: receipt.screenshotFile ?? null,
      observed: receipt.status === 'observed', actions: observations.map(o => ({ action: o.action ?? o.kind ?? o.type ?? null,
        selector: o.selector ?? null, matched: o.matched ?? null, executed: o.executed ?? null, error: o.error ?? null })),
      assertionsPassed: observations.filter(o => o.matched === true).length, assertionsFailed: observations.filter(o => o.matched === false).length };
  }
  if (kind === 'calculation') return { ...evidence, inputs: receipt.inputs?.length ?? null,
    steps: Array.isArray(receipt.steps) ? receipt.steps.map(s => ({ operation: s.operation, name: s.name, value: s.value })) : [],
    computed: receipt.status !== 'failed' && Array.isArray(receipt.steps) && receipt.steps.length > 0 && receipt.steps.every(s => Number.isFinite(s.value)) };
  if (kind === 'review') return { ...evidence, reviewKind: receipt.kind ?? null, findingStatus: receipt.status ?? receipt.finding?.status ?? null,
    findingId: receipt.findingId ?? receipt.finding?.findingId ?? null, review: receipt };
  return { ...evidence, receipt };
}

function jsonLines(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/\r?\n/).flatMap((line, i) => {
    if (!line.trim()) return [];
    try { return [JSON.parse(line)]; }
    catch { throw Error(`Invalid JSON at ${file}:${i + 1}`); }
  });
}

function unionMs(intervals) {
  let end = -Infinity;
  let total = 0;
  for (const [left, right] of intervals.toSorted((a, b) => a[0] - b[0])) {
    if (right < left) throw Error('Trace clock moved backwards within an interval');
    total += Math.max(0, right - Math.max(end, left));
    end = Math.max(end, right);
  }
  return total;
}

export function measureStages(events, tasks, configuredRoles, results) {
  // Legacy runs partitioned the budget just before planning. New runs start at planning.
  const boundaryType = events.some(e => e.type === partition) ? partition : 'member.soleil.blackboard.planning';
  const boundaries = events.filter(e => e.type === boundaryType);
  const last = events.at(-1);
  const completed = events.find(e => e.type === 'run.completed');
  const roles = [...new Set([...configuredRoles, ...events.map(e => e.agentId).filter(Boolean)])];
  const rootIds = tasks.map(t => t.id).sort((a, b) => b.length - a.length);
  const eventsByStage = new Map(rootIds.map(id => [id, []]));
  // The blackboard runs one root at a time. Its partition marks ownership even when it invents a subtask ID.
  let currentStage;
  for (const e of events) {
    if (e.type === boundaryType) currentStage = e.taskId;
    if (!e.taskId) continue;
    const root = currentStage ?? rootIds.find(id => e.taskId === id || e.taskId.startsWith(id + '-') || e.taskId.startsWith(id + ':'));
    eventsByStage.get(root)?.push(e);
  }
  const mkRole = actor => ({ actor, invocations: [], tools: {}, toolErrors: {}, toolStarts: 0, modelStarts: 0,
    modelRetries: 0, modelInterrupted: 0, nativeModelSpans: [], firstProgressSamples: 0, firstProgressMs: 0,
    calls: [], failures: [], timeoutFailures: 0, skipped: 0 });
  const time = e => Date.parse(e.timestamp);
  return tasks.map(({ id: stage }) => {
    const index = boundaries.findIndex(e => e.taskId === stage);
    const start = boundaries[index];
    const stop = index < 0 ? undefined : boundaries[index + 1] ?? completed;
    const wallMs = start && stop ? time(stop) - time(start) : null;
    const stageEvents = eventsByStage.get(stage);
    const actors = new Map(roles.map(actor => [actor, mkRole(actor)]));
    const pending = new Map();
    const pendingModel = new Map();
    const orderedEvidence = [];
    const receipts = [];
    for (const e of stageEvents) {
      const row = actors.get(e.agentId);
      if (!row) continue;
      const { type, taskId, agentId, data } = e;
      const key = JSON.stringify([taskId, agentId]);
      const call = JSON.stringify([taskId, agentId, data.modelCall]);
      const ms = time(e);
      if (evidenceEvents.has(type)) receipts.push(fusionReceipt(e));
      if (type === 'task.started') {
        if (pending.has(key)) throw Error('Overlapping invocation with identical task and agent IDs');
        const invocation = { taskId, phase: data.budgetPhase ?? 'unspecified', start: ms, end: null, status: 'open' };
        row.invocations.push(invocation);
        pending.set(key, invocation);
      } else if (terminal.has(type)) {
        const invocation = pending.get(key);
        if (invocation) {
          invocation.end = ms;
          invocation.status = type.slice(5);
          pending.delete(key);
        } else if (type === 'task.completed') throw Error('Successful task is missing its start event');
        if (type === 'task.failed' || type === 'task.skipped') {
          row.failures.push({ sequence: e.sequence, taskId, started: Boolean(invocation), status: type.slice(5),
            error: data.error ?? null });
          if (type === 'task.skipped') row.skipped++;
          if (/timed?\s*out|timeout|deadline exceeded/i.test(data.error ?? '')) row.timeoutFailures++;
        }
      } else if (type === 'runtime.model_call_started') {
        row.modelStarts++;
        const record = { taskId, modelCall: data.modelCall, startSequence: e.sequence, startMs: ms, stopSequence: null,
          thinkingRequested: data.thinkingRequested ?? null, requestedReasoningEffort: data.requestedReasoningEffort ?? null,
          thinkingCharacters: null, ...Object.fromEntries(latencyFields.map(name => [name, null])) };
        row.calls.push(record);
        pendingModel.set(call, record);
      } else if (type === 'runtime.model_call_finished' || type === 'runtime.model_call_interrupted') {
        const record = pendingModel.get(call);
        if (record) {
          row.nativeModelSpans.push([record.startMs, ms]);
          pendingModel.delete(call);
          record.stopSequence = e.sequence;
          for (const name of ['thinkingCharacters', ...latencyFields])
            if (Number.isFinite(data[name]) && data[name] >= 0) record[name] = data[name];
          if (record.firstVisibleOrToolMs === null) {
            const observed = [record.firstTextMs, record.firstToolMs].filter(Number.isFinite);
            if (observed.length) record.firstVisibleOrToolMs = Math.min(...observed);
          }
          if (Number.isFinite(data.firstProgressMs)) {
            row.firstProgressSamples++;
            row.firstProgressMs += data.firstProgressMs;
          }
        }
        if (type.endsWith('_interrupted')) row.modelInterrupted++;
      } else if (type === 'runtime.model_call_retry') row.modelRetries++;
      else if (type === 'pi.tool_execution_start') row.toolStarts++;
      else if (type === 'pi.tool_execution_end') {
        increment(data.isError ? row.toolErrors : row.tools, data.toolName);
        orderedEvidence.push({ sequence: e.sequence, timestamp: e.timestamp, taskId, actor: agentId,
          tool: data.toolName, piError: data.isError });
      }
    }
    const phaseSpans = new Map();
    const active = [];
    const rows = [...actors.values()].map(({ nativeModelSpans, ...row }) => {
      const intervals = row.invocations.map(inv => {
        const span = [inv.start, inv.end ?? time(stop ?? last)];
        if (!phaseSpans.has(inv.phase)) phaseSpans.set(inv.phase, []);
        phaseSpans.get(inv.phase).push(span);
        return span;
      });
      active.push(...intervals);
      return { ...row, latency: requestLatency(row.calls), activeMs: unionMs(intervals), modelClosedMs: unionMs(nativeModelSpans),
        openModels: [...pendingModel.keys()].filter(key => JSON.parse(key)[1] === row.actor).length,
        openInvocations: row.invocations.filter(i => i.end === null).length };
    });
    const activeMs = unionMs(active);
    const result = results.find(r => r.taskId === stage);
    return { stage, status: result?.status ?? 'unreported', error: result?.error ?? null, wallMs,
      window: start && stop ? [start.sequence, stop.sequence] : null, activeMs,
      outsideInvocationsMs: wallMs == null ? null : wallMs - activeMs,
      phaseActiveMs: Object.fromEntries([...phaseSpans].map(([name, spans]) => [name, unionMs(spans)])),
      rows, orderedEvidence, receipts };
  });
}

function discover(root) {
  const list = [];
  function walk(dir) {
    if (existsSync(join(dir, 'config.json')) && existsSync(join(dir, 'tasks.json'))) {
      list.push(dir);
      return;
    }
    for (const e of readdirSync(dir, { withFileTypes: true }))
      if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') walk(join(dir, e.name));
  }
  walk(root);
  return list.sort();
}

const runtimeControls = ['provider', 'model', 'maxTurns', 'timeoutMs', 'temperature', 'maxOutputTokens',
  'maxOutputContinuations', 'contextWindow', 'supportsUsageInStreaming'];

export function effectiveIdleTimeout(config) {
  if (config.streamIdleTimeoutMs != null) return config.streamIdleTimeoutMs;
  const timeout = config.runtime.timeoutMs;
  return timeout >= 3000 ? Math.min(30000, Math.floor(timeout / 3)) : null;
}

export function tokenUsage(provider, usage, events) {
  const reported = usage?.totalTokens ?? null;
  const calls = usage?.modelCalls;
  if (provider === 'mock') return { tokens: null, tokenStatus: 'mock', nativeTotalTokens: reported };
  if (reported === null || (reported === 0 && calls !== 0))
    return { tokens: null, tokenStatus: 'unreported', nativeTotalTokens: reported };
  const possiblyMissing = events.some(e => e.type === 'runtime.model_call_interrupted' ||
    (e.type === 'runtime.model_call_finished' && e.data.idleInterrupted) ||
    (e.type === 'task.failed' && e.data.usage?.modelCalls > 0));
  return { tokens: reported, tokenStatus: possiblyMissing ? 'possibly_incomplete' : 'reported', nativeTotalTokens: reported };
}

function readRun(dir, arm, revision, output) {
  const file = name => join(dir, name);
  const config = optional(file('config.json'));
  const tasks = optional(file('tasks.json'));
  const summary = optional(file('summary.json'));
  const report = optional(file('report.json'));
  const events = jsonLines(file('events.jsonl'));
  const runId = report?.runId ?? events[0]?.runId ?? dir.split(/[\\/]/).at(-1);
  if (events.some((e, i) => !Number.isFinite(Date.parse(e.timestamp)) || e.runId !== runId ||
      e.sequence !== i + 1 || e.schemaVersion !== 1)) throw Error('Inconsistent event identity, version, time or sequence in ' + dir);
  const scenario = summary?.scenario ?? config.name.replace(/^Mid_Test /, '');
  const path = relative(output, dir).replaceAll('\\', '/');
  const results = summary?.results ?? report?.results ?? [];
  const stages = measureStages(events, tasks, config.roleMapping.map(r => r.id), results);
  const controls = Object.fromEntries(runtimeControls.map(k => [k, config.runtime[k] ?? null]));
  const host = config.runtime.baseUrl && URL.canParse(config.runtime.baseUrl) ? new URL(config.runtime.baseUrl).hostname : '';
  Object.assign(controls, { callPolicy: config.callPolicy ?? 'bounded', contextPool: config.contextPool === true, maxTasks: config.maxTasks, maxModelCalls: config.maxModelCalls,
    streamIdleTimeoutMs: effectiveIdleTimeout(config),
    deepseekThinking: config.deepseekThinking === true, reasoningEffort: config.reasoningEffort ?? null,
    sourceHashes: config.sourceHashes ?? null, roles: config.roleMapping.map(r => r.id),
    service: host === 'api.deepseek.com' ? 'DeepSeek 官方' : host === 'api1.hkgai.net' ? 'HKGAI' : controls.provider,
    endpointDigest: config.runtime.baseUrl ? digest(config.runtime.baseUrl) : null,
    requestDigest: digest(JSON.stringify(tasks)), resumed: Boolean(summary?.resumedFrom ?? config.resumedFrom),
    onlyTask: summary?.onlyTask ?? (tasks.length === 2 ? null : tasks[0]?.id ?? 'unknown') });
  const research = jsonLines(file('research.jsonl')).map((r, i) => {
    const ms = Date.parse(r.timestamp);
    const candidates = stages.flatMap(s => s.rows.flatMap(row => row.invocations.filter(inv => inv.end !== null &&
      inv.start <= ms && ms <= inv.end).map(inv => ({ stage: s.stage, actor: row.actor, taskId: inv.taskId }))));
    const source = r.tool === 'web_fetch' ? { url: r.url, retrievedAt: r.retrievedAt, textCharacters: r.text?.length ?? 0 }
      : r.tool === 'web_search' ? { items: r.items?.length ?? 0 } : r.tool === 'artifact_check' ?
        { path: r.path, syntaxErrors: r.syntaxErrors?.length, browserBehaviorTested: r.browserBehaviorTested } : { status: r.status };
    return { line: i + 1, tool: r.tool, timestamp: r.timestamp, inferredInvocation: candidates.length === 1 ? candidates[0] : null, ...source };
  });
  const sources = Object.fromEntries(['config.json', 'tasks.json', 'events.jsonl', 'summary.json', 'report.json', 'research.jsonl']
    .filter(name => existsSync(file(name))).map(name => [name, digest(readFileSync(file(name)))]));
  for (const stage of stages) {
    const logged = research.filter(item => item.inferredInvocation?.stage === stage.stage);
    stage.checks = {
      retrievedPages: logged.filter(item => item.tool === 'web_fetch' && item.textCharacters > 0).length,
      staticChecks: logged.filter(item => item.tool === 'artifact_check').length,
      unansweredRequests: logged.filter(item => item.tool === 'ask_human' && item.status === 'pending').length -
        logged.filter(item => item.tool === 'ask_human' && item.status === 'answered').length,
      browserObserved: stage.receipts.filter(item => item.kind === 'browser' && item.observed).length,
      browserFailed: stage.receipts.filter(item => item.kind === 'browser' && item.status === 'failed').length,
      browserAssertions: stage.receipts.filter(item => item.kind === 'browser').reduce((n, item) => n + item.assertionsPassed, 0),
      calculations: stage.receipts.filter(item => item.kind === 'calculation' && item.computed).length,
      reviewFindings: stage.receipts.filter(item => item.kind === 'review' && item.reviewKind === 'issue' && item.findingStatus === 'open').length,
      authorRepairs: stage.receipts.filter(item => item.kind === 'review' && item.reviewKind === 'fixed' && item.findingStatus === 'fixed').length,
      verifiedRechecks: stage.receipts.filter(item => item.kind === 'review' && item.reviewKind === 'recheck' && item.findingStatus === 'verified').length
    };
  }
  const calls = stages.flatMap(s => s.rows.flatMap(w => w.calls));
  const thinkingRequestedCalls = calls.filter(c => c.thinkingRequested === true).length;
  const reasoningMismatch = calls.some(c => {
    if (!controls.deepseekThinking) return c.thinkingRequested === true;
    return c.thinkingRequested !== true || c.requestedReasoningEffort !== controls.reasoningEffort;
  });
  return { arm, fusionEnabled: config.fusion === true, revision: revision ?? null, path, runId, scenario, controls, sources,
    recordedModelStarts: calls.length, thinkingRequestedCalls, reasoningMismatch,
    latency: requestLatency(calls), callsWithThinking: calls.filter(c => (c.thinkingCharacters ?? 0) > 0 || c.firstThinkingMs !== null).length,
    startedAt: report?.startedAt ?? events[0]?.timestamp ?? null,
    hasTerminalReport: Boolean(summary && report && events.at(-1)?.type === 'run.completed'),
    runtimeStatus: report?.status ?? 'unreported', elapsedMs: report?.elapsedMs ?? null,
    modelCalls: report?.usage?.modelCalls ?? null, toolCalls: report?.usage?.toolCalls ?? null,
    ...tokenUsage(config.runtime.provider, report?.usage, events),
    submitted: results.filter(r => r.status === 'success').length, expected: tasks.length, validatedCorrectness: summary?.validatedCorrectness ?? null,
    stages, research };
}

const median = numbers => {
  const a = numbers.toSorted((x, y) => x - y);
  const mid = Math.floor(a.length / 2);
  return a.length % 2 ? a[mid] : (a[mid - 1] + a[mid]) / 2;
};

function requestLatency(calls) {
  return Object.fromEntries(latencyFields.map(field => {
    const samples = calls.map(c => c[field]).filter(Number.isFinite);
    return [field, { count: samples.length, medianMs: samples.length ? median(samples) : null }];
  }));
}

const cohortFields = ['provider', 'service', 'endpointDigest', 'model', 'streamIdleTimeoutMs', 'deepseekThinking', 'reasoningEffort', 'callPolicy', 'contextPool'];
const groupKey = (scenario, controls) => JSON.stringify([scenario, ...cohortFields.map(k => controls[k] ?? null)]);
const modelLabel = c => `${c.service ?? c.provider ?? '—'} / ${c.model ?? '—'}`;
const thinkingLabel = c => c.deepseekThinking ? '开启' + (c.reasoningEffort ? ' / ' + c.reasoningEffort : '') : '关闭';
const conditionLabel = c => `${modelLabel(c)}，请求思考${thinkingLabel(c)}，流空闲阈值${idleLabel(c.streamIdleTimeoutMs)}，共享池${c.contextPool ? '开' : '关'}`;

export function compareRuns(runs) {
  const ids = new Set();
  for (const r of runs) {
    if (ids.has(r.runId)) throw Error('Duplicate run across inputs: ' + r.runId);
    ids.add(r.runId);
  }
  const groups = new Map();
  for (const r of runs) {
    const key = groupKey(r.scenario, r.controls);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  return [...groups.values()].map(group => {
    const { scenario, controls } = group[0];
    const arms = ['baseline', 'fusion'].map(arm => group.filter(r => r.arm === arm));
    const issues = [];
    if (arms.some(list => !list.length)) issues.push('missing arm');
    if (arms[0].length !== arms[1].length) issues.push('different attempt counts');
    for (const key of Object.keys(group[0].controls))
      if (group.some(r => !isDeepStrictEqual(r.controls[key], group[0].controls[key]))) issues.push('different ' + key);
    if (group.some(r => !r.hasTerminalReport)) issues.push('incomplete trace or missing report');
    if (group.some(r => !['ust', 'deepseek'].includes(r.controls.provider))) issues.push('non-live provider');
    if (group.some(r => r.fusionEnabled !== (r.arm === 'fusion'))) issues.push('arm label and recorded fusion setting disagree');
    if (group.some(r => r.reasoningMismatch)) issues.push('request reasoning flags differ from recorded configuration');
    if (group.some(r => !r.controls.sourceHashes || !Object.keys(r.controls.sourceHashes).length)) issues.push('missing dataset hashes');
    if (group.some(r => r.controls.resumed || r.controls.onlyTask != null || r.expected !== 2)) issues.push('partial or resumed scenario');
    const deltas = {};
    if (!issues.length) for (const metric of ['elapsedMs', 'modelCalls', 'toolCalls', 'tokens', 'submitted']) {
      if (metric === 'tokens' && group.some(r => r.tokenStatus !== 'reported')) continue;
      if (group.every(r => Number.isFinite(r[metric]))) deltas[metric] =
        median(arms[1].map(r => r[metric])) - median(arms[0].map(r => r[metric]));
    }
    return { scenario, ...Object.fromEntries(cohortFields.map(k => [k, controls[k]])),
      attempts: arms.map(a => a.length), comparisonIssues: issues, medianDeltas: deltas,
      allSubmitted: group.every(r => r.submitted === r.expected) };
  });
}

function writeCsv(file, records) {
  if (!records.length) return;
  const keys = Object.keys(records[0]);
  const field = item => '"' + String(item ?? '').replaceAll('"', '""') + '"';
  writeFileSync(file, [keys, ...records.map(r => keys.map(k => r[k]))].map(row => row.map(field).join(',')).join('\n') + '\n');
}

function workerChart(runs, comparisons) {
  const esc = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
  const total = (r, actor) => {
    const rows = r.stages.flatMap(s => s.rows.filter(w => w.actor === actor));
    return { ms: rows.reduce((n, w) => n + w.activeMs, 0), open: rows.some(w => w.openInvocations) };
  };
  const actors = group => [...new Set(group.flatMap(r => r.stages.flatMap(s => s.rows.map(w => w.actor))))];
  const allTimes = runs.flatMap(r => actors([r]).map(actor => total(r, actor).ms));
  const max = Math.max(1000, ...allTimes);
  const shapes = [];
  const label = (x, y, text, opts = '') => shapes.push(`<text x="${x}" y="${y}" ${opts}>${esc(text)}</text>`);
  label(20, 32, '各角色在两道连续任务中的实际执行时间', 'font-size="21" font-weight="700"');
  label(20, 53, '全图使用相同的秒数刻度。括号内为该场景提交数，* 表示时间仅计至最后一条事件。', 'font-size="13"');
  let y = 84;
  for (const c of comparisons) {
    const group = runs.filter(r => groupKey(r.scenario, r.controls) === groupKey(c.scenario, c));
    label(20, y, c.scenario, 'font-size="16" font-weight="700"');
    label(20, y + 18, conditionLabel(c), 'font-size="12"');
    y += 40;
    for (const actor of actors(group)) {
      for (const [i, r] of group.entries()) {
        if (i === 0) label(20, y + 4, actor, 'font-weight="600"');
        const arm = r.arm === 'baseline' ? '原版' : '融合版';
        label(151, y + 4, `${arm} #${r.attempt} (${r.submitted}/${r.expected})`, 'font-size="12"');
        const { ms, open } = total(r, actor);
        const width = ms / max * 430;
        shapes.push(`<rect x="295" y="${y - 7}" width="${width.toFixed(1)}" height="11" fill="${r.arm === 'baseline' ? '#526b82' : '#078369'}"/>`);
        label(302 + Math.floor(width), y + 4, `${seconds(ms)} s${open ? '*' : ''}`, 'font-size="12"');
        y += 19;
      }
      y += 5;
    }
    y += 17;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" role="img" aria-label="各角色执行秒数" viewBox="0 0 825 ${y}" width="825" height="${y}"><rect width="100%" height="100%" fill="white"/><g font-family="system-ui, Microsoft YaHei, sans-serif" font-size="14" fill="#243449">\n${shapes.join('\n')}\n</g></svg>\n`;
}

function markdown(runs, comparisons) {
  const out = ['# CXQ 原版与融合版期中对照', '',
    '每次尝试单列。提交数来自系统运行状态，正确性需独立评阅。总时间含模型服务等待。已调用模型却没有返回 token 用量时记为“未知”。可能缺少中断请求的用量时加 *，不据此计算 token 差值。',
    ...(runs.some(r => r.controls.deepseekThinking) ? ['', 'DeepSeek 思考模式的用量取自项目固定版本 Pi 的汇总。服务端 completion_tokens 可能已含 reasoning_tokens，汇总有重复计数风险。准确费用需查服务方账单；本次只比较运行指标。'] : []), '',
    '| 场景 | 版本 | 试次 | 模型 | 请求思考 | 流空闲阈值 | 提交 | 场景秒 | 模型调用 | 工具调用 | 已返回 tokens | 记录 |',
    '|---|---|---:|---|---|---:|---:|---:|---:|---:|---:|---|'];
  for (const r of runs) out.push(`| ${r.scenario} | ${r.arm} | ${r.attempt} | ${modelLabel(r.controls)} | ${thinkingLabel(r.controls)} | ${idleLabel(r.controls.streamIdleTimeoutMs)} | ${r.submitted}/${r.expected} | ${seconds(r.elapsedMs)} | ${r.modelCalls ?? '—'} | ${r.toolCalls ?? '—'} | ${r.tokens ?? (r.tokenStatus === 'mock' ? '—' : '未知')}${r.tokenStatus === 'possibly_incomplete' ? '*' : ''} | [运行目录](<${r.path}/>) |`);
  out.push('', '## 同条件比较', '', '差值按融合版减原版计算。多次试验取各组中位数。各组单次仅描述本轮观察。', '');
  for (const c of comparisons) out.push(`- ${c.scenario}，${conditionLabel(c)}（原版 ${c.attempts[0]} 次、融合版 ${c.attempts[1]} 次）${c.comparisonIssues.length ?
    '无法直接比较，' + c.comparisonIssues.join('，') : (c.allSubmitted ? '全部执行提交，场景时差 ' : '存在未提交题，运行至停止的时差 ') + seconds(c.medianDeltas.elapsedMs) + ' 秒，调用差 ' + c.medianDeltas.modelCalls}。`);
  const instrumented = runs.filter(r => r.controls.deepseekThinking ||
    Object.values(r.latency).some(metric => metric.count > 0));
  if (instrumented.length) {
    out.push('', '## 模型首个输出延迟', '',
      '按请求记录各类首个实际输出的到达时间。表格显示中位秒数及有观测的请求数，缺失用 — 表示。开启思考的请求可能未返回思考输出。', '',
      '| 场景 | 版本 / 试次 | 已见思考 / 请求思考 / 全部请求 | 思考 | 正文 | 工具 | 正文或工具 |',
      '|---|---|---:|---:|---:|---:|---:|');
    for (const r of instrumented) {
      const cells = latencyFields.map(field => { const m = r.latency[field]; return m.count ? `${seconds(m.medianMs)} (${m.count})` : '—'; });
      out.push(`| ${r.scenario} | ${r.arm} / ${r.attempt} | ${r.callsWithThinking}/${r.thinkingRequestedCalls}/${r.recordedModelStarts} | ${cells.join(' | ')} |`);
    }
  }
  out.push('', '## 每题与每个角色', '', '![各角色在两道连续任务中的执行时间](worker-times.svg)', '',
    '每格为角色实际执行秒数（合计模型请求次数）。同一角色参与规划、子任务或终稿的各次调用均计入。阶段活跃时间与角色活跃时间均按区间并集统计。0 次调用且 0 秒表示未观测到执行，* 表示调用在最后一条事件时仍未封口。阶段时间从本题预算分区事件计至下一分区或运行结束。', '');
  for (const c of comparisons) {
    const group = runs.filter(r => groupKey(r.scenario, r.controls) === groupKey(c.scenario, c));
    const actors = [...new Set(group.flatMap(r => r.stages.flatMap(s => s.rows.map(w => w.actor))))];
    out.push(`### ${c.scenario}（${conditionLabel(c)}）`, '', `| 版本 / 试次 | 阶段 | 状态 | 阶段秒 | ${actors.join(' | ')} |`, `|---|---|---|---:|${actors.map(() => '---:|').join('')}`);
    for (const r of group) for (const s of r.stages) {
      const cells = actors.map(actor => { const w = s.rows.find(x => x.actor === actor);
        return w ? `${seconds(w.activeMs)} (${w.modelStarts})${w.openInvocations ? '*' : ''}` : '—'; });
      out.push(`| ${r.arm} / ${r.attempt} | ${s.stage} | ${s.status} | ${seconds(s.wallMs)} | ${cells.join(' | ')} |`);
    }
    for (const r of group) for (const s of r.stages.filter(x => x.error))
      out.push('', `${r.arm} / ${r.attempt}，${s.stage} 的系统结束原因为 ${String(s.error).replaceAll('\n', ' ').slice(0, 320)}。`);
    out.push('');
  }
  out.push('## 系统代理的工具证据', '',
    '| 场景 | 版本 / 试次 | 阶段 | 抓取到正文 | 静态检查 | 浏览器观察 / 失败 | 页面断言通过 | 计算凭据 | 新问题 / 已修复 / 复验通过 |',
    '|---|---|---|---:|---:|---:|---:|---:|---:|');
  for (const r of runs) for (const s of r.stages) {
    const e = s.checks;
    out.push(`| ${r.scenario} | ${r.arm} / ${r.attempt} | ${s.stage} | ${e.retrievedPages} | ${e.staticChecks} | ${e.browserObserved} / ${e.browserFailed} | ${e.browserAssertions} | ${e.calculations} | ${e.reviewFindings} / ${e.authorRepairs} / ${e.verifiedRechecks} |`);
  }
  out.push('', '每次工具均独立计数，重复核查同一来源会再次计入。网页抓取与静态检查按 research.jsonl 的记录时间关联唯一正在执行的 agent；无法唯一关联的行只保留在 JSON。浏览器、计算和结构化审阅依据 fusion 事件中的 receipt 统计，旧版也可通过普通工作区工具完成人工式审阅。Pi 工具正常返回可能携带工具层失败或无结果。核验具体的行为、修复及复测可用 comparison.json 的角色、任务、事件序号、研究日志行号定位对应原始记录。', '');
  return out.join('\n');
}

export function writeComparison(options) {
  const output = resolve(options.out);
  const runs = [];
  for (const arm of ['baseline', 'fusion']) {
    const root = resolve(options[arm]);
    for (const dir of discover(root)) runs.push(readRun(dir, arm, options[arm + '-revision'], output));
  }
  if (!runs.length) throw Error('No native mid-test run directories found');
  runs.sort((a, b) => a.scenario.localeCompare(b.scenario) || a.arm.localeCompare(b.arm) ||
    (a.startedAt ?? '').localeCompare(b.startedAt ?? '') || a.runId.localeCompare(b.runId));
  const counts = new Map();
  for (const r of runs) {
    const key = r.scenario + '/' + r.arm;
    r.attempt = (counts.get(key) ?? 0) + 1;
    counts.set(key, r.attempt);
  }
  const comparisons = compareRuns(runs);
  mkdirSync(output, { recursive: true });
  const records = runs.flatMap(r => r.stages.flatMap(s => s.rows.map(w => ({
    scenario: r.scenario, arm: r.arm, attempt: r.attempt, ...Object.fromEntries(cohortFields.map(k => [k, r.controls[k]])),
    runId: r.runId, stage: s.stage, actor: w.actor,
    stageStatus: s.status, stageWallMs: s.wallMs, stageActiveMs: s.activeMs, stageOutsideInvocationsMs: s.outsideInvocationsMs,
    invocations: w.invocations.length, openInvocations: w.openInvocations, activeMs: w.activeMs, modelStarts: w.modelStarts,
    modelClosedMs: w.modelClosedMs, firstProgressSamples: w.firstProgressSamples, firstProgressMs: w.firstProgressMs,
    ...Object.fromEntries(latencyFields.flatMap(field => [[field + 'Median', w.latency[field].medianMs], [field + 'Samples', w.latency[field].count]])),
    openModels: w.openModels, modelRetries: w.modelRetries, modelInterrupted: w.modelInterrupted,
    toolStarts: w.toolStarts, failures: w.failures.filter(f => f.status === 'failed').length, timeoutFailures: w.timeoutFailures,
    skipped: w.skipped }))));
  writeCsv(join(output, 'workers.csv'), records);
  writeFileSync(join(output, 'worker-times.svg'), workerChart(runs, comparisons));
  writeFileSync(join(output, 'comparison.json'), JSON.stringify({ schemaVersion: 1, runs, comparisons }, null, 2) + '\n');
  writeFileSync(join(output, 'comparison.md'), markdown(runs, comparisons));
  return { runs, comparisons };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const { values } = parseArgs({ options: Object.fromEntries(['baseline', 'fusion', 'out', 'baseline-revision', 'fusion-revision']
    .map(name => [name, { type: 'string' }])) });
  if (!values.baseline || !values.fusion || !values.out)
    throw Error('Usage: node measure.mjs --baseline DIR --fusion DIR --out DIR [--baseline-revision REV] [--fusion-revision REV]');
  const { runs } = writeComparison(values);
  console.log(`Summarized ${runs.length} distinct run(s) in ${resolve(values.out)}`);
}
