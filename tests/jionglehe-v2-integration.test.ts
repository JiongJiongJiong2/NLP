import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { parseConfig, readJson, loadScenarioPack, runScenario, readTrace } from '../src/index.js';
import { createJiongleHeRuntime } from '../src/strategies/jionglehe/runtime.js';
import { createJiongleHeV2Adapter } from '../src/strategies/jionglehe/v2/adapter.js';
import { createJiongleHeV2DemoStream } from '../src/strategies/jionglehe/v2/demo-stream.js';

test('v2 features survive the actual Pi/session boundary and the all-off control restores full views', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jionglehe-v2-pi-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios.find(s => s.id === 'software')!;
  for (const enabled of [true, false]) {
    const config = parseConfig(readJson('configs/mock.json'), {});
    config.outputDir = root; config.maxTasks = 96; config.maxModelCalls = 192;
    const flags = { dynamicPlan: enabled, scopedContext: enabled, cooperationRouting: enabled };
    const { report, directory } = await runScenario(config, scenario, createJiongleHeV2Adapter(flags), {
      systemId: `v2-integration-${enabled}`, packId: pack.id, packVersion: pack.version, packSha256: hash,
      protocol: 'mock-plumbing', informationCutoff: '2026-11-16', materials: 'examples/jionglehe-v2-materials',
      human: async () => { throw new Error('Offline fixture requires no requester'); },
      runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools, createJiongleHeV2DemoStream()),
    });
    assert.equal(report.execution, 'completed');
    assert.equal(report.usage.modelCalls, enabled ? 45 : 38);
    assert.ok(report.stages.every(s => s.quality === 'pending'));
    const boards = report.stages.map(s => JSON.parse(readFileSync(join(directory, 'jionglehe-v2', s.stageId, 'board.json'), 'utf8')));
    const all = boards.flatMap(b => b.decisions) as { type: string; detail: { helper?: string; requested?: string } }[];
    assert.equal(all.filter(d => d.type === 'plan.revised').length, enabled ? 1 : 0);
    assert.equal(all.filter(d => d.type === 'context.requested').length, enabled ? 1 : 0);
    assert.equal(boards[0].accepted.length, enabled ? 5 : 4);
    assert.equal(all.find(d => d.type === 'route.selected' && d.detail.requested === 'auto')?.detail.helper, enabled ? 'release' : 'qa');
    assert.ok(boards.every(b => b.state === 'peer-accepted' && b.independentQuality === 'pending'));
    const views = readTrace(join(directory, 'events.jsonl')).filter(e => e.type === 'session.execution.view');
    assert.ok(views.length > 0);
    for (const event of views) {
      assert.equal(event.schemaVersion, 1);
      assert.equal(event.data.mode, enabled ? 'selected' : 'full');
      if (enabled) {
        assert.deepEqual(event.data.historySequences, []); assert.deepEqual(event.data.sharedTaskIds, []);
        assert.equal(event.data.maxReadChars, 4000);
      }
    }
  }
});
