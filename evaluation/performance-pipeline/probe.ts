import { completeWireUsage } from '../../src/strategies/bounty/performance-pipeline/usage.js';
import type { RequestGate } from '../../src/strategies/bounty/performance-pipeline/request-gate.js';
import { digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import { runExperiment } from '../../src/core/runner.js';
import { PiRuntime, type PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
import type { AgentRuntime, EmitEvent, RunConfig } from '../../src/core/contracts.js';
import { roleDefinitions } from '../../src/strategies/bounty/performance-pipeline/pipeline.js';
export const probeOrder = [[1,2,3],[2,3,1],[3,1,2],[1,3,2]] as const;
export function probeTasks(block: number) {
  if (!Number.isInteger(block) || block < 1 || block > 4) throw Error('PROBE_BLOCK');
  return ['A','B','C'].map((item, i) => {
    const payload = { code: `G${block}-${item}`, count: block * 10 + i + 1, label: ['source','scope','version'][i] };
    return { id: `g-block${block}-${item}`, agentId: roleDefinitions[i]!.id, prompt: `Return exactly the following public JSON object, with no commentary or fences. Do not call tools.\n${JSON.stringify(payload)}`, payload };
  });
}
export async function runProbe(o: { config: RunConfig; block: number; width: 1 | 2 | 3; emit: EmitEvent; signal?: AbortSignal; deadlineMs?: number;
  requestGate?: RequestGate; beforeAuthorizedModelCall?: () => void; runtimeOptions?: PiRuntimeOptions }) {
  if (o.config.runtime.provider === 'ust' && !o.beforeAuthorizedModelCall && !o.requestGate) throw Error('PROBE_REQUIRES_AUTHORIZED_GATE');
  const controller = new AbortController(), signal = o.signal ? AbortSignal.any([controller.signal, o.signal]) : controller.signal;
  const started = performance.now(), deadline = Math.min(started + 180000, o.deadlineMs ?? Infinity), timer = setTimeout(() => controller.abort(), Math.max(1, deadline - started));
  let stopReason: string | null = null;
  const events: { type: string; atMs: number; data: Record<string, unknown>; taskId?: string; actor?: string }[] = [];
  const emit: EmitEvent = (type, data, scope) => {
    events.push({ type, data, atMs: performance.now() - started, taskId: scope?.taskId, actor: scope?.agentId }); o.emit(type, data, scope);
    if(type==='pi.wire_response'&&o.config.runtime.provider!=='mock'&&['stop','toolUse'].includes(String(data.stopReason))&&!completeWireUsage(data)){stopReason??='metering_unavailable';controller.abort();}
    if (type === 'pi.deployment_error' || type === 'pi.http_response' && [401,403].includes(Number(data.status))) { stopReason = type; controller.abort(); }
  };
  const config: RunConfig = { ...o.config, agents: roleDefinitions, maxTasks: 3, maxModelCalls: 3,
    runtime: { ...o.config.runtime, maxTurns: 1, maxOutputTokens: 512, timeoutMs: 180000 } };
  // Bind reservations to the actual role/unit, including overlapping requests.
  const runtime: AgentRuntime = { execute: (actor, task, context) => {
    const identity = { unitId: task.id, actor: actor.id as 'owner'|'researcher'|'verifier', provider: config.runtime.provider, model: config.runtime.model, baseUrl: config.runtime.baseUrl };
    let reservationId: string | undefined;
    const pi = new PiRuntime(config.runtime, { ...o.runtimeOptions, includeBuiltInTools: false, createTools: () => [], beforeModelCall: () => {
      o.beforeAuthorizedModelCall?.(); o.runtimeOptions?.beforeModelCall?.(); reservationId=o.requestGate?.reserveLogical(identity);
    }, onWireRequest: event => {
      if(o.requestGate){if(!reservationId)throw Error('HTTP_WITHOUT_LOGICAL_RESERVATION');const body=JSON.parse(event.body);o.requestGate.reserveHttp({...identity,reservationId,logicalCall:event.logicalCall,bodySha256:digest(event.body),bodyModel:body.model,maxTokens:body.max_tokens,temperature:body.temperature});}
      o.runtimeOptions?.onWireRequest?.(event);
    } });
    // Equal public inputs across widths: no earlier probe result IDs enter later prompts.
    return pi.execute(actor,task,{...context,shared:Object.freeze({})});
  } };
  const tasks = probeTasks(o.block);
  try {
    const report = await runExperiment(config, tasks.map(({ payload: _payload, ...task }) => task), runtime, emit, { runId: `G-block${o.block}-width${o.width}`, signal,
      maxInFlight: o.width, resources: { deadline, maxTools: 1 }, strategy: { id: 'performance-probe-v1', run: c => Promise.all(c.tasks.map((task, i) => c.execute(task, c.agents[i]!))) } });
    const outputs = report.results.map((result, i) => {
      let contentValid = false;
      try { const value = JSON.parse(result.answer), expected = tasks[i]!.payload; contentValid = Object.keys(value).length === 3 && value.code === expected.code && value.count === expected.count && value.label === expected.label; } catch { /* ordinary failed probe output */ }
      return { taskId: result.taskId, actor: result.agentId, runtimeStatus: result.status, contentValid, answer: result.answer, usage: result.usage,
        requests: events.filter(e => e.taskId === result.taskId && ['pi.http_request.started','pi.http_response','pi.http_first_body','pi.model_request.started','pi.model_request.first_update','pi.model_request.completed','pi.model_request.interrupted','pi.wire_response'].includes(e.type)) };
    });
    const http = events.filter(e => e.type === 'pi.http_request.started').length;
    const usageComplete = o.config.runtime.provider === 'mock' ? null : events.filter(e => e.type === 'pi.wire_response' && completeWireUsage(e.data)).length === http && http === 3;
    return { block: o.block, width: o.width, makespanMs: performance.now() - started, report, outputs, httpAttempts: http,
      complete: report.status === 'success' && outputs.every(x => x.contentValid), usageComplete, stopReason,
      rateLimited: events.some(e => e.type === 'pi.http_response' && e.data.status === 429), events };
  } finally { clearTimeout(timer); }
}
export type ProbeResult = Awaited<ReturnType<typeof runProbe>>;
const median = (values: number[]) => { const sorted = [...values].sort((a,b) => a-b); return (sorted[Math.floor((sorted.length-1)/2)]! + sorted[Math.ceil((sorted.length-1)/2)]!) / 2; };
export function selectProbeWidth(results: Pick<ProbeResult,'block'|'width'|'makespanMs'|'complete'|'rateLimited'|'usageComplete'|'stopReason'>[]) {
  if (results.some(x => x.stopReason)) return { width: 1 as const, reason: 'service_stop', speedups12: [], speedups23: [] };
  const keys = new Set(results.map(x => `${x.block}/${x.width}`));
  if (results.length !== 12 || keys.size !== 12 || [1,2,3,4].some(b => [1,2,3].some(w => !keys.has(`${b}/${w}`)))) return { width: 1 as const, reason: 'incomplete_probe', speedups12: [], speedups23: [] };
  const usable = (width: number) => results.filter(x => x.width === width).every(x => x.complete && !x.rateLimited && !x.stopReason && x.usageComplete !== false && Number.isFinite(x.makespanMs) && x.makespanMs > 0);
  if (!usable(1) || !usable(2)) return { width: 1 as const, reason: 'baseline_or_width2_degraded', speedups12: [], speedups23: [] };
  const speedups12 = [1,2,3,4].map(b => results.find(x => x.block === b && x.width === 1)!.makespanMs / results.find(x => x.block === b && x.width === 2)!.makespanMs);
  const speedups23 = usable(3) ? [1,2,3,4].map(b => results.find(x => x.block === b && x.width === 2)!.makespanMs / results.find(x => x.block === b && x.width === 3)!.makespanMs) : [];
  const two = median(speedups12) >= 1.15 && speedups12.filter(x => x > 1).length >= 3;
  const three = two && speedups23.length === 4 && median(speedups23) >= 1.10;
  return { width: three ? 3 as const : two ? 2 as const : 1 as const, reason: three ? 'width3_additional_gain' : two ? 'width2_gain' : 'no_usable_parallel_gain', speedups12, speedups23,
    usageComplete: results.every(x => x.usageComplete === true), interpretation: 'Small-window engineering decision, not statistical proof or multi-agent task advantage.' };
}
