import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { buildWorkContractMetrics } from '../src/strategies/jionglehe/teacher-full/work-contract-metrics.js';

function fixture() {
  mkdirSync('.cache', { recursive: true });
  const root = mkdtempSync(resolve('.cache/work-contract-metrics-test-'));
  const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  mkdirSync(join(root, 'controller/task-1'), { recursive: true });
  mkdirSync(join(root, 'runs/test'), { recursive: true });
  mkdirSync(join(root, 'evidence'), { recursive: true });
  write('session-state.json', { startedAt: '2026-11-19T00:00:00Z', directory: join(root, 'runs/test'),
    budget: { modelCalls: 4, usageComplete: true, settledAt: '2026-11-19T00:00:02Z' }, quality: { passed: true, status: 'passed', stages: [{ stageId: 'task-1', passed: true, status: 'passed' }] }, cleanupErrors: [] });
  write('runs/test/session-report.json', { elapsedMs: 1500, usage: { modelCalls: 4 }, usageComplete: true, execution: 'completed', stages: [{ stageId: 'task-1', execution: 'completed' }] });
  write('handoff-audit.json', { status: 'verified' });
  return { root, write };
}
const event = (sequence: number, type: string, detail: unknown) => ({ sequence, type, detail });
const returned = (sequence: number, agentId: string, mode: string, modelCalls: number) => event(sequence, 'model.returned', { agentId, mode, usage: { modelCalls } });

test('first QA draft controller rejection differs from actual peer rejection; queue uses logical calls', () => {
  const { root, write } = fixture();
  const orders = [{ id: 'dev', owner: 'dev' }, { id: 'qa', owner: 'qa' }, { id: 'qa-final', owner: 'qa' }];
  write('controller/task-1/board.json', { accepted: [{ order: orders[0] }], pending: orders.slice(1), decisions: [
    event(1, 'plan.created', { plan: { orders } }), returned(2, 'dev', 'work', 3),
    event(3, 'work.delivery-queued', { orderId: 'dev', status: 'pending-not-pushed' }), returned(4, 'qa', 'work', 1),
    event(5, 'work-contract.qa-first-submission', { orderId: 'qa', taskId: 'qa-first' }),
    event(6, 'work.evidence-rejected', { orderId: 'qa', reason: 'wrong order receipt' }),
  ] });
  const metrics = buildWorkContractMetrics(root);
  assert.equal(metrics.firstQaSubmissions[0]?.draftValidation, 'rejected');
  assert.equal(metrics.firstQaSubmissions[0]?.peerVerdict, 'n/a');
  assert.equal(metrics.firstQaSubmissions[1]?.submission, 'n/a');
  assert.deepEqual(metrics.workOrders, { accepted: 1, total: 3, rate: 1 / 3 });
  assert.equal(metrics.modelCalls.throughDevDeliveryQueued, 3);
  assert.equal(metrics.modelCalls.afterDevDeliveryQueued, 1);
  assert.equal(metrics.timing.totalSessionElapsedMs, 2000);
  assert.equal(metrics.boundedVerification.overall, 'unverified');
});

test('latest replacement plan retains accepted orders without double counting and reports peer revise', () => {
  const { root, write } = fixture();
  const dev = { id: 'dev', owner: 'dev' }, qa = { id: 'qa', owner: 'qa' };
  write('controller/task-1/board.json', { accepted: [{ order: dev }], pending: [qa], decisions: [
    event(1, 'plan.created', { plan: { orders: [dev, { id: 'superseded', owner: 'qa' }] } }),
    event(2, 'plan.revised', { orders: [dev, qa] }), returned(3, 'qa', 'work', 4),
    event(4, 'work-contract.qa-first-submission', { orderId: 'qa' }), event(5, 'review.decision', { orderId: 'qa', verdict: 'revise' }),
  ] });
  const metrics = buildWorkContractMetrics(root);
  assert.equal(metrics.workOrders.total, 2);
  assert.equal(metrics.firstQaSubmissions[0]?.draftValidation, 'passed');
  assert.equal(metrics.firstQaSubmissions[0]?.peerVerdict, 'rejected');
  assert.equal(metrics.modelCalls.afterDevDeliveryQueued, null);
});

test('missing board or dropped model returned usage never manufactures a queue split', () => {
  const { root, write } = fixture();
  assert.equal(buildWorkContractMetrics(root).workOrders.total, null);
  write('controller/task-1/board.json', { pending: [{ id: 'dev', owner: 'dev' }], decisions: [
    returned(1, 'dev', 'work', 3), event(2, 'work.delivery-queued', { orderId: 'dev', status: 'pending-not-pushed' }),
  ] });
  const metrics = buildWorkContractMetrics(root);
  assert.equal(metrics.modelCalls.usageReconciled, false);
  assert.equal(metrics.modelCalls.afterDevDeliveryQueued, null);
  assert.equal(metrics.boundedVerification.overall, 'unverified');
});

test('full bounded verification requires accepted work, four actual work owners, and successful saved stage', () => {
  const { root, write } = fixture();
  const orders = ['dev', 'qa', 'release', 'lead'].map(owner => ({ id: owner, owner }));
  for (const [index, order] of orders.entries()) {
    write(`evidence/tool-00000000-0000-0000-0000-00000000000${index}.json`, {
      stageId: 'task-1', orderId: order.id, agentId: order.owner, mode: 'work', toolName: 'publish_artifacts', result: {},
    });
  }
  const decisions = [event(1, 'plan.created', { plan: { orders } }), returned(2, 'dev', 'work', 1),
    event(3, 'work.delivery-queued', { orderId: 'dev', status: 'pending-not-pushed' }), returned(4, 'qa', 'work', 1),
    event(5, 'work-contract.qa-first-submission', { orderId: 'qa' }), event(6, 'review.decision', { orderId: 'qa', verdict: 'accept' }),
    returned(7, 'release', 'work', 1), returned(8, 'lead', 'work', 1)];
  write('controller/task-1/board.json', { state: 'validated', accepted: orders.map(order => ({ order })), pending: [], decisions });
  const metrics = buildWorkContractMetrics(root);
  assert.equal(metrics.firstQaSubmissions[0]?.peerVerdict, 'accepted');
  assert.equal(metrics.boundedVerification.stage, 'verified');
  assert.equal(metrics.boundedVerification.overall, 'verified');
  write('evidence/tool-00000000-0000-0000-0000-000000000003.json', { mode: 'plan' });
  assert.equal(buildWorkContractMetrics(root).boundedVerification.overall, 'unverified');
});
