import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ResourceLedger } from '../src/core/resources.js';

test('scoped contenders cannot spend finalization reserve or mix accounting', async () => {
  const root = new ResourceLedger({ calls: 3, tools: 2, dispatches: 3, deadline: performance.now() + 10000 });
  const a = root.scope('researcher', { calls: 3, tools: 2, reserveCalls: 2 });
  const b = root.scope('verifier', { calls: 3, tools: 2, reserveCalls: 2 });
  const outcomes = await Promise.allSettled([a, b].map(async account => { account.consumeModelCall(); account.recordTokens(2, 3, 5); }));
  assert.equal(outcomes.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(root.usage.modelCalls, 1);
  assert.equal(a.usage.modelCalls + b.usage.modelCalls, 1);
  assert.equal(root.usage.totalTokens, 5);
  const final = root.scope('final', { calls: 2, tools: 0 });
  final.consumeModelCall(); final.consumeModelCall();
  assert.throws(() => final.consumeModelCall());
  assert.equal(root.usage.modelCalls, 3);
  assert.throws(() => root.scope('final', { calls: 1, tools: 1 }));
});

test('rejected tools and invalid usage do not corrupt the account', () => {
  const root = new ResourceLedger({ calls: 1, tools: 1, dispatches: 1, deadline: performance.now() + 10000 });
  const unit = root.scope('owner', { calls: 1, tools: 2 });
  unit.consumeTool();
  assert.throws(() => unit.consumeTool());
  assert.equal(root.usage.toolCalls, 1);
  assert.equal(unit.usage.toolCalls, 1);
  assert.throws(() => unit.recordTokens(-1, 0, 0));
  assert.equal(root.usage.totalTokens, 0);
});
