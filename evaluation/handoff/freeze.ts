import { writeFileSync } from 'node:fs';
import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
import { verifyHandoffPlan, type createHandoffPlan } from './plan.js';
export interface CandidateFreeze { version: 'handoff-candidate-freeze-v1'; planHash: string; frozenAt: string; hash: string }
export function freezeCandidate(plan: ReturnType<typeof createHandoffPlan>, outputPath: string): CandidateFreeze {
 verifyHandoffPlan(plan);
 if (!plan.suiteComplete) throw Error('FREEZE_INCOMPLETE_SUITE');
 const body = { version: 'handoff-candidate-freeze-v1' as const, planHash: plan.planHash, frozenAt: new Date().toISOString() };
 const record = { ...body, hash: documentHash(JSON.stringify(body)) };
 writeFileSync(outputPath, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' }); return record;
}
export function verifyCandidateFreeze(plan: ReturnType<typeof createHandoffPlan>, record: CandidateFreeze) {
 verifyHandoffPlan(plan);
 const { hash, ...body } = record;
 if (!plan.suiteComplete || body.version !== 'handoff-candidate-freeze-v1' || body.planHash !== plan.planHash ||
  !Number.isFinite(Date.parse(body.frozenAt)) || hash !== documentHash(JSON.stringify(body))) throw Error('FREEZE_BINDING_INVALID');
}
