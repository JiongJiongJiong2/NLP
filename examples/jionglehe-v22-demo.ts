import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadScenarioPack, parseConfig, readJson, runScenario } from '../src/index.js';
import { createJiongleHeV22Adapter } from '../src/strategies/jionglehe/v22/adapter.js';
import { createJiongleHeV22Runtime } from '../src/strategies/jionglehe/v22/runtime.js';
import { createJiongleHeV22DemoStream, type V22DemoOptions } from '../src/strategies/jionglehe/v22/demo-stream.js';
import { createV21SoftwareScenario } from './jionglehe-v21-run.js';

/** Offline only: no .env loading, provider credentials, live budget admission or external model. */
export async function runV22OfflineDemo(options: V22DemoOptions & { outputDir?: string } = {}) {
  const config = parseConfig(readJson('configs/mock.json'), {});
  config.maxTasks = 40; config.maxModelCalls = 64; config.runtime.maxTurns = 6;
  if (options.outputDir) config.outputDir = options.outputDir;
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const teacher = pack.scenarios.find(scenario => scenario.id === 'software');
  if (!teacher) throw new Error('Original software roles missing');
  return runScenario(config, createV21SoftwareScenario(teacher), createJiongleHeV22Adapter(), {
    systemId: 'jionglehe-v22-offline', packId: 'jionglehe-v22-mock-core', packVersion: '1.0.0', packSha256: hash,
    protocol: 'mock-plumbing', informationCutoff: '2026-11-16', materials: 'benchmarks/jionglehe-v21/materials',
    provenance: { fixture: 'MOCK-only reference sources; no model task-correctness score' },
    human: async () => { throw new Error('MOCK v2.2 fixture does not require a requester'); },
    runtimeFactory: tools => createJiongleHeV22Runtime(config.runtime, tools, createJiongleHeV22DemoStream(options)),
  });
}

async function main() {
  console.log('[MOCK / plumbing demonstration] Scripted source fixtures use real Pi tools and the independent verifier; this is not model capability evidence.');
  const { report, directory } = await runV22OfflineDemo();
  const boards = report.stages.map(stage => readJson(join(directory, 'jionglehe-v22', stage.stageId, 'board.json')) as { state: string; decisions: { type: string }[] });
  console.log(JSON.stringify({ execution: report.execution, quality: 'pending-public-review', states: boards.map(board => board.state),
    rejectedDrafts: boards.flatMap(board => board.decisions).filter(decision => decision.type === 'work.validation-rejected').length,
    logicalModelCalls: report.usage.modelCalls, directory }));
  if (report.execution !== 'completed') process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch(error => { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; });
