import { Type } from '@sinclair/typebox';
import type { AgentDefinition } from '../../../core/contracts.js';

/** Resource ceilings for planning metadata, not task acceptance criteria. */
export const PLAN_LIMITS = Object.freeze({
  reason: 4000, objective: 2000, goalDescription: 2000, listItem: 1200,
  responsibility: 2000, stepPrompt: 4000, intentCharacters: 24000,
  goalId: 128, stepId: 64, goals: 16, requirements: 24, constraints: 24, steps: 4,
});
const stepIdPattern = '^[A-Za-z0-9][A-Za-z0-9_-]*$';
export interface RequestIntent {
  objective: string;
  constraints: string[];
  goals: { id: string; description: string; requirements: string[] }[];
  roles?: { agentId: string; responsibility: string }[];
}
export interface PlanStep {
  id: string; prompt: string; agentId: string; reason: string; dependsOn: string[];
  goalIds?: string[]; replaces?: string[];
}
export interface WorkPlan { intent?: RequestIntent; steps: PlanStep[]; finalAgentId: string; reason: string }
type TextListInput = string | string[];
export interface RequestIntentInput extends Omit<RequestIntent, 'constraints' | 'goals'> {
  constraints?: TextListInput;
  goals: { id: string; description: string; requirements?: TextListInput }[];
}
export interface WorkPlanInput extends Omit<WorkPlan, 'intent' | 'steps'> {
  intent?: RequestIntentInput;
  steps: (Omit<PlanStep, 'goalIds'> & { goalIds?: TextListInput })[];
}
function text(value: unknown, field: string, limit: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${field} must contain non-whitespace text`);
  const result = value.trim();
  if (result.length > limit) throw new Error(`${field} exceeds ${limit} characters; keep source details available through request_read`);
  return result;
}
function list(value: unknown, field: string, maximum: number, itemLimit: number): string[] {
  const values = value === undefined ? [] : typeof value === 'string' ? [value] : value;
  if (!Array.isArray(values)) throw new Error(`${field} must be text or an array of text`);
  if (values.length > maximum) throw new Error(`${field} allows at most ${maximum} entries`);
  return values.map((value, index) => text(value, `${field}[${index}]`, itemLimit));
}
function stepId(value: unknown, field: string): string {
  const result = text(value, field, PLAN_LIMITS.stepId);
  if (!new RegExp(stepIdPattern).test(result)) throw new Error(`${field} must start with a letter or digit and use letters, digits, underscores or hyphens`);
  return result;
}
function normalizeIntent(input: RequestIntentInput): RequestIntent {
  if (!input || typeof input !== 'object') throw new Error('intent must be an object');
  if (!Array.isArray(input.goals) || !input.goals.length || input.goals.length > PLAN_LIMITS.goals) throw new Error(`intent.goals requires 1 to ${PLAN_LIMITS.goals} goals`);
  const ids = new Set<string>();
  const goals = input.goals.map((goal, index) => {
    const field = `intent.goals[${index}]`;
    if (!goal || typeof goal !== 'object') throw new Error(`${field} must be an object`);
    // Goal IDs are logical labels, never file paths or execution IDs.
    const id = text(goal.id, `${field}.id`, PLAN_LIMITS.goalId);
    if (ids.has(id)) throw new Error(`${field}.id duplicates another goal after trimming`);
    ids.add(id);
    return { id, description: text(goal.description, `${field}.description`, PLAN_LIMITS.goalDescription), requirements: list(goal.requirements, `${field}.requirements`, PLAN_LIMITS.requirements, PLAN_LIMITS.listItem) };
  });
  if (input.roles !== undefined && (!Array.isArray(input.roles) || input.roles.length > 16)) throw new Error('intent.roles must be an array with at most 16 bindings');
  const intent: RequestIntent = {
    objective: text(input.objective, 'intent.objective', PLAN_LIMITS.objective),
    constraints: list(input.constraints, 'intent.constraints', PLAN_LIMITS.constraints, PLAN_LIMITS.listItem), goals,
    ...(input.roles ? { roles: input.roles.map((role, index) => {
      if (!role || typeof role !== 'object') throw new Error(`intent.roles[${index}] must be an object`);
      return { agentId: text(role.agentId, `intent.roles[${index}].agentId`, 80), responsibility: text(role.responsibility, `intent.roles[${index}].responsibility`, PLAN_LIMITS.responsibility) };
    }) } : {}),
  };
  if (JSON.stringify(intent).length > PLAN_LIMITS.intentCharacters) throw new Error(`intent exceeds ${PLAN_LIMITS.intentCharacters} characters; preserve exact source requirements through request_read`);
  return intent;
}

/** Normalize harmless input variants without dropping requirements or changing identities. */
export function normalizePlan(input: WorkPlanInput): WorkPlan {
  if (!input || typeof input !== 'object') throw new Error('Plan must be an object');
  if (!Array.isArray(input.steps) || input.steps.length > PLAN_LIMITS.steps) throw new Error(`Plan requires 0 to ${PLAN_LIMITS.steps} steps`);
  const intent = input.intent === undefined ? undefined : normalizeIntent(input.intent);
  return {
    ...(intent ? { intent } : {}),
    reason: text(input.reason, 'reason', PLAN_LIMITS.reason),
    finalAgentId: text(input.finalAgentId, 'finalAgentId', 80),
    steps: input.steps.map((step, index) => {
      const field = `steps[${index}]`;
      if (!step || typeof step !== 'object') throw new Error(`${field} must be an object`);
      if (!Array.isArray(step.dependsOn)) throw new Error(`${field}.dependsOn must be an array`);
      return {
        id: stepId(step.id, `${field}.id`), agentId: text(step.agentId, `${field}.agentId`, 80),
        prompt: text(step.prompt, `${field}.prompt`, intent ? PLAN_LIMITS.stepPrompt : 12000),
        reason: text(step.reason, `${field}.reason`, PLAN_LIMITS.reason),
        dependsOn: step.dependsOn.map((id, dependency) => stepId(id, `${field}.dependsOn[${dependency}]`)),
        ...(step.goalIds === undefined ? {} : { goalIds: list(step.goalIds, `${field}.goalIds`, PLAN_LIMITS.goals, PLAN_LIMITS.goalId) }),
        ...(step.replaces === undefined ? {} : { replaces: list(step.replaces, `${field}.replaces`, PLAN_LIMITS.steps, 200) }),
      };
    }),
  };
}
export function validateIntentRoles(intent: RequestIntent, agents: readonly AgentDefinition[]) {
  for (const [index, role] of (intent.roles ?? []).entries()) if (!agents.some(agent => agent.id === role.agentId)) throw new Error(`intent.roles[${index}].agentId refers to an unregistered agent: ${role.agentId}`);
}

const string = (limit: number, description?: string) => Type.String({ minLength: 1, maxLength: limit, pattern: '\\S', ...(description ? { description } : {}) });
const textList = (maximum: number, limit: number) => Type.Union([string(limit), Type.Array(string(limit), { maxItems: maximum })]);
const goalId = () => string(PLAN_LIMITS.goalId);
const executionId = () => Type.String({ minLength: 1, maxLength: PLAN_LIMITS.stepId, pattern: stepIdPattern });
export const boardPlanParameters = Type.Object({
  intent: Type.Optional(Type.Object({
    objective: string(PLAN_LIMITS.objective),
    constraints: Type.Optional(textList(PLAN_LIMITS.constraints, PLAN_LIMITS.listItem)),
    goals: Type.Array(Type.Object({
      id: string(PLAN_LIMITS.goalId, 'Unique logical label; uppercase, digits, underscores, spaces and Unicode are supported. References must match after trimming.'),
      description: string(PLAN_LIMITS.goalDescription),
      requirements: Type.Optional(textList(PLAN_LIMITS.requirements, PLAN_LIMITS.listItem)),
    }, { additionalProperties: false }), { minItems: 1, maxItems: PLAN_LIMITS.goals }),
    roles: Type.Optional(Type.Array(Type.Object({ agentId: string(80), responsibility: string(PLAN_LIMITS.responsibility) }, { additionalProperties: false }), { maxItems: 16 })),
  }, { additionalProperties: false })),
  steps: Type.Array(Type.Object({
    id: executionId(), agentId: string(80), prompt: string(PLAN_LIMITS.stepPrompt), reason: string(PLAN_LIMITS.reason),
    dependsOn: Type.Array(executionId(), { maxItems: PLAN_LIMITS.steps }),
    goalIds: Type.Optional(textList(PLAN_LIMITS.goals, PLAN_LIMITS.goalId)),
    replaces: Type.Optional(Type.Array(string(200), { maxItems: PLAN_LIMITS.steps })),
  }, { additionalProperties: false }), { maxItems: PLAN_LIMITS.steps }),
  finalAgentId: string(80), reason: string(PLAN_LIMITS.reason),
}, { additionalProperties: false });
