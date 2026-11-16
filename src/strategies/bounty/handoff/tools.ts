import type { AgentTool } from '@mariozechner/pi-agent-core';
import type { TSchema } from '@sinclair/typebox';
import type { ResourceAccount } from '../../../core/contracts.js';
import { parse } from '../text-evidence/contracts.js';
import { OwnerPlanSchema, validateOwnerPlan, PublishEvidenceSchema, ReadEvidenceSchema, RepairRequestSchema, SubmitDocumentsSchema } from './contracts.js';
import type { HandoffState } from './strategy.js';
import type { HandoffWorkUnits } from './work-units.js';

export function handoffTools(state: HandoffState, units: HandoffWorkUnits, actor: string, unitId: string,
  phase: 'intake' | 'worker' | 'repair' | 'compose', account: ResourceAccount, allowRepair: boolean,
  singleArtifacts?: string[], hasReadSource?: (actor: string, sourceId: string) => boolean): AgentTool[] {
  const tool = (name: string, parameters: TSchema, description: string, operation: (input: any, signal?: AbortSignal) => unknown): AgentTool => ({
    name, label: name, description, parameters,
    execute: async (_callId, input, signal) => {
      signal?.throwIfAborted();
      if (units.completion(unitId) || state.delivery.completion(unitId)) throw Error('HANDOFF_UNIT_TERMINATED');
      const args = parse(parameters, input);
      if (name !== 'read_evidence') account.consumeTool();
      const result = operation(args, signal);
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} };
    }
  });
  if (phase === 'intake') return [tool('submit_owner_plan', OwnerPlanSchema,
    'Submit the single Owner intake plan. Both workers need substantive assignments. Invalid fields return errors; correct them within this same intake budget. Successful submission ends intake.', args => {
      if (actor !== 'owner') throw Error('HANDOFF_OWNER_REQUIRED');
      const plan = validateOwnerPlan(args);
      units.issue(unitId, actor, 'plan_validated', plan);
      state.plan = plan;
      return { accepted: true };
    })];
  if (phase === 'worker' || phase === 'repair') return [tool('publish_evidence', PublishEvidenceSchema,
    'Publish complete evidence claims and short directory summaries. Use sourceIds from sources actually read; preserve conflicts and unresolved issues. Ends this work unit without another response.', args => {
      if (actor !== 'researcher' && actor !== 'verifier') throw Error('HANDOFF_WORKER_REQUIRED');
      const assigned = phase === 'repair' ? [...state.repairs.values()].find(r => r.actor === actor)?.questionIds : state.plan?.assignments.find(a => a.actor === actor)?.questionIds;
      if (!assigned || args.claims.some((claim: { questionId: string }) => !assigned.includes(claim.questionId)) ||
        assigned.some(questionId => !args.claims.some((claim: { questionId: string }) => claim.questionId === questionId))) throw Error('HANDOFF_PACKET_ASSIGNMENT_COVERAGE');
      if (!hasReadSource || args.claims.some((c: { sourceIds: string[] }) => c.sourceIds.some(id => !hasReadSource(actor, id)))) throw Error('HANDOFF_SOURCE_NOT_READ');
      const published = state.evidence.publish({ rootTaskId: state.evidence.rootTaskId, workUnitId: unitId, actor,
        revision: 1, claims: args.claims, unresolved: args.unresolved });
      units.issue(unitId, actor, 'evidence_published', published);
      return published;
    })];
  if (actor !== 'owner') throw Error('HANDOFF_OWNER_REQUIRED');
  const result = [tool('read_evidence', ReadEvidenceSchema,
    'Read exact claim bodies by rootTaskId, evidenceId, revision, hash and claimId. Batch multiple references in refs.', args =>
      args.refs.map((ref: any) => { account.consumeTool(); return state.evidence.read(actor, ref); })),
    tool('submit_documents', SubmitDocumentsSchema,
      'Submit final files with filename and body, sourceIds actually read and adoptedEvidence refs actually seen. Both arrays are required; at least one provenance item is required. Supply all final prose once. Only structural checks are performed; never claim semantic acceptance. Successful submission ends the unit.', (args, signal) => {
        if (!args.sourceIds.length && !args.adoptedEvidence.length) throw Error('HANDOFF_FINAL_PROVENANCE_REQUIRED');
        if ((args.sourceIds ?? []).some((id: string) => !hasReadSource?.(actor, id))) throw Error('HANDOFF_FINAL_SOURCE_NOT_READ');
        if ((args.adoptedEvidence ?? []).some((ref: import('./evidence-store.js').EvidenceRef) => !state.evidence.hasSeen(actor, ref))) throw Error('HANDOFF_FINAL_EVIDENCE_NOT_SEEN');
        const receipt = state.delivery.submit(unitId, actor, args.files, state.plan?.artifacts ?? singleArtifacts ?? args.files.map((file: { filename: string }) => file.filename), signal);
        state.finalProvenance = { sourceIds: [...args.sourceIds], adoptedEvidence: structuredClone(args.adoptedEvidence) };
        return { committed: true, receiptId: receipt.id, artifactHash: receipt.artifactHash };
      })];
  if (allowRepair) result.push(tool('request_repair', RepairRequestSchema,
    'Request the only targeted repair for a concrete missing or conflicting issue. Preserve your draft. Ends this Owner unit before the worker is scheduled.', args => {
      if (state.repairs.size || !state.plan || args.questionIds.some((id: string) => !state.plan!.questions.some(q => q.id === id))) throw Error('HANDOFF_REPAIR_SCOPE_OR_LIMIT');
      state.repairs.set(unitId, structuredClone(args));
      units.issue(unitId, actor, 'repair_requested', args);
      return { requested: true, actor: args.actor };
    }));
  return result;
}
