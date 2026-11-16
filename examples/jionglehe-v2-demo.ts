import { join } from 'node:path';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createJiongleHeRuntime } from '../src/strategies/jionglehe/runtime.js';
import { createJiongleHeV2Adapter, type JiongleHeV2Options } from '../src/strategies/jionglehe/v2/adapter.js';
import { createJiongleHeV2DemoStream } from '../src/strategies/jionglehe/v2/demo-stream.js';

interface Board {
  decisions: { type: string; detail: { helper?: string; requested?: string } }[];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--compare')) throw new Error('Usage: tsx examples/jionglehe-v2-demo.ts [--compare]');
  const compare = args.includes('--compare');
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios.find(item => item.id === 'software');
  if (!scenario || scenario.stages.length !== 2) throw new Error('Demo requires the original two-stage software scenario');
  const variants: Required<Pick<JiongleHeV2Options, 'dynamicPlan' | 'scopedContext' | 'cooperationRouting' | 'useMemory'>>[] = compare
    ? Array.from({ length: 8 }, (_, index) => ({
      dynamicPlan: Boolean(index & 4), scopedContext: Boolean(index & 2), cooperationRouting: Boolean(index & 1), useMemory: true,
    }))
    : [{ dynamicPlan: true, scopedContext: true, cooperationRouting: true, useMemory: true }];
  console.log('[MOCK / plumbing comparison] Scripted v2 mechanisms use real shared Pi tools. No capability scores or task correctness claims; quality remains pending.');
  for (const flags of variants) {
    const config = parseConfig(readJson('configs/mock.json'));
    if (config.runtime.provider !== 'mock') throw new Error('JiongleHe v2 demo must remain offline');
    config.maxTasks = 96;
    config.maxModelCalls = 192;
    config.runtime.maxTurns = 4;
    const suffix = `${Number(flags.dynamicPlan)}${Number(flags.scopedContext)}${Number(flags.cooperationRouting)}`;
    const { report, directory } = await runScenario(config, scenario, createJiongleHeV2Adapter(flags), {
      systemId: `jionglehe-v2-offline-${suffix}`, packId: pack.id, packVersion: pack.version,
      packSha256: hash, informationCutoff: '2026-11-15', protocol: 'mock-plumbing',
      materials: 'examples/jionglehe-v2-materials',
      provenance: { fixture: 'jionglehe-v2-offline', ...flags },
      human: async () => { throw new Error('MOCK v2 fixture does not request human input'); },
      runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools, createJiongleHeV2DemoStream()),
    });
    const boards = report.stages.map(stage => readJson(join(directory, 'jionglehe-v2', stage.stageId, 'board.json')) as Board);
    const decisions = boards.flatMap(board => board.decisions);
    const count = (type: string) => decisions.filter(decision => decision.type === type).length;
    const stage2Helper = boards[1]?.decisions.find(decision => decision.type === 'route.selected' && decision.detail.requested === 'auto')?.detail.helper;
    console.log(JSON.stringify({ flags, execution: report.execution, quality: 'pending',
      planRevisions: count('plan.revised'), contextRequests: count('context.requested'), contextAllocations: count('context.allocated'),
      routes: count('route.selected'), stage2Helper, logicalModelCalls: report.usage.modelCalls, directory }));
    if (report.execution !== 'completed') {
      process.exitCode = 1;
      console.error(report.stages.filter(stage => stage.error).map(stage => `${stage.stageId}: ${stage.error}`).join('\n'));
    }
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
