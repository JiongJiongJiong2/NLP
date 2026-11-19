import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAdapter } from '../examples/scenario-mediator-delivery-v6.js';
import { emptyUsage, type AgentRuntime } from '../src/core/contracts.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { deliveryIssues } from '../src/strategies/mediator/delivery.js';
import { runScenario } from '../src/scenarios/runner.js';

test('structural preflight detects the class-only delivery, missing script and truncated script', () => {
  const ws = new ArtifactWorkspace(mkdtempSync(join(tmpdir(), 'mediator-entry-')));
  ws.write('app.js', 'class BookingSystem {}');
  ws.write('README.md', 'Open the application');
  const issues = () => deliveryIssues(ws, [], 'software', 'task-1').join('\n');
  assert.match(issues(), /Missing a browser entry/);
  ws.write('index.html', '<main>Booking</main><script src="ui.js"></script>');
  assert.match(issues(), /missing script ui.js/);
  ws.write('ui.js', 'function cancel(');
  assert.match(issues(), /ui.js:/);
  ws.write('ui.js', 'function cancel() {}');
  assert.equal(issues(), '');
  const previous = ws.list();
  ws.write('README.md', 'Changed notes');
  assert.match(deliveryIssues(ws, previous, 'software', 'task-2').join(' '), /No new or updated web implementation/);
});

for (const mode of ['repair', 'unresolved', 'ready'] as const) {
  test('delivery mediator: ' + mode, async () => {
    const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
    const config = parseConfig(readJson('configs/mock.json'));
    config.outputDir = mkdtempSync(join(tmpdir(), 'mediator-v4-'));
    for (const scenario of pack.scenarios) {
      const used: string[] = [];
      const limits = new Map<string, number>();
      const { report } = await runScenario(config, scenario, createAdapter(), {
        packId: pack.id, packVersion: pack.version, packSha256: hash, systemId: 'offline-mediator',
        protocol: 'mock-plumbing', informationCutoff: '2026-11-15', human: async () => 'fixture',
        runtimeFactory: tools => {
          const runtime: AgentRuntime = { async execute(agent, task, context) {
            const stage = task.id.split('-').slice(0, 2).join('-');
            const allowance = context.maxModelCalls!;
            limits.set(stage, (limits.get(stage) ?? 0) + allowance);
            used.push(agent.id);
            const web = scenario.id === 'software' || (scenario.id === 'fund' && stage === 'task-2');
            const path = web ? 'deliverable.html' : 'article.md';
            let answer = 'Plain prose, no JSON.';
            const build = task.prompt.startsWith('Build the stage');
            const fix = task.prompt.startsWith('Repair the actual');
            if (build || fix) {
              if (mode !== 'unresolved' && (mode === 'ready' || fix)) {
                const write = tools.find(tool => tool.name === 'write_artifact')!;
                await write.execute('fixture-write', { path, content: web ? '<html><main>' + stage + '</main></html>' : 'Fixture report for ' + stage });
              }
            }
            if (task.prompt.startsWith('Review the actual')) answer = mode === 'ready' ? 'REVIEWED ' + path + '\nFixture only.' : 'To validate the system I would write a test script.';
            if (task.prompt.startsWith('Mediate the author')) answer = mode === 'ready' ? 'SUBMIT' : 'Prioritize the missing deliverable; recheck the same case.';
            if (task.prompt.startsWith('Recheck the original')) answer = 'REVIEWED ' + path + '\nFixture only.';
            if (task.prompt.startsWith('Close the stage')) answer = 'SUBMIT\nFixture handoff.';
            return {taskId: task.id, agentId: agent.id, status: 'success', answer, elapsedMs: 0, usage: {...emptyUsage(), modelCalls: 1}};
          }};
          return runtime;
        },
      });
      assert.equal(report.adapterId, 'mediator-delivery-v6');
      assert.deepEqual(new Set(used), new Set(scenario.agents.map(agent => agent.id)));
      for (const stage of report.stages) {
        assert.ok(limits.get(stage.stageId)! <= 15);
        assert.equal(stage.quality, 'pending');
        if (mode === 'unresolved' || scenario.id === 'software') {
          assert.equal(stage.execution, 'failed');
          assert.match(stage.error ?? '', /Delivery held after review/);
          if (scenario.id === 'software' && mode !== 'unresolved') assert.match(stage.error ?? '', /Browser evidence/);
        } else {
          assert.equal(stage.execution, 'completed', stage.error);
          assert.match(stage.answer, new RegExp('Repair requested: ' + (mode === 'repair')));
        }
      }
    }
  });
}
