import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { runHandoff } from '../src/strategies/bounty/handoff/run.js';
import { scriptedHandoffStream } from '../evaluation/handoff/fixture.js';
import type { RunConfig } from '../src/core/contracts.js';
const directory = resolve(process.argv[2] ?? 'runs/three-agent-handoff-offline-demo');
mkdirSync(directory, { recursive: true });
const config: RunConfig = { name: 'handoff-scripted-demo', strategy: 'single', agents: [], maxTasks: 8, maxModelCalls: 24, outputDir: directory,
 runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 5000, contextWindow: 32768, temperature: 0 } };
for (const method of ['S', 'B', 'R'] as const) {
 const events: unknown[] = [];
 const result = await runHandoff({ id: `fixture-${method}`, request: 'Explain the synthetic policy. This is a scripted engineering demo, not a real model result.',
  sources: [{ id: 'policy', title: 'Synthetic policy', body: 'Version B requires encryption.' }], method, directory: join(directory, method), config,
  emit: (type, data, scope) => events.push({ type, data, scope }), runtimeOptions: { createMockStream: scriptedHandoffStream } });
 writeFileSync(join(directory, `${method}-result.json`), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
 writeFileSync(join(directory, `${method}-events.json`), JSON.stringify(events, null, 2) + '\n', { flag: 'wx' });
 console.log(`${method}: artifactSubmitted=${result.artifactSubmitted}; methodCompliant=${result.methodCompliant}; semanticAcceptance=${result.semanticAcceptance}; calls=${result.report.usage.modelCalls}`);
}
