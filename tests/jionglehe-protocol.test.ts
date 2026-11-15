import assert from 'node:assert/strict';
import test from 'node:test';
import { parseHelpReply, parsePlan, parseReviewReply, parseWorkReply, type Plan, type WorkOrder } from '../src/strategies/jionglehe/protocol.js';

const agents = ['lead', 'dev', 'qa', 'release'];
function examplePlan(): Plan {
  return {
    summary: 'Ship a tested booking form',
    orders: agents.map((owner, index) => ({
      id: owner, owner, reviewer: agents[(index + 1) % agents.length]!,
      goal: 'Deliver and document the assigned change', acceptance: 'Booking checks pass',
      dependsOn: index === 0 ? [] : [agents[index - 1]!],
    })),
  };
}

test('the protocol preserves forward dependencies, literal IDs and only accepts complete JSON replies', () => {
  const plan = examplePlan();
  plan.orders[0]!.id = 'constructor';
  plan.orders[1]!.dependsOn = ['constructor'];
  plan.orders.reverse();
  const fenced = ['```json', JSON.stringify(plan), '```'].join('\r\n');
  assert.deepEqual(parsePlan(fenced, agents), plan);
  for (const malformed of [fenced + '\nexplanation', 'My plan:\n' + fenced, '{}{}', '{', 'null', '[{}]']) {
    assert.throws(() => parsePlan(malformed, agents));
  }
});

test('invalid delegation and prerequisite graphs are rejected before any work is scheduled', () => {
  const invalid: Array<(orders: WorkOrder[]) => void> = [
    orders => { orders.pop(); },
    orders => { orders[1]!.owner = 'release'; }, // dev no longer owns work
    orders => { orders[1]!.owner = 'stranger'; },
    orders => { orders[0]!.reviewer = 'stranger'; },
    orders => { orders[0]!.reviewer = 'lead'; },
    orders => { orders[3]!.id = 'qa'; },
    orders => { orders[3]!.id = '../qa'; },
    orders => { orders[0]!.dependsOn = ['toString']; },
    orders => { orders[0]!.dependsOn = ['lead']; },
    orders => { orders[0]!.dependsOn = ['release']; },
  ];
  for (const mutate of invalid) {
    const plan = examplePlan();
    mutate(plan.orders);
    assert.throws(() => parsePlan(JSON.stringify(plan), agents));
  }
});

test('untrusted keys are rejected at both levels without exposing arbitrary content in errors', () => {
  const injected = '"__proto__":{"polluted":true},';
  const source = JSON.stringify(examplePlan());
  assert.throws(() => parsePlan(source.replace('{', '{' + injected), agents), /unexpected field/i);
  assert.throws(() => parsePlan(source.replace('"owner":', injected + '"owner":'), agents), /unexpected field/i);
  assert.throws(() => parseHelpReply('{"advice":"x","constructor":"overwrite"}'), /unexpected field/i);
  const marker = 'PRIVATE_RESPONSE_BODY';
  assert.throws(() => parseHelpReply('{"advice":' + marker + '}'),
    (err: unknown) => err instanceof Error && !err.message.includes(marker));
  assert.throws(() => parseHelpReply(' '.repeat(32000) + '{"advice":"ok"}'), /32000/);
});

test('work replies enforce action-specific requirements and bounded evidence', () => {
  const progress = { summary: 'Observed the booking state', evidence: [] as string[] };
  const actions = [
    { ...progress, action: 'continue' }, { ...progress, action: 'human', question: 'Which timezone?' },
    { ...progress, action: 'help', to: 'qa', question: 'Does the second booking conflict?' },
    { ...progress, action: 'done', evidence: ['test/result.md'], lesson: 'Check both adjacent intervals.' },
  ];
  for (const action of actions) assert.deepEqual(parseWorkReply(JSON.stringify(action), agents), action);
  for (const invalid of [
    { ...progress, action: 'done' },
    { ...progress, action: 'continue', to: 'qa' },
    { ...progress, action: 'help', question: 'Check' },
    { ...progress, action: 'help', to: 'toString', question: 'Check' },
    { ...progress, action: 'human', question: '   ' },
    { ...progress, action: 'continue', evidence: ['out', 'out'] },
    { ...progress, action: 'continue', evidence: ['a'.repeat(301)] },
    { ...progress, action: 'continue', evidence: Array.from({ length: 9 }, (_, i) => String(i)) },
    { ...progress, action: 'done', evidence: ['out'], lesson: 'a'.repeat(2001) },
  ]) assert.throws(() => parseWorkReply(JSON.stringify(invalid), agents));
});

test('help and review messages carry text and an explicit review verdict', () => {
  assert.deepEqual(parseHelpReply('{"advice":"Try a boundary case"}'), { advice: 'Try a boundary case' });
  assert.deepEqual(parseReviewReply('{"verdict":"revise","reason":"Conflicting booking accepted"}'), {
    verdict: 'revise', reason: 'Conflicting booking accepted',
  });
  assert.throws(() => parseReviewReply('{"verdict":"approve","reason":"ok"}'));
  assert.throws(() => parseReviewReply('{"verdict":"accept"}'));
  assert.throws(() => parseHelpReply(JSON.stringify({ advice: 'a'.repeat(4001) })));
});
