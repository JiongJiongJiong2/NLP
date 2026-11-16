import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { fixtureTask, fixtureCorpus, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import { TraceRecorder } from '../src/trace.js';
import { digest, canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
import type { RunConfig } from '../src/core/contracts.js';
const out = resolve(process.argv[2] ?? 'runs/performance-pipeline-20261111/memory-demo'); mkdirSync(out, { recursive: true });
const directory = mkdtempSync(join(out, 'demo-'));
const config: RunConfig = { name: 'process-memory-plumbing', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: directory,
  runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 10000, contextWindow: 32768, temperature: 0 } };
async function execute(id: string, warm?: Awaited<ReturnType<typeof runPipeline>>['memoryFinal'], history = false) {
  const path = join(directory, id); mkdirSync(path);
  const trace = new TraceRecorder(randomUUID(), join(path, 'trace'));
  const result = await runPipeline({ config, task: { ...fixtureTask(history ? 'wide' : 'dependent'), id,
    prompt: history ? 'Historical source version evidence task: publish findings with full-read citations.' : 'A distinct dependent task: apply source version conditions and preserve unresolved evidence scope.' },
    corpus: fixtureCorpus(), method: 'E3-DAG', width: 2, emit: trace.emit.bind(trace), stateDirectory: join(path, 'state'), memoryUpdates: history,
    ...(warm ? { memorySnapshot: warm } : {}), runtimeOptions: { createMockStream: scriptedPipelineStream } });
  writeFileSync(join(path, 'output.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' }); return result;
}
const history = await execute('history-process-demo', undefined, true);
const snapshot = structuredClone(history.memoryFinal), snapshotSha256 = digest(canonical(snapshot));
writeFileSync(join(directory, 'frozen-memory.json'), JSON.stringify(snapshot, null, 2) + '\n', { flag: 'wx' });
const cold = await execute('transfer-process-cold'), warm = await execute('transfer-process-warm', snapshot);
const summary = { kind: 'scripted-process-memory-plumbing', historyRoots: 1, transferRoots: 2, schoolHttp: 0, memoryTransferBenefit: 'not_measured',
  warning: 'This demonstrates updates, per-role retrieval and snapshot isolation, not performance. It is not the planned16-root M experiment.',
  snapshotSha256, snapshotsUnchanged: digest(canonical(warm.memoryFinal)) === snapshotSha256,
  warmRoleEntries: Object.fromEntries(Object.entries(warm.memoryFinal).map(([actor, rows]) => [actor, rows.length])),
  coldRoleEntries: Object.fromEntries(Object.entries(cold.memoryFinal).map(([actor, rows]) => [actor, rows.length])),
  methodsCompliant: [history, cold, warm].every(r => r.methodCompliance) };
writeFileSync(join(directory, 'summary.json'), JSON.stringify(summary, null, 2) + '\n', { flag: 'wx' });
console.log(`OFFLINE role-memory demo: compliant=${summary.methodsCompliant}; frozen=${summary.snapshotsUnchanged}; schoolHTTP=0; transfer benefit not measured. ${directory}`);
