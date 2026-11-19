import { Type } from '@sinclair/typebox';
import { canonical, str } from '../text-evidence/contracts.js';
import { PlanSchema, type Plan } from '../performance-pipeline/contracts.js';

export const CounterplanSchema = Type.Object({
  reason: str(2000),
  plan: PlanSchema,
}, { additionalProperties: false });

export const ConfirmationSchema = Type.Object({
  reason: str(1000),
  choice: Type.Union([Type.Literal('accept'), Type.Literal('retain'), Type.Literal('replace')]),
  plan: Type.Optional(PlanSchema),
}, { additionalProperties: false });

export const ReviewSchema = Type.Object({
  issue: Type.Boolean(),
  finding: str(2000),
  method: str(2000),
}, { additionalProperties: false });

export function assignmentChanged(before: Plan, after: Plan): boolean {
  const work = (plan: Plan) => {
    const scope = (node: Plan['nodes'][number]) => canonical([node.actor, [...node.targetIds].sort()]);
    const byId = new Map(plan.nodes.map(node => [node.id, scope(node)]));
    return canonical(plan.nodes.map(node => canonical([
      scope(node), node.dependsOn.map(id => byId.get(id)).sort(),
    ])).sort());
  };
  return work(before) !== work(after);
}
