import type { CollaborationStrategy, TaskResult } from '../../../core/contracts.js';
import { emptyUsage } from '../../../core/contracts.js';
import { validateOwnerPlan, type OwnerPlan } from './contracts.js';
import type { DocumentDelivery } from './delivery.js';
import type { EvidenceStore } from './evidence-store.js';
export interface RepairRequest { actor: 'researcher' | 'verifier'; questionIds: string[]; instruction: string; draft: string }
export interface HandoffState {
  request: string; constraints: string; sourceIndex: unknown;
  codeObservations?: unknown[]; plan?: OwnerPlan; finalProvenance?: { sourceIds: string[]; adoptedEvidence: unknown[] }; repairs: Map<string, RepairRequest>;
  delivery: DocumentDelivery; evidence: EvidenceStore;
}
/** Dispatch only: all planning, evidence and final prose must come from the runtime. */
export function handoffStrategy(method: 'S' | 'B' | 'R', state: HandoffState): CollaborationStrategy {
  return { id: `document-handoff-${method}`, run: async context => {
    const root = context.tasks[0];
    if (!root || context.tasks.length !== 1 || root.outputKind !== 'artifact') throw Error('HANDOFF_ONE_ARTIFACT_ROOT_REQUIRED');
    const started = performance.now();
    const actor = (id: string) => { const a = context.agents.find(a => a.id === id); if (!a) throw Error(`HANDOFF_ACTOR_MISSING:${id}`); return a; };
    const outcomes: { unitId: string; actor: string; status: string; error: string | null }[] = [];
    const run = async (suffix: string, role: string, payload: unknown) => { const result = await context.execute({ id: `${root.id}.${suffix}`, rootTaskId: root.id, agentId: role,
      prompt: JSON.stringify({ request: state.request, constraints: state.constraints, sources: state.sourceIndex, ...payload as object }) }, actor(role));
      outcomes.push({ unitId: result.taskId, actor: role, status: result.status, error: result.error ?? null });
      return result;
    };
    const failed = (error: string): TaskResult[] => [{ taskId: root.id, agentId: 'owner', status: 'failed', answer: '', error,
      elapsedMs: performance.now() - started, usage: emptyUsage() }];
    if (method !== 'S') {
      const intake = await run('intake', 'owner', { phase: 'intake' });
      if (intake.status !== 'success') return failed(intake.error ?? 'HANDOFF_INTAKE_FAILED');
      try { state.plan = validateOwnerPlan(JSON.parse(intake.answer)); }
      catch (e) { return failed(`HANDOFF_PLAN_INVALID:${(e as Error).message}`); }
      context.emit('member.bounty.handoff.plan_validated', { plan: state.plan }, { taskId: root.id });
      const worker = (role: 'researcher' | 'verifier') => run(`worker.${role}`, role, { phase: 'worker',
        assignment: state.plan!.assignments.find(a => a.actor === role), questions: state.plan!.questions,
        dependencyEvidence: state.plan!.dependency?.after === role ? state.evidence.project('full') : [] });
      if (state.plan.dependency) { await worker(state.plan.dependency.before); await worker(state.plan.dependency.after); }
      else await Promise.all([worker('researcher'), worker('verifier')]);
    }
    let draft = '';
    for (let pass = 0; pass < 2; pass++) {
      const unitId = `${root.id}.compose.${pass}`;
      if (method === 'B') state.evidence.importFull('owner');
      const projection = method === 'S' ? [] : state.evidence.project(method === 'B' ? 'full' : 'reference');
      context.emit('member.bounty.handoff.descriptor_injected', { utf8Bytes: Buffer.byteLength(JSON.stringify(projection)), packetCount: projection.length, mode: method === 'B' ? 'full' : method === 'R' ? 'reference' : 'none' }, { taskId: unitId, agentId: 'owner' });
      const result = await run(`compose.${pass}`, 'owner', { phase: 'compose', plan: state.plan ?? null, draft, unitOutcomes: outcomes,
        evidence: projection, allowRepair: method !== 'S' && pass === 0 });
      const receipt = state.delivery.completion(unitId);
      if (receipt && context.completeArtifact) return [context.completeArtifact(root.id, receipt)];
      const repair = state.repairs.get(unitId);
      if (!repair || method === 'S' || pass > 0 || result.status !== 'success') return failed(result.error ?? 'HANDOFF_NO_DELIVERY');
      if (repair.questionIds.some(q => !state.plan!.questions.some(p => p.id === q))) return failed('HANDOFF_REPAIR_UNKNOWN_QUESTION');
      draft = repair.draft;
      await run(`repair.${repair.actor}`, repair.actor, { phase: 'repair', assignment: repair, questions: state.plan!.questions });
    }
    return failed('HANDOFF_REPAIR_EXHAUSTED');
  } };
}
