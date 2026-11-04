import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

export const OwnerDecisionSchema = Type.Object({
  action: Type.Union(['continue', 'request_help', 'finish', 'stop'].map((value) => Type.Literal(value))),
  reason: Type.String({ minLength: 1, maxLength: 1200 }),
  helpAssessment: Type.String({ minLength: 1, maxLength: 1600 }),
  description: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
}, { additionalProperties: false });
export type OwnerDecision = Static<typeof OwnerDecisionSchema>;
export const BidDecisionSchema = Type.Object({
  action: Type.Union([Type.Literal('bid'), Type.Literal('decline')]),
  reason: Type.String({ minLength: 1, maxLength: 1200 }),
  plan: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
}, { additionalProperties: false });
export const IntegrationSchema = Type.Object({
  action: Type.Union([Type.Literal('integrate'), Type.Literal('reject')]),
  reason: Type.String({ minLength: 1, maxLength: 1200 }),
}, { additionalProperties: false });
export const OfferSchema = Type.Object({
  action: Type.Union([Type.Literal('offer'), Type.Literal('decline')]),
  reason: Type.String({ minLength: 1, maxLength: 1200 }),
  plan: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
}, { additionalProperties: false });

export function parseDecision<S extends import('@sinclair/typebox').TSchema>(schema: S, answer: string): Static<S> {
  const text = answer.trim().replace(/^```(?:json)?\s*\n?/i, '').replace(/\n?```$/, '');
  const parsed: unknown = JSON.parse(text);
  if (!Value.Check(schema, parsed)) throw new Error('Decision does not match its public schema.');
  const fields = parsed as { action?: string; description?: string; plan?: string };
  if (fields.action === 'request_help' && !fields.description) throw new Error('Help requires a concrete description.');
  if (['bid', 'offer'].includes(fields.action ?? '') && !fields.plan) throw new Error('Bid or offer requires a plan.');
  return parsed as Static<S>;
}
