import test from 'node:test';
import assert from 'node:assert/strict';
import { validateOwnerPlan } from '../src/strategies/bounty/handoff/contracts.js';
const plan = () => ({ understanding: 'Compare the supplied versions', questions: [{ id: 'q1', question: 'What changed?' }, { id: 'q2', question: 'Which exceptions apply?' }],
 assignments: [{ actor: 'researcher', questionIds: ['q1'], instruction: 'Read the versions' }, { actor: 'verifier', questionIds: ['q2'], instruction: 'Check exceptions independently' }],
 dependency: null, artifacts: ['report.md'], constraints: ['Keep uncertainty explicit'] });
test('one intake plan carries complete work allocation and bounded dependency', () => {
 assert.deepEqual(validateOwnerPlan(plan()), plan());
 for (const mutate of [
  (p: any) => p.assignments[1].actor = 'researcher',
  (p: any) => p.assignments[1].questionIds = ['unknown'],
  (p: any) => p.questions.push({ id: 'q3', question: 'Unassigned' }),
  (p: any) => p.questions[1].id = 'q1',
  (p: any) => p.dependency = { before: 'researcher', after: 'researcher' },
  (p: any) => p.artifacts = ['../escape.md'],
  (p: any) => p.hiddenAnswer = 'forbidden field'
 ]) { const p = plan(); mutate(p); assert.throws(() => validateOwnerPlan(p)); }
});

test('document tool arguments reject ambiguous markdown and model supplied authority', async () => {
 const { parse } = await import('../src/strategies/bounty/text-evidence/contracts.js');
 const { SubmitDocumentsSchema, PublishEvidenceSchema } = await import('../src/strategies/bounty/handoff/contracts.js');
 assert.deepEqual(parse(SubmitDocumentsSchema, { sourceIds: ['source1'], adoptedEvidence: [], files: [{ filename: 'report.md', body: '# Model text' }] }), { sourceIds: ['source1'], adoptedEvidence: [], files: [{ filename: 'report.md', body: '# Model text' }] });
 assert.throws(() => parse(SubmitDocumentsSchema, { files: [{ filename: 'report.md', markdown: '# ambiguous' }] }));
 assert.throws(() => parse(SubmitDocumentsSchema, { files: [{ filename: 'report.md', body: 'x' }], publicPassed: true }));
 assert.throws(() => parse(PublishEvidenceSchema, { claims: [], unresolved: [], hash: 'model-chosen' }));
});
