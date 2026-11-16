import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startHandoffLoopback } from '../evaluation/handoff/loopback.js';
import { runHandoff } from '../src/strategies/bounty/handoff/run.js';
import { HandoffRequestGate } from '../evaluation/handoff/request-gate.js';
test('actual HTTP B/R inputs differ in evidence body loading and all requests are charged', async () => {
 const local = await startHandoffLoopback(), dir = mkdtempSync(join(tmpdir(), 'handoff-wire-'));
 try {
  for (const method of ['B', 'R'] as const) {
   const offset = local.bodies.length;
   const gate = new HandoffRequestGate(join(dir, `${method}.jsonl`), { scope: 'document-handoff-v1', planHash: 'local-test', logicalLimit: 24, httpLimit: 24, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() }, 'local-test');
   const result = await runHandoff({ id: `wire-${method}`, request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }], method, directory: join(dir, method), emit: () => {}, requestGate: gate,
    config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir, runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
   assert.equal(result.artifactSubmitted, true, JSON.stringify(result.report.results));
   assert.equal(result.usageCompleteness, 'complete');
   assert.ok(local.peak() >= 2);
   assert.equal(gate.snapshot().http, 7); assert.equal(gate.snapshot().logical, 7);
   const compose = local.bodies.slice(offset).filter(body => JSON.stringify(body.messages).includes('compose'));
   assert.ok(compose.length > 0);
   assert.equal(JSON.stringify(compose[0]).includes('HTTP_BODY_SENTINEL'), method === 'B');
  }
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
test('dependent workers run serially and receive full dependency evidence in B and R', async () => {
 const local = await startHandoffLoopback({ dependent: true }), dir = mkdtempSync(join(tmpdir(), 'handoff-wire-'));
 try {
  for (const method of ['B', 'R'] as const) {
   const offset = local.bodies.length;
   const gate = new HandoffRequestGate(join(dir, `${method}.jsonl`), { scope: 'document-handoff-v1', planHash: 'local-test', logicalLimit: 24, httpLimit: 24, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() }, 'local-test');
   const result = await runHandoff({ id: `wire-${method}`, request: 'Explain policy', sources: [{ id: 'policy', title: 'Policy', body: 'Version B requires encryption.' }], method, directory: join(dir, method), emit: () => {}, requestGate: gate,
    config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir, runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
   assert.equal(result.artifactSubmitted, true, JSON.stringify(result.report.results));
   assert.equal(result.usageCompleteness, 'complete');
   assert.equal(local.peak(), 1);
   const verifier = local.bodies.slice(offset).find(body => { const text = JSON.stringify(body.messages); return text.includes('dependencyEvidence') && text.includes('HTTP_BODY_SENTINEL') && text.includes('worker'); });
   assert.ok(verifier);
   assert.equal(gate.snapshot().http, 7); assert.equal(gate.snapshot().logical, 7);
   const compose = local.bodies.slice(offset).filter(body => JSON.stringify(body.messages).includes('compose'));
   assert.ok(compose.length > 0);
   assert.equal(JSON.stringify(compose[0]).includes('HTTP_BODY_SENTINEL'), method === 'B');
  }
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
