import { sealScoreInput } from '../evaluation/performance-pipeline/seal.js';
import { mkdirSync, writeFileSync, mkdtempSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { fixtureCorpus, fixtureTask, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import { TraceRecorder } from '../src/trace.js';
import type { RunConfig } from '../src/core/contracts.js';
const out = resolve(process.argv.slice(2).find(a=>!a.startsWith('--')) ?? 'runs/performance-pipeline-20261111/offline');
mkdirSync(out, { recursive: true });
const directory = mkdtempSync(join(out, 'demo-'));
const config: RunConfig = { name: 'performance-pipeline-offline', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: directory,
  runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 10000, contextWindow: 32768, temperature: 0 } };
const summary = [];
for (const structure of ['easy', 'wide', 'dependent'] as const) for (const method of ['S', 'E3-fixed', 'E3-DAG', 'E2', 'E3-serial'] as const) {
  const rootDirectory = join(directory, `${structure}-${method}`); mkdirSync(rootDirectory);
  const trace = new TraceRecorder(randomUUID(), join(rootDirectory, 'trace'));
  const structured=!process.argv.includes('--freeform');
  const baseTask=fixtureTask(structure);
  const task=structured?{...baseTask,deliveryFormat:'structured-memo-v1' as const,targets:baseTask.targets.map(t=>({...t,requiredFields:['version','encryption']}))}:baseTask;
  const corpus=fixtureCorpus();
  const started = performance.now();
  const result = await runPipeline({ config, task, corpus, method, width: 2,
    emit: trace.emit.bind(trace), stateDirectory: join(rootDirectory, 'state'), runtimeOptions: { createMockStream: scriptedPipelineStream } });
  writeFileSync(join(rootDirectory, 'output.json'), JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
  writeFileSync(join(rootDirectory,'task.json'),JSON.stringify(task,null,2)+'\n',{flag:'wx'});
  writeFileSync(join(rootDirectory,'corpus.json'),JSON.stringify(corpus.snapshot(),null,2)+'\n',{flag:'wx'});
  if(structured){
    const rubric={version:'performance-structured-gold-v1',taskId:task.id,targets:task.targets.map(t=>({targetId:t.id,verdict:'supported',findings:{version:['B'],encryption:['required']},evidencePackages:[['policy/p1']]}))};
    writeFileSync(join(rootDirectory,'fixture-gold.json'),JSON.stringify(rubric,null,2)+'\n',{flag:'wx'});
  }
  sealScoreInput(join(rootDirectory,'output.json'),task,corpus);
  if (result.final) writeFileSync(join(rootDirectory, 'answer.md'), (result.final as { markdown: string }).markdown, { flag: 'wx' });
  const row = { structure, method, deliveryFormat:structured?'structured-memo-v1':'freeform-unverified', runtimeStatus: result.report.status, provenanceValid: result.validationError === null, methodCompliance: result.methodCompliance,
    logicalCalls: result.report.usage.modelCalls, http: 0, persistedElapsedMs: performance.now() - started, semanticVerdict: 'scripted_fixture_only', directory: rootDirectory };
  writeFileSync(join(rootDirectory, 'persisted.json'), JSON.stringify(row, null, 2) + '\n', { flag: 'wx' }); summary.push(row);
}
writeFileSync(join(directory, 'summary.json'), JSON.stringify({ kind: 'offline-scripted-plumbing', warning: 'No model capability or performance evidence', results: summary }, null, 2) + '\n', { flag: 'wx' });
console.log(`OFFLINE scripted Pi pipeline: ${summary.filter(x => x.runtimeStatus === 'success' && x.methodCompliance).length}/${summary.length} engineering cases. No school requests. ${directory}`);
