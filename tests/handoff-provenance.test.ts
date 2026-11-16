import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { handoffTools } from '../src/strategies/bounty/handoff/tools.js';
import { DocumentDelivery } from '../src/strategies/bounty/handoff/delivery.js';
import { EvidenceStore } from '../src/strategies/bounty/handoff/evidence-store.js';
import { HandoffWorkUnits } from '../src/strategies/bounty/handoff/work-units.js';
import type { HandoffState } from '../src/strategies/bounty/handoff/strategy.js';
import type { ResourceAccount } from '../src/core/contracts.js';
test('final submission rejects unread source, unseen R body and missing provenance; exact read permits adoption', async () => {
 const dir = mkdtempSync(join(tmpdir(), 'handoff-provenance-'));
 try {
  const evidence = new EvidenceStore('root', new Set(['s1']));
  const published = evidence.publish({ rootTaskId: 'root', workUnitId: 'research', actor: 'researcher', revision: 1,
   claims: [{ id: 'c1', questionId: 'q1', status: 'supported', summary: 'Summary', body: 'Actual evidence body', sourceIds: ['s1'], unresolved: [] }], unresolved: [] });
  const state: HandoffState = { request: 'Explain', constraints: '', sourceIndex: [], repairs: new Map(), evidence, delivery: new DocumentDelivery('root', dir, 'input') };
  const tools = handoffTools(state, new HandoffWorkUnits('root'), 'owner', 'compose', 'compose', { consumeTool: () => {} } as ResourceAccount, false, undefined, () => false);
  const submit = tools.find(t => t.name === 'submit_documents')!;
  const files = [{ filename: 'report.md', body: 'Owner content' }];
  await assert.rejects(() => submit.execute('empty', { files, sourceIds: [], adoptedEvidence: [] }), /PROVENANCE_REQUIRED/);
  await assert.rejects(() => submit.execute('unread', { files, sourceIds: ['s1'], adoptedEvidence: [] }), /SOURCE_NOT_READ/);
  const ref = { ...published, rootTaskId: 'root', claimId: 'c1' };
  await assert.rejects(() => submit.execute('unseen', { files, sourceIds: [], adoptedEvidence: [ref] }), /EVIDENCE_NOT_SEEN/);
  evidence.read('owner', ref);
  await submit.execute('seen', { files, sourceIds: [], adoptedEvidence: [ref] });
  assert.ok(state.delivery.completion('compose'));
  assert.deepEqual(state.finalProvenance?.adoptedEvidence, [ref]);
 } finally { rmSync(dir, { recursive: true, force: true }); }
});
