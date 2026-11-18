import type { Scenario } from '../../../scenarios/contracts.js';
import type { TeacherRequirement } from './requirements.js';

/** Controlled input defect, never a model answer or a test implementation. */
export const HANDOFF_FIXTURE = Object.freeze({ path: 'src/range-total.mjs', content:
  'export function rangeTotal(values, start, end) {\n  return values.slice(start, end + 1).reduce((sum, value) => sum + value, 0);\n}\n' });
export const HANDOFF_PACK_ID = 'bounded-development-handoff';
export const HANDOFF_REQUIREMENTS: readonly TeacherRequirement[] = [
  { id: 'private-qa-repair-retest', description: 'Observe dev publish A, QA privately import A and execute its own unchanged test with failure, return revise; dev repairs and publishes B in the same order; same QA privately imports and passes that same test on B, accepts; dev queues exact B after peer review. This checks protocol evidence, not general task correctness.' },
];
export function handoffScenario(): Scenario {
  return { id: 'software', title: 'Bounded development handoff; synthetic fixture; no Mid_Test score',
    agents: ['lead', 'dev', 'qa', 'release'].map(id => ({ id, capabilities: [id], systemPrompt:
      `You are ${id} in a controlled ordinary software development task. Work through your actual tools and the production review/queue protocol. Never fabricate observations. The fixture is a synthetic preexisting input, not a teacher task. Only dev initially has the fixture. QA must author and execute its own tests on imported exact versions, return revise on failure, and never edit the production source. Dev alone repairs its own source. No host prepares tests or fixes. Use collaboration publication/import and git delivery with actual peer review.` })),
    stages: [{ id: 'task-1', title: 'Repair a range sum through a real QA handoff', prompt:
      'The preexisting synthetic vA implementation is privately available to dev at src/range-total.mjs. Required API: rangeTotal(values,start,end) sums finite numeric array entries in half-open [start,end), with valid integer indices 0<=start<=end<=length; empty intervals return zero. Use exactly one development order with owner dev and reviewer qa, plus the standard release documentation, final QA evidence, and final lead summary orders in the normal four-role dependency DAG. Dev publishes preexisting A unchanged before any fix. QA imports exact A to src/range-total.mjs, writes its own tests at qa/range-total.test.mjs, executes them using sandbox_exec argv ["node","qa/range-total.test.mjs"] or ["node","--test","qa/range-total.test.mjs"] from the workspace root (equivalent relative script paths and cwd are allowed), preserves identical argv and cwd for retest, and returns revise on observed failure without editing production source. Dev repairs its private source and publishes B in that same work order. The same QA imports exact B and executes the same unmodified test command and test contents on a review turn; accepts only after success. Dev queues precisely peer-reviewed B. Preserve actual receipt IDs, imports, versions and review decisions. Deliver setup/usage notes. This single-task controlled development exercise is not original Mid_Test and has no benchmark correctness score.' }] };
}
