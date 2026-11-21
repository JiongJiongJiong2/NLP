import assert from 'node:assert/strict';
import test from 'node:test';
import {
  responseOnlyReviewRecoveryEvidence, type TeacherRequest, type AgentToolReceipt,
} from '../src/strategies/jionglehe/teacher-full/runtime.js';

test('review recovery requires same actor and exact current observation receipt', () => {
  const request: TeacherRequest = {
    mode: 'review', stageId: 'stage', order: { id: 'order', owner: 'qa', reviewer: 'lead' },
  };
  const receipt: AgentToolReceipt = {
    id: 'receipt', agentId: 'lead', taskId: 'task', stageId: 'stage', orderId: 'order',
    mode: 'review', toolName: 'sandbox_read', arguments: { path: 'acceptance/stage.json' },
    result: { content: [{ type: 'text', text: 'actual offline observation' }] },
    observedAt: new Date(0).toISOString(),
  };
  const eligible = (r: TeacherRequest = request, records: AgentToolReceipt[] = [receipt], actor = 'lead', task = 'task') =>
    responseOnlyReviewRecoveryEvidence(actor, task, r, records);
  assert.deepEqual(eligible(), ['receipt']);
  for (const mutation of [
    { agentId: 'qa' }, { taskId: 'old-task' }, { stageId: 'old-stage' }, { orderId: 'old-order' },
    { mode: 'work' as const }, { toolName: 'sandbox_write' }, { error: 'terminated' }, { result: undefined },
  ]) {
    assert.deepEqual(eligible(request, [{ ...receipt, ...mutation }]), []);
  }
  assert.deepEqual(eligible(request, [receipt], 'qa'), []);
  assert.deepEqual(eligible(request, [receipt], 'lead', 'different'), []);
  assert.deepEqual(eligible({ ...request, mode: 'work' }), []);
  assert.deepEqual(eligible({ ...request, repair: { error: 'bad', previousReply: '' } }), []);
  assert.deepEqual(eligible({ ...request, acceptedDelivery: { orderId: 'order', artifacts: [] } }), []);
  assert.deepEqual(eligible(request, []), []);
});
