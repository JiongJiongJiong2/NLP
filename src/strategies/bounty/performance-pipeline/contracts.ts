import { Type, type Static } from '@sinclair/typebox';
import { ReferenceSchema, id, str } from '../text-evidence/contracts.js';
const object = <T extends Record<string, import('@sinclair/typebox').TSchema>>(properties: T) => Type.Object(properties, { additionalProperties: false });
export const actors = ['owner', 'researcher', 'verifier'] as const;
export type Actor = typeof actors[number];
export type Method = 'S' | 'E3-fixed' | 'E3-DAG' | 'E2' | 'E3-serial';
export interface EvidenceTask {
  id: string; prompt: string; targets: { id: string; question: string; requiredFields?: string[] }[];
  deliveryFormat?: 'structured-memo-v1';
  decisionRules: string; family: string; structure: 'easy' | 'wide' | 'dependent';
}
export const FixedPlanSchema = object({ targetIds: Type.Array(id, { minItems: 1, maxItems: 8, uniqueItems: true }), scopeNote: str(2000) });
export const PlanSchema = object({ nodes: Type.Array(object({
  id, actor: Type.Union(actors.map(a => Type.Literal(a))), targetIds: Type.Array(id, { minItems: 1, maxItems: 8, uniqueItems: true }),
  instruction: str(2000), dependsOn: Type.Array(id, { maxItems: 5, uniqueItems: true }), estimate: Type.Integer({ minimum: 1, maximum: 100 }),
}), { minItems: 2, maxItems: 6 }) });
export type Plan = Static<typeof PlanSchema>;
export const ClaimSchema = object({ targetId: id, verdict: Type.Union(['supported', 'refuted', 'insufficient'].map(x => Type.Literal(x))),
  explanation: str(2400), findings: Type.Optional(Type.Record(Type.String({ minLength: 1, maxLength: 80 }), str(500))), citations: Type.Array(ReferenceSchema, { maxItems: 12 }) });
export const PacketSchema = object({ claims: Type.Array(ClaimSchema, { minItems: 1, maxItems: 8 }), unresolved: Type.Array(str(500), { maxItems: 8 }) });
export type PacketInput = Static<typeof PacketSchema>;
export interface Packet extends PacketInput { rootId: string; unitId: string; actor: Actor; revision: number; hash: string }
export const FinalSchema = object({ taskId: id, claims: Type.Array(ClaimSchema, { minItems: 1, maxItems: 8 }), markdown: str(16000) });
export const TriageSchema = object({ repair: Type.Boolean(), actor: Type.Union(actors.map(a => Type.Literal(a))), targetIds: Type.Array(id, { maxItems: 8, uniqueItems: true }), instruction: str(2000) });
export type Final = Static<typeof FinalSchema>;

export function validatePlan(plan: Plan, task: EvidenceTask): Plan {
  const nodes = new Map(plan.nodes.map(n => [n.id, n]));
  if (nodes.size !== plan.nodes.length) throw Error('PLAN_DUPLICATE_ID');
  const targets = new Set(task.targets.map(t => t.id));
  for (const n of plan.nodes) {
    if (n.targetIds.some(t => !targets.has(t)) || n.dependsOn.some(d => !nodes.has(d))) throw Error('PLAN_UNKNOWN_REFERENCE');
  }
  const visiting = new Set<string>(), visited = new Set<string>();
  function visit(id: string): number {
    if (visiting.has(id)) throw Error('PLAN_CYCLE');
    visiting.add(id);
    const depth = 1 + Math.max(0, ...nodes.get(id)!.dependsOn.map(visit));
    visiting.delete(id); visited.add(id);
    if (depth > 2) throw Error('PLAN_DEPTH');
    return depth;
  }
  for (const n of nodes.values()) visit(n.id);
  if (task.targets.some(t => !plan.nodes.some(n => n.targetIds.includes(t.id)))) throw Error('PLAN_TARGET_COVERAGE');
  if (!['researcher', 'verifier'].every(a => plan.nodes.some(n => n.actor === a))) throw Error('PLAN_WORKER_COVERAGE');
  return structuredClone(plan);
}
