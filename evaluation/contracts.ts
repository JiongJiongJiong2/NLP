import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

const nonempty = () => Type.String({ minLength: 1 });
export const TaskPackageSchema = Type.Object({
  id: Type.String({ pattern: '^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$' }),
  dataset: nonempty(), revision: nonempty(), domain: nonempty(), family: nonempty(),
  split: Type.Union([Type.Literal('history'), Type.Literal('dev'), Type.Literal('test')]),
  prompt: nonempty(),
  inputArtifacts: Type.Array(Type.Object({
    id: nonempty(), sha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
  }, { additionalProperties: false }), { maxItems: 2 }),
  environment: Type.Object({ kind: Type.Union([Type.Literal('local-text'), Type.Literal('quickjs-function')]), version: nonempty() }, { additionalProperties: false }),
  limits: Type.Object({
    logicalCalls: Type.Integer({ minimum: 1, maximum: 10000 }),
    wallTimeMs: Type.Integer({ minimum: 1, maximum: 2147483647 }),
  }, { additionalProperties: false }),
}, { additionalProperties: false });
export type TaskPackage = Static<typeof TaskPackageSchema>;

export const SystemOutputSchema = Type.Object({
  taskId: nonempty(), finalAnswer: Type.String(), artifactRefs: Type.Array(Type.String({ pattern: '^sha256:[a-f0-9]{64}$' }), { maxItems: 1 }),
  executionStatus: Type.Union([
    Type.Literal('completed'), Type.Literal('failed'), Type.Literal('timeout'), Type.Literal('budget_exhausted'),
  ]),
}, { additionalProperties: false });
export type SystemOutput = Static<typeof SystemOutputSchema>;

export interface Grade {
  taskId: string;
  passed: boolean;
  scorerVersion: string;
  evidenceRef: string;
  reason: string;
}

export function parseTaskPackages(value: unknown): TaskPackage[] {
  const schema = Type.Array(TaskPackageSchema, { minItems: 1 });
  if (!Value.Check(schema, value)) throw new Error('Invalid public task package list. Answers, metadata and unsupported artifacts are not allowed.');
  const ids = new Set<string>();
  const families = new Map<string, string>();
  for (const task of value) {
    if (task.environment.kind === 'local-text' && task.inputArtifacts.length) throw new Error('Invalid public task package: text artifacts are unsupported.');
    if (['__proto__', 'constructor', 'prototype'].includes(task.id)) throw new Error('Reserved task ID.');
    if (ids.has(task.id)) throw new Error(`Duplicate task ID: ${task.id}`);
    ids.add(task.id);
    const key = JSON.stringify([task.dataset, task.family]);
    if (families.has(key) && families.get(key) !== task.split) throw new Error(`Family ${task.family} crosses splits.`);
    families.set(key, task.split);
  }
  return structuredClone(value);
}

export function parseSystemOutput(value: unknown): SystemOutput {
  if (!Value.Check(SystemOutputSchema, value)) throw new Error('Invalid system output.');
  return structuredClone(value);
}
