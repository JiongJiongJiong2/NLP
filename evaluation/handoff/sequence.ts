import { calibrateHandoff } from './calibration.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runHandoffBatch, assertHandoffRuntime } from './batch.js';
import { HandoffRequestGate } from './request-gate.js';
import { verifyHandoffPlan } from './plan.js';
/** Shared budget across stages. Confirmation is deliberately a separate frozen-candidate action. */
export async function runDevelopmentSequence(options: Omit<Parameters<typeof runHandoffBatch>[0], 'split' | 'sharedGate' | 'candidateFreeze'>) {
 verifyHandoffPlan(options.plan);
 assertHandoffRuntime(options.plan, options.config);
 mkdirSync(options.directory, { recursive: true });
 const gate = new HandoffRequestGate(join(options.directory, 'requests.jsonl'), options.authorization, options.plan.planHash);
 const calibration = await calibrateHandoff({ config: options.config, directory: join(options.directory, 'calibration'), gate, emit: options.emit, signal: options.signal });
 const results = [];
 if (calibration.allSubmitted) for (const split of ['smoke', 'development'] as const) {
  const result = await runHandoffBatch({ ...options, directory: join(options.directory, split), split, sharedGate: gate, taskLimit: split === 'development' ? 2 : undefined });
  results.push(result);
  if (result.stopped || options.signal?.aborted) break;
  // Capability checkpoints require actual submitted artifacts; no skipped smoke bypass.
  if (split === 'smoke' && result.rows.some(row => row.status !== 'submitted')) break;
 }
 const record = { version: 'handoff-development-sequence-v1', planHash: options.plan.planHash, results, requests: gate.snapshot(),
  confirmation: 'not_run', calibration, checkpoint: 'prefix_calibration_smoke_two_development_tasks_only' };
 gate.seal(join(options.directory, 'requests.seal.json'));
 writeFileSync(join(options.directory, 'sequence-result.json'), JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
 return record;
}
