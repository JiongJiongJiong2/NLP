import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
import { loadHandoffInput } from '../../src/strategies/bounty/handoff/input.js';
export interface PlanTask { inputPath: string; split: 'smoke' | 'development' | 'confirmation' }
export function createHandoffPlan(tasks: PlanTask[], versionFiles: string[], model: { model: string; baseUrl: string; maxOutputTokens: number; temperature: number }) {
 if (!model.model || !/^https?:\/\//.test(model.baseUrl) || !Number.isSafeInteger(model.maxOutputTokens) || model.maxOutputTokens < 1 || !Number.isFinite(model.temperature)) throw Error('PLAN_MODEL_REQUIRED');
 const inputs = tasks.map((task, index) => {
  const path = resolve(task.inputPath), loaded = loadHandoffInput(path);
  const methods = task.split === 'smoke' ? ['B'] : [['S', 'B', 'R'], ['B', 'R', 'S'], ['R', 'S', 'B']][index % 3]!;
  return { id: loaded.input.id, split: task.split, inputPath: path, inputHash: documentHash(readFileSync(path)),
   sources: loaded.sourceManifest.map(s => ({ id: s.id, path: s.path, sha256: s.rawSha256 })), methods };
 });
 if (new Set(inputs.map(i => i.id)).size !== inputs.length) throw Error('PLAN_DUPLICATE_TASK');
 const count = (split: string) => inputs.filter(i => i.split === split).length;
 const rootCount = inputs.reduce((n, i) => n + i.methods.length, 0);
 const payload = { version: 'handoff-plan-v1', model, inputs,
  versions: versionFiles.map(path => ({ path: resolve(path), sha256: documentHash(readFileSync(path)) })),
  rootLimits: { logical: 24, http: 24, tools: 120, dispatches: 8, seconds: 600, concurrency: 2 },
  budget: { calibration: 12, roots: rootCount, mainline: 12 + rootCount * 24, revisionReserve: 144,
   withRevision: 12 + rootCount * 24 + 144, prefix: 204 },
  suiteComplete: count('smoke') === 2 && count('development') === 6 && count('confirmation') === 12,
  authorization: 'not_bound', execution: 'not_run', missingUsagePolicy: 'stop_and_preserve_unknown',
  confirmationPolicy: 'freeze_candidate_before_confirmation', semanticScoring: 'artifact_bound_independent_review' };
 return { ...payload, planHash: documentHash(JSON.stringify(payload)) };
}
export function verifyHandoffPlan(plan: ReturnType<typeof createHandoffPlan>) {
 const { planHash, ...payload } = plan;
 if (documentHash(JSON.stringify(payload)) !== planHash) throw Error('PLAN_HASH_MISMATCH');
 for (const file of plan.versions) if (documentHash(readFileSync(file.path)) !== file.sha256) throw Error(`PLAN_VERSION_CHANGED:${file.path}`);
 for (const input of plan.inputs) {
  if (documentHash(readFileSync(input.inputPath)) !== input.inputHash) throw Error(`PLAN_INPUT_CHANGED:${input.id}`);
  for (const source of input.sources) if (documentHash(readFileSync(source.path)) !== source.sha256) throw Error(`PLAN_SOURCE_CHANGED:${input.id}/${source.id}`);
 }
 const rootCount = plan.inputs.reduce((n, i) => n + i.methods.length, 0);
 if (plan.budget.mainline !== 12 + rootCount * 24 || plan.budget.withRevision !== plan.budget.mainline + 144) throw Error('PLAN_BUDGET_MISMATCH');
 return { valid: true, planHash, authorization: plan.authorization, schoolRequests: 0 };
}
