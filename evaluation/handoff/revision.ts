import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { verifyHandoffPlan } from './plan.js';
import { runHandoffBatch, assertHandoffRuntime } from './batch.js';
import { forkHandoffRevision, BoundedRevisionGate } from './request-gate.js';
export async function runHandoffRevision(options: Omit<Parameters<typeof runHandoffBatch>[0], 'split' | 'sharedGate' | 'stageGate' | 'taskOffset' | 'taskLimit'> & {
 parentLedger: string; parentSeal: string; parentPlan: Parameters<typeof verifyHandoffPlan>[0]; taskIds: string[]; reason: string }) {
 const { planHash: parentHash, ...parentPayload } = options.parentPlan;
 if (documentHash(JSON.stringify(parentPayload)) !== parentHash) throw Error('REVISION_PARENT_PLAN_HASH');
 verifyHandoffPlan(options.plan); assertHandoffRuntime(options.plan, options.config);
 if (!options.taskIds.length || options.taskIds.length > 2 || new Set(options.taskIds).size !== options.taskIds.length ||
  options.taskIds.some(id => !options.plan.inputs.some(i => i.id === id && i.split === 'development'))) throw Error('REVISION_TASK_SCOPE');
 // Source/code changes are allowed; changing tasks or hidden references to improve scores is not.
 const identity = (plan: typeof options.plan) => plan.inputs.map(i => ({ id: i.id, split: i.split, inputHash: i.inputHash, sources: i.sources }));
 if (JSON.stringify(identity(options.parentPlan)) !== JSON.stringify(identity(options.plan))) throw Error('REVISION_TASKS_CHANGED');
 mkdirSync(options.directory, { recursive: true });
 const gate = forkHandoffRevision({ parentLedger: options.parentLedger, parentSeal: options.parentSeal,
  outputLedger: join(options.directory, 'requests.jsonl'), authorization: options.authorization, newPlanHash: options.plan.planHash, reason: options.reason });
 writeFileSync(join(options.directory, 'lineage.json'), JSON.stringify({ parentPlanHash: options.parentPlan.planHash, planHash: options.plan.planHash,
  taskIds: options.taskIds, reason: options.reason, requestLimit: 144 }, null, 2) + '\n', { flag: 'wx' });
 try { return await runHandoffBatch({ ...options, split: 'development', sharedGate: gate, stageGate: new BoundedRevisionGate(gate) }); }
 finally { gate.seal(join(options.directory, 'requests.seal.json')); }
}
