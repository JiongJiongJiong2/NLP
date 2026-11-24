import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID, createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../../src/config.js';
import { redact } from '../../src/trace.js';
import { loadScenarioPack } from '../../src/scenarios/pack.js';
import { runScenario } from '../../src/scenarios/runner.js';
import { summarizeSessions } from '../../src/scenarios/review.js';
import { createScenarioIntegration } from './adapter.js';
import type { HumanRequest } from '../../src/scenarios/contracts.js';

const { values } = parseArgs({ options: {
  provider: { type: 'string', default: 'mock' }, scenario: { type: 'string', default: 'all' },
  cutoff: { type: 'string', default: '2026-11-21' }, output: { type: 'string', default: 'runs/public-platform' },
  'env-file': { type: 'string', default: '.env' },
} });
if (!['mock', 'ust'].includes(values.provider)) throw new Error('provider must be mock or ust');
if (existsSync(values['env-file'])) loadEnvFile(values['env-file']);
const raw = readJson('configs/soleil/scenario-platform.json') as { runtime: Record<string, unknown> };
raw.runtime.provider = values.provider;
if (values.provider === 'mock') raw.runtime.maxOutputTokens = 1024;
const config = parseConfig(raw); config.outputDir = resolve(values.output);
mkdirSync(config.outputDir, { recursive: true });
const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
const scenarios = values.scenario === 'all' ? pack.scenarios : pack.scenarios.filter((scenario) => scenario.id === values.scenario);
if (!scenarios.length) throw new Error('Unknown scenario');
const questionsDir = join(config.outputDir, 'human'); mkdirSync(questionsDir, { recursive: true });
const controller = new AbortController(), cancel = () => controller.abort(); process.once('SIGINT', cancel);
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const sourceFiles = git('ls-files', '--cached', '--others', '--exclude-standard').split('\n');
const hashes = Object.fromEntries(sourceFiles.filter((path) => existsSync(path) && lstatSync(path).isFile()).map((path) => [path, createHash('sha256').update(readFileSync(path)).digest('hex')]));
const manifest = { systemCommit: git('rev-parse', 'feature/soleil/blackboard'), platformCommit: git('rev-parse', 'origin/codex/mid-test-platform'), mainCommit: git('rev-parse', 'origin/main'), dirty: Boolean(git('status', '--porcelain')), packHash: hash, cutoff: values.cutoff, provider: config.runtime.provider, runtime: redact(config.runtime, [config.runtime.apiKey ?? '']), limits: { maxTasks: config.maxTasks, maxModelCalls: config.maxModelCalls }, sourceHashes: hashes, customTools: ['blackboard', 'workspace', 'explicit-memory', 'bounded-web-research', 'artifact-syntax-check'], humanProtocol: config.runtime.provider === 'mock' ? 'mock-plumbing' : 'live-human', qualityScorer: 'manual guide only; no teacher automatic scorer' };
writeFileSync(join(config.outputDir, 'manifest.json'), JSON.stringify(manifest, null, 2), { mode: 0o600 });
const summaries: unknown[] = [];
function askHuman(scenarioId: string, request: HumanRequest): Promise<string> {
  const id = `question-${randomUUID()}`, path = join(questionsDir, `${id}.json`), answerPath = join(questionsDir, `${id}.answer.json`);
  const question = { id, scenarioId, stageId: request.stageId, agentId: request.agentId, text: request.text, status: 'pending', createdAt: new Date().toISOString() };
  writeFileSync(path, JSON.stringify(question, null, 2), { mode: 0o600 }); console.log(JSON.stringify({ type: 'human.question', ...question }));
  return new Promise((resolve, reject) => {
    const saveStatus = (status: string) => writeFileSync(path, JSON.stringify({ ...question, status }, null, 2), { mode: 0o600 });
    const finish = () => { clearInterval(poll); request.signal?.removeEventListener('abort', abort); };
    const abort = () => { finish(); saveStatus('expired'); reject(new Error('Original execution cancelled or timed out before a human reply')); };
    const poll = setInterval(() => {
      if (!existsSync(answerPath)) return;
      try { const answer = (JSON.parse(readFileSync(answerPath, 'utf8')) as { answer?: unknown }).answer;
        if (typeof answer !== 'string' || !answer.trim()) throw new Error('Human reply must be nonempty');
        finish(); saveStatus('answered'); resolve(answer);
      } catch (error) { finish(); saveStatus('invalid-answer'); reject(error); }
    }, 250);
    request.signal?.addEventListener('abort', abort, { once: true }); if (request.signal?.aborted) abort();
  });
}
try {
  for (const scenario of scenarios) {
    if (controller.signal.aborted) break;
    const integration = createScenarioIntegration(config, scenario.stages.length);
    console.log(JSON.stringify({ type: 'scenario.start', scenario: scenario.id, model: config.runtime.model, budget: config.maxModelCalls }));
    const { report, directory } = await runScenario(config, scenario, integration.adapter, {
      systemId: 'soleil', packId: pack.id, packVersion: pack.version, packSha256: hash, informationCutoff: values.cutoff,
      protocol: config.runtime.provider === 'mock' ? 'mock-plumbing' : 'live-human', signal: controller.signal,
      human: config.runtime.provider === 'mock' ? async () => 'MOCK fixture; no real requirements clarified.' : (request) => askHuman(scenario.id, request),
      provenance: { systemCommit: manifest.systemCommit, platformCommit: manifest.platformCommit, integratedSourceManifest: join(config.outputDir, 'manifest.json'), customToolScope: 'Soleil bounded file/memory/research tools; single-system engineering trial, not comparative ranking' },
      runtimeFactory: integration.runtimeFactory,
      onMessage: (message) => { if (['agent', 'submission'].includes(message.role)) console.log(JSON.stringify({ type: 'message', scenario: scenario.id, stage: message.stageId, agent: message.agentId, role: message.role, characters: message.text.length })); },
    });
    const accounting = integration.accounting();
    if (accounting.calls !== report.usage.modelCalls) throw new Error('Member/platform model-call accounting mismatch');
    const record = { scenario: scenario.id, directory, execution: report.execution, usageComplete: report.usageComplete, usage: report.usage, stages: report.stages.map(({ stageId, execution, error, artifacts, quality }) => ({ stageId, execution, error, artifacts, quality })), accounting };
    summaries.push(record); writeFileSync(join(config.outputDir, 'run-results.json'), JSON.stringify(summaries, null, 2));
    console.log(JSON.stringify({ type: 'scenario.end', ...record }));
  }
  summarizeSessions(config.outputDir);
} finally { process.removeListener('SIGINT', cancel); }
