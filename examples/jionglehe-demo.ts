import { parseConfig, readJson } from '../src/config.js';
import { createJiongleHeRuntime } from '../src/strategies/jionglehe/runtime.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createJiongleHeAdapter } from '../src/strategies/jionglehe/adapter.js';
import { createJiongleHeDemoStream } from '../src/strategies/jionglehe/demo-stream.js';

async function main(): Promise<void> {
  const config = parseConfig(readJson('configs/mock.json'));
  if (config.runtime.provider !== 'mock') throw new Error('JiongleHe demo must remain offline');
  config.maxTasks = 64;
  config.maxModelCalls = 96;
  config.runtime.maxTurns = 4;
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios.find(item => item.id === 'software');
  if (!scenario || scenario.stages.length !== 2) throw new Error('Demo requires the original two-stage software scenario');
  console.log('[MOCK / plumbing test] JiongleHe: four original roles; requester, peer help, revision, artifacts and cross-stage memory.');
  const { report, directory } = await runScenario(config, scenario, createJiongleHeAdapter(), {
    systemId: 'jionglehe-offline-demo', packId: pack.id, packVersion: pack.version,
    packSha256: hash, informationCutoff: '2026-11-15', protocol: 'mock-plumbing',
    human: async () => 'MOCK requester fixture: this is only an offline plumbing check. No real requirements were clarified and no task correctness is validated.',
    runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools, createJiongleHeDemoStream()),
  });
  console.log(`${report.execution}; quality=pending; logicalModelCalls=${report.usage.modelCalls}; ${directory}`);
  if (report.execution !== 'completed') process.exitCode = 1;
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
