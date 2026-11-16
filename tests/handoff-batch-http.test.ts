import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { once } from 'node:events';
import { createHandoffPlan } from '../evaluation/handoff/plan.js';
import { runDevelopmentSequence } from '../evaluation/handoff/sequence.js';
import { runHandoffBatch } from '../evaluation/handoff/batch.js';
import { auditHandoffLedger } from '../evaluation/handoff/request-gate.js';
import type { RunConfig } from '../src/core/contracts.js';
test('batch stops after first real loopback authentication failure; later methods retain not_run', async () => {
 let requests = 0;
 const server = createServer((_req, res) => { requests++; res.writeHead(401, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: { message: 'synthetic unauthorized' } })); });
 server.listen(0, '127.0.0.1'); await once(server, 'listening');
 const address = server.address(); if (!address || typeof address === 'string') throw Error('local address');
 const baseUrl = `http://127.0.0.1:${address.port}/v1`;
 const dir = mkdtempSync(join(tmpdir(), 'handoff-http-'));
 try {
  writeFileSync(join(dir, 'source.md'), 'Synthetic source');
  writeFileSync(join(dir, 'input.json'), JSON.stringify({ id: 'local-case', request: 'Explain source', sources: [{ path: 'source.md' }] }));
  const plan = createHandoffPlan([{ inputPath: join(dir, 'input.json'), split: 'development' }], [], { model: 'local-test', baseUrl, maxOutputTokens: 8192, temperature: 0 });
  const config: RunConfig = { name: 'local-http-test', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir,
   runtime: { provider: 'ust', model: 'local-test', baseUrl, apiKey: 'synthetic-local-key', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } };
  const result = await runHandoffBatch({ plan, authorization: { scope: 'document-handoff-v1', planHash: plan.planHash, logicalLimit: 24, httpLimit: 24,
   userAuthorizationRecord: 'SYNTHETIC LOOPBACK TEST ONLY', authorizedAt: new Date().toISOString() }, config, directory: join(dir, 'batch'), split: 'development', emit: () => {} });
  assert.equal(requests, 1);
  assert.deepEqual(result.rows.map(r => r.status), ['failed', 'not_run', 'not_run']);
  assert.equal(result.stopped, 'service_auth_or_deployment');
  const ledger = auditHandoffLedger(join(dir, 'batch/requests.jsonl'));
  assert.equal(ledger.logical, 1); assert.equal(ledger.http, 1);
  const prefix = await runDevelopmentSequence({ plan, authorization: { scope: 'document-handoff-v1', planHash: plan.planHash, logicalLimit: 204, httpLimit: 204, userAuthorizationRecord: 'SYNTHETIC LOCAL PREFIX ONLY', authorizedAt: new Date().toISOString() }, config, directory: join(dir, 'prefix'), emit: () => {} });
  assert.equal(prefix.calibration.logical, 1);
  assert.equal(prefix.results.length, 0);
  assert.equal(requests, 2);
  assert.equal(prefix.calibration.allSubmitted, false);
 } finally { server.close(); await once(server, 'close'); rmSync(dir, { recursive: true, force: true }); }
});
