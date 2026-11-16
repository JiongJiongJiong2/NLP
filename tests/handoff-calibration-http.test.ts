import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { startHandoffLoopback } from '../evaluation/handoff/loopback.js';
import { calibrateHandoff } from '../evaluation/handoff/calibration.js';
import { HandoffRequestGate } from '../evaluation/handoff/request-gate.js';
test('positive loopback calibration executes tools and files within twelve total requests', async () => {
 const local = await startHandoffLoopback(), dir = mkdtempSync(join(tmpdir(), 'handoff-calibration-'));
 try {
  const gate = new HandoffRequestGate(join(dir, 'requests'), { scope: 'document-handoff-v1', planHash: 'local-cal', logicalLimit: 12, httpLimit: 12, userAuthorizationRecord: 'SYNTHETIC LOCAL ONLY', authorizedAt: new Date().toISOString() }, 'local-cal');
  const result = await calibrateHandoff({ gate, directory: join(dir, 'results'), emit: () => {}, config: { name: 'local', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: dir,
   runtime: { provider: 'ust', model: 'loopback', baseUrl: local.baseUrl, apiKey: 'synthetic', maxTurns: 24, maxOutputTokens: 8192, timeoutMs: 5000, temperature: 0, contextWindow: 131072, supportsUsageInStreaming: true } } });
  assert.equal(result.allSubmitted, true, JSON.stringify(result));
  const jsRoot = JSON.parse(readFileSync(join(dir, 'results/cal-js.json'), 'utf8'));
  assert.equal(jsRoot.codeObservations.length, 1);
  const observed = JSON.parse(jsRoot.codeObservations[0].result.content[0].text);
  assert.deepEqual(observed.cases.map((c: any) => c.value), [2, 3]);
  assert.equal(result.logical, 9); assert.equal(result.http, 9);
  assert.ok(result.results.every(r => r.artifactChecksPassed && r.toolChecksPassed));
 } finally { await local.close(); rmSync(dir, { recursive: true, force: true }); }
});
