import assert from 'node:assert/strict';
import test from 'node:test';
import type { RuntimeConfig } from '../src/core/contracts.js';
import { classifyReviewRecovery } from '../src/strategies/jionglehe/teacher-full/review-recovery.js';
import { loopbackReviewRecoveryFirstTool, type AgentToolReceipt, type TeacherRequest } from '../src/strategies/jionglehe/teacher-full/runtime.js';

const scope = { agentId: 'lead', stageId: 'task-1', orderId: 'w1-dev-build', taskIds: ['task-1-20'] };
const services = [{ id: 'registered', url: 'http://127.0.0.1:22458' }];
const receipt: AgentToolReceipt = { id: 'tool-captured', agentId: 'lead', taskId: 'task-1-20', stageId: 'task-1',
  orderId: 'w1-dev-build', mode: 'review', toolName: 'sandbox_exec', observedAt: '2026-11-21T07:07:24Z',
  arguments: { argv: ['python3', '-c', "import socket\ns=socket.socket()\ns.connect(('127.0.0.1',p))"] },
  result: { details: { exitCode: 0, stdout: '22458 closed [Errno 111] Connection refused\n', stderr: '', timedOut: false } } };
const config: RuntimeConfig = { provider: 'ust', model: 'offline-policy-test', baseUrl: 'https://api.deepseek.com',
  thinkingMode: 'disabled', maxTurns: 6, maxOutputTokens: 512, timeoutMs: 3000, temperature: 0, contextWindow: 8192 };
const recovery = { kind: 'sandbox-host-loopback-refused' as const, receiptIds: [receipt.id], serviceIds: ['registered'] };
const request: TeacherRequest = { mode: 'review', stageId: 'task-1', order: { id: 'w1-dev-build', owner: 'dev', reviewer: 'lead' },
  reviewRecovery: recovery, currentServices: services };

test('captured socket probe catches refusal despite successful process exit', () => {
  assert.deepEqual(classifyReviewRecovery([receipt], scope, services), recovery);
  for (const changed of [
    { ...receipt, agentId: 'qa' }, { ...receipt, orderId: 'stale' }, { ...receipt, mode: 'help' as const },
    { ...receipt, taskId: 'other' }, { ...receipt, stageId: 'task-2' },
    { ...receipt, arguments: { argv: ["s.connect(('example.com',p))"] } },
  ]) assert.equal(classifyReviewRecovery([changed], scope, services), undefined);
  assert.equal(classifyReviewRecovery([receipt], scope, [{ id: 'other-port', url: 'http://127.0.0.1:22459' }]), undefined);
});

test('URL refusal matches exact registered port and supports stderr', () => {
  const urlReceipt = { ...receipt, arguments: { argv: ['curl', services[0]!.url] },
    result: { details: { exitCode: 1, stderr: 'ECONNREFUSED', stdout: '' } } };
  assert.deepEqual(classifyReviewRecovery([urlReceipt], scope, services), recovery);
  for (const url of ['http://127.0.0.1:224580', 'http://example.com:22458']) {
    assert.equal(classifyReviewRecovery([{ ...urlReceipt, arguments: { argv: ['curl', url] } }], scope, services), undefined);
  }
});

test('native recovery requires independently scoped persisted evidence and current registration', () => {
  assert.equal(loopbackReviewRecoveryFirstTool(config, 'lead', request, [receipt]), 'browser_run');
  for (const changed of [
    { ...request, currentServices: [] }, { ...request, reviewRecovery: undefined },
    { ...request, reviewRecovery: { ...recovery, receiptIds: ['invented'] } },
    { ...request, reviewRecovery: { ...recovery, serviceIds: ['invented'] } },
    { ...request, stageId: 'task-2' }, { ...request, order: { ...request.order!, id: 'stale' } },
    { ...request, order: { ...request.order!, reviewer: 'qa' } }, { ...request, mode: 'work' as const },
    { ...request, repair: { error: 'x', previousReply: 'x' } },
  ]) assert.equal(loopbackReviewRecoveryFirstTool(config, 'lead', changed, [receipt]), undefined);
  assert.equal(loopbackReviewRecoveryFirstTool(config, 'qa', request, [receipt]), undefined);
  assert.equal(loopbackReviewRecoveryFirstTool(config, 'lead', request, [{ ...receipt, agentId: 'qa' }]), undefined);
  for (const changed of [{ ...config, provider: 'mock' as const }, { ...config, thinkingMode: undefined },
    { ...config, baseUrl: 'https://example.com' }]) {
    assert.equal(loopbackReviewRecoveryFirstTool(changed, 'lead', request, [receipt]), undefined);
  }
});
