import assert from 'node:assert/strict';
import test from 'node:test';
import { type Plan, type WorkOrder } from '../src/strategies/jionglehe/protocol.js';
import { parseReplan } from '../src/strategies/jionglehe/v2/graph.js';
import { parseV2ReviewReply, parseV2WorkReply } from '../src/strategies/jionglehe/v2/protocol.js';

const agents = ['lead', 'dev', 'qa', 'release'];
const progress = { summary: 'Checked the current work', evidence: ['work/result.md'] };

function workOrder(owner: string, index: number): WorkOrder {
  return {
    id: owner, owner, reviewer: agents[(index + 1) % agents.length]!,
    goal: 'Complete the assigned work', acceptance: 'The assigned checks pass',
    dependsOn: index === 0 ? [] : [agents[index - 1]!],
  };
}

function original(): WorkOrder[] { return agents.map(workOrder); }
function fenced(value: unknown): string { return ['```json', JSON.stringify(value), '```'].join('\r\n'); }
function replacement(orders: WorkOrder[]): Plan { return { summary: 'Adjust unfinished work', orders }; }

test('v2 preserves v1 actions and supports automatic help, replan and context requests', () => {
  const replies = [
    { ...progress, action: 'continue' },
    { ...progress, action: 'done', lesson: 'Check dependencies first' },
    { ...progress, action: 'human', question: 'Which acceptance case is required?' },
    { ...progress, action: 'help', to: 'qa', question: 'Check this boundary case' },
    { ...progress, action: 'help', to: 'auto', question: 'Which role can clarify the acceptance case?' },
    { ...progress, action: 'replan', reason: 'An unmet prerequisite blocks the current plan' },
    { ...progress, action: 'context', query: 'booking timezone validation' },
  ];
  for (const reply of replies) assert.deepEqual(parseV2WorkReply(fenced(reply), agents), reply);
});

test('v2 work replies reject unknown fields and roles and enforce bounded fields', () => {
  const invalid = [
    { ...progress, action: 'help', to: 'toString', question: 'Help' },
    { ...progress, action: 'help', to: 'auto', question: 'Help', reason: 'unexpected' },
    { ...progress, action: 'replan' },
    { ...progress, action: 'replan', reason: '   ' },
    { ...progress, action: 'replan', reason: 'a'.repeat(4001) },
    { ...progress, action: 'replan', reason: 'Change scope', summary: 'a'.repeat(4001) },
    { ...progress, action: 'replan', reason: 'Change scope', evidence: ['x', 'x'] },
    { ...progress, action: 'replan', reason: 'Change scope', evidence: ['a'.repeat(301)] },
    { ...progress, action: 'replan', reason: 'Change scope', evidence: Array.from({ length: 9 }, (_, i) => String(i)) },
    { ...progress, action: 'replan', reason: 'Change scope', orders: [] },
    { ...progress, action: 'context', query: '' },
    { ...progress, action: 'context', query: 'a'.repeat(1001) },
    { ...progress, action: 'context', query: 'Find the relevant file', path: '/outside' },
    { ...progress, action: 'done', evidence: [] },
  ];
  for (const reply of invalid) assert.throws(() => parseV2WorkReply(JSON.stringify(reply), agents));
  assert.throws(() => parseV2WorkReply(JSON.stringify({ ...progress, action: 'help', to: 'auto', question: 'Help' }), []));
});

test('v2 reviews default to no assessments and validate explicit helper feedback', () => {
  assert.deepEqual(parseV2ReviewReply('{"verdict":"accept","reason":"Checks pass"}', agents), {
    verdict: 'accept', reason: 'Checks pass', helpAssessments: [],
  });
  const review = {
    verdict: 'revise', reason: 'One acceptance case fails',
    helpAssessments: [
      { helper: 'dev', outcome: 'useful', reason: 'Located the failing prerequisite' },
      { helper: 'qa', outcome: 'unhelpful', reason: 'Advice did not address the acceptance case' },
    ],
  };
  assert.deepEqual(parseV2ReviewReply(fenced(review), agents), review);
});

test('v2 reviews reject duplicate helpers, unknown roles and malformed assessments', () => {
  const assessment = { helper: 'dev', outcome: 'useful', reason: 'Found a failing check' };
  const base = { verdict: 'accept', reason: 'Checks pass' };
  for (const helpAssessments of [
    null, {}, [assessment, assessment], [{ ...assessment, helper: 'auto' }],
    [{ ...assessment, helper: 'constructor' }], [{ ...assessment, outcome: 'neutral' }],
    [{ ...assessment, reason: '' }], [{ ...assessment, reason: 'a'.repeat(4001) }],
    [{ ...assessment, unknown: true }], [{ helper: 'dev', reason: 'Missing outcome' }],
  ]) assert.throws(() => parseV2ReviewReply(JSON.stringify({ ...base, helpAssessments }), agents));
  assert.throws(() => parseV2ReviewReply(JSON.stringify({ ...base, verdict: 'approve' }), agents));
  assert.throws(() => parseV2ReviewReply(JSON.stringify({ ...base, surprise: true }), agents));
});

test('v2 parsers require one bounded JSON object and reject prototype keys at every level', () => {
  const work = JSON.stringify({ ...progress, action: 'replan', reason: 'Adjust scope' });
  const review = JSON.stringify({ verdict: 'accept', reason: 'Checks pass', helpAssessments: [{ helper: 'dev', outcome: 'useful', reason: 'Helped' }] });
  const injection = '"__proto__":{"polluted":true},';
  assert.throws(() => parseV2WorkReply(work.replace('{', '{' + injection), agents), /unexpected field/i);
  assert.throws(() => parseV2ReviewReply(review.replace('{', '{' + injection), agents), /unexpected field/i);
  assert.throws(() => parseV2ReviewReply(review.replace('"helper":', injection + '"helper":'), agents), /unexpected field/i);
  for (const parse of [parseV2WorkReply, parseV2ReviewReply]) {
    for (const text of ['null', '[]', '{}{}', '{', 'Explanation\n' + work, fenced(JSON.parse(work)) + '\nExplanation']) {
      assert.throws(() => parse(text, agents));
    }
    assert.throws(() => parse(' '.repeat(32000) + '{}', agents), /32000/);
    const marker = 'PRIVATE_RESPONSE_BODY';
    assert.throws(() => parse('{"summary":' + marker + '}', agents),
      (error: unknown) => error instanceof Error && !error.message.includes(marker));
  }
});

test('replanning replaces unfinished work and preserves accepted orders without mutating inputs', () => {
  const orders = original();
  const accepted = orders.slice(0, 2);
  const pending = orders.slice(2);
  const snapshot = structuredClone({ accepted, pending });
  const proposed = replacement(pending.map(order => ({ ...order, goal: 'Meet the revised acceptance case' })));
  assert.deepEqual(parseReplan(fenced(proposed), agents, accepted, pending), proposed);
  assert.deepEqual({ accepted, pending }, snapshot);
});

test('replanning allows new tasks, removed pending IDs, owner reassignment and forward dependencies', () => {
  const orders = original();
  const accepted = orders.slice(0, 1);
  const pending = orders.slice(1);
  const dev = { ...pending[0]!, dependsOn: ['clarify'] };
  const reassigned = { ...pending[1]!, owner: 'dev', reviewer: 'release', dependsOn: ['dev'] };
  const release = { ...pending[2]!, id: 'publish', dependsOn: ['qa', 'clarify'] };
  const clarify = { ...pending[1]!, id: 'clarify', dependsOn: ['lead'] };
  const proposed = replacement([dev, reassigned, release, clarify]);
  assert.deepEqual(parseReplan(JSON.stringify(proposed), agents, accepted, pending), proposed);
});

test('replanning can replace the single remaining order while retaining completed role coverage', () => {
  const orders = original();
  const proposed = replacement([{ ...orders[3]!, id: 'final-check' }]);
  assert.deepEqual(parseReplan(JSON.stringify(proposed), agents, orders.slice(0, 3), orders.slice(3)), proposed);
});

test('replanning rejects accepted IDs, missing dependencies, cycles and dropped role coverage', () => {
  const orders = original();
  const accepted = orders.slice(0, 1);
  const pending = orders.slice(1);
  const invalid: Array<(orders: WorkOrder[]) => void> = [
    replacementOrders => { replacementOrders.push({ ...accepted[0]!, goal: 'Rewrite completed work' }); },
    replacementOrders => { replacementOrders[0]!.id = 'lead'; },
    replacementOrders => { replacementOrders[0]!.dependsOn = ['unknown']; },
    replacementOrders => { replacementOrders[0]!.dependsOn = ['future-work']; },
    replacementOrders => { replacementOrders[0]!.dependsOn = ['release']; },
    replacementOrders => { replacementOrders[0]!.dependsOn = ['dev']; },
    replacementOrders => { replacementOrders[1]!.id = 'new-qa'; }, // release still refers to removed qa
    replacementOrders => { replacementOrders[1]!.owner = 'dev'; replacementOrders[1]!.reviewer = 'release'; },
    replacementOrders => { replacementOrders[0]!.reviewer = 'dev'; },
    replacementOrders => { replacementOrders[0]!.owner = 'stranger'; },
  ];
  for (const mutate of invalid) {
    const proposed = structuredClone(pending);
    mutate(proposed);
    assert.throws(() => parseReplan(JSON.stringify(replacement(proposed)), agents, accepted, pending));
  }
});

test('replanning rejects invalid current graphs, empty work and more than eight combined orders', () => {
  const orders = original();
  const proposed = replacement(orders.slice(1));
  assert.throws(() => parseReplan(JSON.stringify(proposed), agents, orders, []), /pending/i);
  assert.throws(() => parseReplan(JSON.stringify(replacement([])), agents, orders.slice(0, 1), orders.slice(1)));
  assert.throws(() => parseReplan(JSON.stringify(proposed), agents, [orders[0]!, orders[0]!], orders.slice(1)), /unique/i);
  assert.throws(() => parseReplan(JSON.stringify(proposed), agents, [orders[0]!], [orders[1]!, orders[3]!]));
  const tooMany = [...orders.slice(1), ...Array.from({ length: 5 }, (_, index) => ({ ...orders[1]!, id: `extra-${index}` }))];
  assert.throws(() => parseReplan(JSON.stringify(replacement(tooMany)), agents, orders.slice(0, 1), orders.slice(1)), /8/);
});

test('replanning rejects extra fields, prototype keys, malformed objects and oversized replies', () => {
  const orders = original();
  const accepted = orders.slice(0, 1);
  const pending = orders.slice(1);
  const proposed = replacement(pending);
  const source = JSON.stringify(proposed);
  for (const text of [
    JSON.stringify({ ...proposed, explanation: 'extra' }),
    source.replace('{', '{"__proto__":{},'),
    source.replace('"owner":', '"constructor":{},"owner":'),
    'null', '[]', '{}{}', '{}', source + '\nexplanation', ' '.repeat(32000) + source,
  ]) assert.throws(() => parseReplan(text, agents, accepted, pending));
});
