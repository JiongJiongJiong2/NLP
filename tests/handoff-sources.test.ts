import test from 'node:test';
import assert from 'node:assert/strict';
import { HandoffSources } from '../src/strategies/bounty/handoff/sources.js';
import type { ResourceAccount } from '../src/core/contracts.js';
test('sources are immutable, role reads isolated, unknown and cancelled reads rejected before charging', async () => {
 const input = [{ id: 's1', title: 'Source', body: 'Original evidence' }];
 const sources = new HandoffSources(input); input[0]!.body = 'mutated';
 let charged = 0;
 const budget = { consumeTool: () => { charged++; } } as ResourceAccount;
 const tool = sources.tools('researcher', 'unit', budget)[0]!;
 const result = await tool.execute('read', { sourceIds: ['s1'] });
 assert.match(JSON.stringify(result), /Original evidence/);
 assert.equal(sources.hasRead('researcher', 's1'), true);
 assert.equal(sources.hasRead('owner', 's1'), false);
 await assert.rejects(() => tool.execute('unknown', { sourceIds: ['evaluator-only'] }));
 await assert.rejects(() => tool.execute('cancelled', { sourceIds: ['s1'] }, AbortSignal.abort()));
 assert.equal(charged, 1);
 assert.equal(sources.accesses.length, 1);
});
