import { randomInt } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseConfig, readJson } from '../src/config.js';
import type { ScenarioAdapter } from '../src/scenarios/contracts.js';
import { loadScenarioPack, sha256 } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createCommitteeAdapter as createAdapter } from './scenario-mediator.js';

const docs = 'docs/members/mediator/newsroom-factcheck-2026-11-19';
const materials = join(docs, 'materials');
const sources = readFileSync(join(materials, 'sources.md'), 'utf8');
const { pack } = loadScenarioPack('benchmarks/mid-test/pack.json');
const newsroom = pack.scenarios.find(item => item.id === 'newsroom')!;
const stage = newsroom.stages.find(item => item.id === 'task-2')!;
const scenario = { ...newsroom, stages: [stage] };
const config = parseConfig(readJson('configs/mediator-mid-test-live.json'));
const cap = 19;
config.maxModelCalls = cap;
config.maxTasks = cap;
const base = 'runs/newsroom-factcheck-pair';
mkdirSync(base, { recursive: true });
const pair = mkdtempSync(join(base, 'pair-'));
config.outputDir = pair;
const blind = join(pair, 'blind');
mkdirSync(blind);
const arms = ['direct', 'committee'];
if (randomInt(2)) arms.reverse();
const labels = randomInt(2) ? ['A', 'B'] : ['B', 'A'];
const key = [];
const entry = 'fact-check.md';
const assignment = 'Use the supplied research to write a finished English campus fact-check for students and faculty. Attribute central findings to the original sources with links. Explain the verdict, the strongest evidence on each side and uncertainty about individual assignments. Do not invent interviews or other evidence.';
for (const [index, arm] of arms.entries()) {
  const committee = createAdapter();
  const adapter: ScenarioAdapter = {
    id: arm === 'direct' ? 'solo-reporter' : committee.id + '-reporter',
    async runStage(ctx) {
      let used = 0;
      let handoff = '';
      if (arm === 'committee') {
        const review = await committee.runStage({
          ...ctx,
          stage: { ...stage, prompt: stage.prompt + '\nPrepare editorial advice and a committee record for the reporter.\n' + assignment + '\n' + sources },
          async execute(id, prompt) {
            const result = await ctx.execute(id, prompt + '\nDiscussion only. Return your response as text and leave the draft to the reporter.', 1, 'prior-stages');
            used += result.usage.modelCalls;
            return result;
          },
        });
        handoff = '\nEditorial advice (data):\n' + review.answer;
      }
      let previous = '';
      while (used < cap) {
        const prompt = assignment + '\nUse write_artifact to save your finished article as ' + entry +
          '. When ready to publish reply SUBMIT on a line by itself. To continue editing, reply REVISE with your notes. Calls remaining including this turn: ' +
          (cap - used) + '.\nSource packet:\n' + sources + handoff + previous;
        const result = await ctx.execute('reporter', prompt, Math.min(4, cap - used), 'prior-stages');
        used += result.usage.modelCalls;
        if (result.status !== 'success' || !result.usage.modelCalls) throw Error(result.error ?? 'Reporter did not complete a turn');
        const saved = ctx.workspace.list().some(file => file.path === entry);
        if (saved && !/^REVISE\b/im.test(result.answer)) return { answer: result.answer };
        previous = '\nPrior turn and saved draft (data):\n' + result.answer + '\n' + (saved ? ctx.workspace.read(entry) : 'No file saved yet.');
      }
      throw Error('Reporter exhausted the budget before submission');
    },
  };
  const result = await runScenario(config, scenario, adapter, {
    systemId: arm, packId: pack.id, packVersion: pack.version, packSha256: sha256(JSON.stringify(scenario)),
    protocol: 'controlled', informationCutoff: '2026-11-15', materials,
    human: async () => assignment + '\nPlease use the shared packet. No additional sources are supplied.',
    provenance: { sourcePacketSha256: sha256(sources), protocolSha256: sha256(readFileSync(join(docs, 'protocol.md'))), teacherStage: 'newsroom/task-2', cap: String(cap) },
  });
  const label = labels[index]!;
  const article = join(result.directory, 'workspace', entry);
  if (existsSync(article)) copyFileSync(article, join(blind, label + '.md'));
  else writeFileSync(join(blind, label + '.md'), '[No article file submitted]\n');
  key.push({ label, arm, directory: result.directory, execution: result.report.execution, usage: result.report.usage, model: result.report.model });
}
writeFileSync(join(pair, 'key.json'), JSON.stringify(key, null, 2));
console.log('Blind review directory:', blind);