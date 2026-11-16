import type { RequestGate } from '../../src/strategies/bounty/performance-pipeline/request-gate.js';
import { verifyCandidateFreeze, type CandidateFreeze } from './freeze.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RunConfig, EmitEvent } from '../../src/core/contracts.js';
import { runHandoff } from '../../src/strategies/bounty/handoff/run.js';
import { loadHandoffInput } from '../../src/strategies/bounty/handoff/input.js';
import { verifyHandoffPlan, type createHandoffPlan } from './plan.js';
import { HandoffRequestGate, type HandoffAuthorization } from './request-gate.js';
/** No implicit retries, fixture injection or cross-method prefixes. */
export async function runHandoffBatch(options: { plan: ReturnType<typeof createHandoffPlan>; authorization: HandoffAuthorization;
 config: RunConfig; directory: string; emit: EmitEvent; signal?: AbortSignal; split: 'smoke' | 'development' | 'confirmation'; candidateFreeze?: CandidateFreeze; sharedGate?: HandoffRequestGate; taskLimit?: number; taskOffset?: number; taskIds?: string[]; stageGate?: RequestGate }) {
 verifyHandoffPlan(options.plan);
 assertHandoffRuntime(options.plan, options.config);
 if (options.split === 'confirmation') {
  if (!options.candidateFreeze) throw Error('BATCH_CONFIRMATION_NOT_FROZEN');
  verifyCandidateFreeze(options.plan, options.candidateFreeze);
 }
 mkdirSync(options.directory, { recursive: true });
 if (options.sharedGate && JSON.stringify(options.sharedGate.authorization) !== JSON.stringify(options.authorization)) throw Error('BATCH_SHARED_AUTHORIZATION_MISMATCH');
 const gate = options.sharedGate ?? new HandoffRequestGate(join(options.directory, 'requests.jsonl'), options.authorization, options.plan.planHash);
 const started = performance.now();
 const rows: { taskId: string; method: string; status: string; reason?: string; resultPath?: string }[] = [];
 let stopped: string | null = null;
 for (const entry of options.plan.inputs.filter(i => i.split === options.split && (!options.taskIds || options.taskIds.includes(i.id))).slice(options.taskOffset ?? 0, options.taskLimit === undefined ? undefined : (options.taskOffset ?? 0) + options.taskLimit)) {
  for (const method of entry.methods) {
   if (stopped || options.signal?.aborted) { rows.push({ taskId: entry.id, method, status: 'not_run', reason: stopped ?? 'cancelled' }); continue; }
   verifyHandoffPlan(options.plan);
   const loaded = loadHandoffInput(entry.inputPath);
   const rootId = `${entry.id}-${method}`;
   const directory = join(options.directory, rootId);
   mkdirSync(directory, { recursive: false });
   try {
    const result = await runHandoff({ id: rootId, request: loaded.input.request, constraints: loaded.input.constraints, sources: loaded.sources,
     method: method as 'S' | 'B' | 'R', directory, config: options.config, emit: options.emit, signal: options.signal, requestGate: options.stageGate ?? gate });
    const resultPath = join(directory, 'result.json');
    writeFileSync(resultPath, JSON.stringify({ ...result, originalTaskId: entry.id, planHash: options.plan.planHash }, null, 2) + '\n', { flag: 'wx' });
    rows.push({ taskId: entry.id, method, status: result.artifactSubmitted ? 'submitted' : 'failed', resultPath });
    if (result.serviceStop || result.usageCompleteness !== 'complete') stopped = result.serviceStop ?? 'metering_unavailable';
   } catch (error) {
    stopped = (error as Error).message;
    rows.push({ taskId: entry.id, method, status: 'failed', reason: stopped });
   }
   writeFileSync(join(options.directory, 'progress.json'), JSON.stringify({ rows, stopped, requests: gate.snapshot() }, null, 2) + '\n');
  }
 }
 const report = { version: 'handoff-batch-v1', planHash: options.plan.planHash, rows, stopped, requests: gate.snapshot(), elapsedMs: performance.now() - started };
 writeFileSync(join(options.directory, 'batch-result.json'), JSON.stringify(report, null, 2) + '\n', { flag: 'wx' });
 if (!options.sharedGate) gate.seal(join(options.directory, 'requests.seal.json'));
 return report;
}

export function assertHandoffRuntime(plan: ReturnType<typeof createHandoffPlan>, config: RunConfig) {
 if (config.runtime.provider !== 'ust' || config.runtime.model !== plan.model.model ||
  config.runtime.baseUrl !== plan.model.baseUrl || config.runtime.maxOutputTokens !== plan.model.maxOutputTokens ||
  config.runtime.temperature !== plan.model.temperature) throw Error('BATCH_RUNTIME_PLAN_MISMATCH');
}
