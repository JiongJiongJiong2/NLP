import { readFileSync } from 'node:fs';
import { Type } from '@sinclair/typebox';
import { parse, id, str } from '../../src/strategies/bounty/text-evidence/contracts.js';
import { CorpusStore } from '../../src/strategies/bounty/text-evidence/corpus.js';
import type { EvidenceTask } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
const TaskSchema = Type.Object({ deliveryFormat: Type.Optional(Type.Literal('structured-memo-v1')), id, prompt: str(12000), decisionRules: str(6000), family: id,
  structure: Type.Union(['easy', 'wide', 'dependent'].map(s => Type.Literal(s))),
  targets: Type.Array(Type.Object({ id, question: str(3000), requiredFields: Type.Optional(Type.Array(id, { minItems: 1, maxItems: 12, uniqueItems: true })) }, { additionalProperties: false }), { minItems: 1, maxItems: 8 }),
}, { additionalProperties: false });
/** Public task/corpus only. No scorer, rubric, or gold path loading. */
export function loadPublic(taskPath: string, corpusPath: string) {
  const task = parse(TaskSchema, JSON.parse(readFileSync(taskPath, 'utf8'))) as EvidenceTask;
  if (new Set(task.targets.map(t => t.id)).size !== task.targets.length) throw Error('PUBLIC_DUPLICATE_TARGET');
  return { task, corpus: new CorpusStore(JSON.parse(readFileSync(corpusPath, 'utf8'))) };
}
