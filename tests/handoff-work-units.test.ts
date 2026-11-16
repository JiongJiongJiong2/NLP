import test from 'node:test';
import assert from 'node:assert/strict';
import { HandoffWorkUnits } from '../src/strategies/bounty/handoff/work-units.js';
test('work unit capability binds root, unit, actor and payload; callers cannot mutate authority state', () => {
 const authority = new HandoffWorkUnits('root');
 const receipt = authority.issue('worker.1', 'researcher', 'evidence_published', { claim: 'model evidence' });
 const expected = { rootTaskId: 'root', workUnitId: 'worker.1', actor: 'researcher' };
 assert.equal(authority.verifyWorkUnit(receipt, expected), true);
 for (const bad of [{ ...expected, rootTaskId: 'other' }, { ...expected, workUnitId: 'other' }, { ...expected, actor: 'owner' }]) assert.equal(authority.verifyWorkUnit(receipt, bad), false);
 assert.equal(authority.verifyWorkUnit({ ...receipt, payloadHash: 'forged' }, expected), false);
 assert.throws(() => authority.issue('worker.1', 'researcher', 'evidence_published', {}));
 assert.throws(() => authority.issue('worker.2', 'researcher', 'repair_requested', {}));
 receipt.signature = 'mutated';
 assert.notEqual(authority.completion('worker.1')!.signature, receipt.signature);
 assert.equal(authority.completion('absent'), undefined);
});
