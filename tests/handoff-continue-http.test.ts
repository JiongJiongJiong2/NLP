import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startHandoffLoopback } from '../evaluation/handoff/loopback.js';
import { createHandoffPlan } from '../evaluation/handoff/plan.js';
import { HandoffRequestGate } from '../evaluation/handoff/request-gate.js';
import { freezeCandidate } from '../evaluation/handoff/freeze.js';
import { runHandoffRevision } from '../evaluation/handoff/revision.js';
import { continueHandoff } from '../evaluation/handoff/continue.js';
test('development continuation skips prefix tasks and retains prior sealed logical charges', async () => {
 const local = await startHandoffLoopback(), dir = mkdtempSync(join(tmpdir(), 'handoff-continue-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Version B requires encryption.');
  const tasks = [1, 2, 3].map(n => { const inputPath = join(dir, `${n}.json`); writeFileSync(inputPath, JSON.stringify({ id: `task-${n}`, request: 'Explain policy', sources: [{ path: 'source.md' }] })); return { inputPath, split: 'development' as const }; });
  const plan = createHandoffPlan(tasks, [], { model: 'loopback', baseUrl: local.baseUrl, maxOutputTokens: 8192, temperature: 0 });
  const authorization = { scope: 'document-handoff-v1' as const, planHash: plan.planHash, logicalLimit: 100, httpLimit: 100, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() };
  const ledgerPath = join(dir, 'ledger.jsonl'), sealPath = join(dir, 'seal.json');
  const gate = new HandoffRequestGate(ledgerPath, authorization, plan.planHash);
  gate.reserveLogical({ unitId: 'prior', actor: 'owner', provider: 'mock', model: 'loopback' }); gate.seal(sealPath);
  const result = await continueHandoff({ plan, authorization, directory: join(dir, 'continued'), ledgerPath, sealPath, split: 'development', emit: () => {},
   config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir, runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
  assert.equal(result.rows.length, 3);
  assert.ok(result.rows.every(r => r.taskId === 'task-3' && r.status === 'submitted'), JSON.stringify(result.rows));
  assert.equal(result.requests.logical, 17); assert.equal(result.requests.http, 16);
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('frozen confirmation completes all 36 independent roots with cumulative accounting', async () => {
 const local = await startHandoffLoopback(), dir = mkdtempSync(join(tmpdir(), 'handoff-continue-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Version B requires encryption.');
  const tasks = Array.from({ length: 20 }, (_, i) => i + 1).map(n => { const inputPath = join(dir, `${n}.json`); writeFileSync(inputPath, JSON.stringify({ id: `task-${n}`, request: 'Explain policy', sources: [{ path: 'source.md' }] })); return { inputPath, split: n <= 2 ? 'smoke' as const : n <= 8 ? 'development' as const : 'confirmation' as const }; });
  const plan = createHandoffPlan(tasks, [], { model: 'loopback', baseUrl: local.baseUrl, maxOutputTokens: 8192, temperature: 0 });
  const authorization = { scope: 'document-handoff-v1' as const, planHash: plan.planHash, logicalLimit: 300, httpLimit: 300, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() };
  const ledgerPath = join(dir, 'ledger.jsonl'), sealPath = join(dir, 'seal.json');
  const gate = new HandoffRequestGate(ledgerPath, authorization, plan.planHash);
  gate.reserveLogical({ unitId: 'prior', actor: 'owner', provider: 'mock', model: 'loopback' }); gate.seal(sealPath);
  const candidateFreeze = freezeCandidate(plan, join(dir, 'freeze.json'));
  const result = await continueHandoff({ plan, authorization, directory: join(dir, 'continued'), ledgerPath, sealPath, split: 'confirmation', candidateFreeze, emit: () => {},
   config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir, runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
  assert.equal(result.rows.length, 36);
  assert.ok(result.rows.every(r => Number(r.taskId.split('-')[1]) >= 9 && r.status === 'submitted'), JSON.stringify(result.rows));
  assert.equal(result.requests.logical, 193); assert.equal(result.requests.http, 192);
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('one versioned development revision runs selected roots while carrying all prior charges', async () => {
 const local = await startHandoffLoopback(), dir = mkdtempSync(join(tmpdir(), 'handoff-continue-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Version B requires encryption.');
  const tasks = [1, 2, 3].map(n => { const inputPath = join(dir, `${n}.json`); writeFileSync(inputPath, JSON.stringify({ id: `task-${n}`, request: 'Explain policy', sources: [{ path: 'source.md' }] })); return { inputPath, split: 'development' as const }; });
  const versionPath = join(dir, 'version.ts'); writeFileSync(versionPath, 'old version');
  const parentPlan = createHandoffPlan(tasks, [versionPath], { model: 'loopback', baseUrl: local.baseUrl, maxOutputTokens: 8192, temperature: 0 });
  const authorization = { scope: 'document-handoff-v1' as const, planHash: parentPlan.planHash, logicalLimit: 100, httpLimit: 100, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() };
  const ledgerPath = join(dir, 'ledger.jsonl'), sealPath = join(dir, 'seal.json');
  const gate = new HandoffRequestGate(ledgerPath, authorization, parentPlan.planHash);
  gate.reserveLogical({ unitId: 'prior', actor: 'owner', provider: 'mock', model: 'loopback' }); gate.seal(sealPath);
  writeFileSync(versionPath, 'new generic fix');
  const plan = createHandoffPlan(tasks, [versionPath], { model: 'loopback', baseUrl: local.baseUrl, maxOutputTokens: 8192, temperature: 0 });
  const result = await runHandoffRevision({ plan, parentPlan, authorization: { ...authorization, planHash: plan.planHash }, taskIds: ['task-3'], reason: 'Generic development repair', directory: join(dir, 'continued'), parentLedger: ledgerPath, parentSeal: sealPath, emit: () => {},
   config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir, runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
  assert.equal(result.rows.length, 3);
  assert.ok(result.rows.every(r => r.taskId === 'task-3' && r.status === 'submitted'), JSON.stringify(result.rows));
  assert.equal(result.requests.logical, 17); assert.equal(result.requests.http, 16);
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
