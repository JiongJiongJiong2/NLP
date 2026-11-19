import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson } from '../config.js';
import { PiRuntime } from '../runtime/pi-runtime.js';
import { redact } from '../trace.js';
import type { ScenarioAdapter, SessionOptions } from './contracts.js';
import { createScenarioDemoStream } from './demo.js';
import { loadScenarioPack, sha256 } from './pack.js';
import { createReferenceAdapter } from './reference.js';
import { recordStageReview, summarizeSessions } from './review.js';
import { runScenario } from './runner.js';

const help = `Shared scenario platform (local CLI)

  npm run scenario -- list
  npm run scenario:demo
  npm run scenario -- run --config configs/ust.example.json --system member-a --scenario software --cutoff 2026-11-15
  npm run scenario -- run ... --adapter examples/scenario-member.ts --materials PATH
  npm run scenario -- review --session RUN_DIR --stage task-1 --reviewer NAME --verdict passed --rubric FILE --evidence TEXT
  npm run scenario -- summary --input runs

run: --scenario software|newsroom|fund|all, --protocol live-human|controlled,
     --pack PATH, --output DIR. Custom adapters export createAdapter().
Default reference: four roles in order with shared conversation and files.
Controlled mode labels a different human protocol; it does not simulate a user.
Demo uses offline fixtures and cannot receive correctness scores.
All real API calls need local .env. No built-in web search or shell execution.`;

function required(value: string | undefined, name: string): string {
  if (!value?.trim()) throw new Error(`--${name} is required`);
  return value;
}
function gitMetadata(): Record<string, string | boolean> {
  try {
    return { revision: execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(), dirty: Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim()) };
  } catch { return { revision: 'unavailable', dirty: true }; }
}
async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || ['help', '--help'].includes(command)) { console.log(help); return; }
  if (existsSync('.env')) process.loadEnvFile('.env');
  if (command === 'review') {
    const { values } = parseArgs({ args, options: { session: { type: 'string' }, stage: { type: 'string' }, reviewer: { type: 'string' }, verdict: { type: 'string' }, rubric: { type: 'string' }, evidence: { type: 'string' } } });
    const verdict = required(values.verdict, 'verdict');
    if (verdict !== 'passed' && verdict !== 'failed') throw new Error('--verdict must be passed or failed');
    const input = { stageId: required(values.stage, 'stage'), reviewer: required(values.reviewer, 'reviewer'), verdict, evidence: required(values.evidence, 'evidence'), rubric: readFileSync(required(values.rubric, 'rubric'), 'utf8') } as const;
    if (JSON.stringify(redact(input, [process.env.UST_API_KEY ?? ''])) !== JSON.stringify(input)) throw new Error('Review must not contain credentials');
    console.log(`Manual review recorded: ${recordStageReview(required(values.session, 'session'), input)}`);
    return;
  }
  if (command === 'summary') {
    const { values } = parseArgs({ args, options: { input: { type: 'string' } } });
    const input = values.input ?? 'runs';
    const rows = summarizeSessions(input);
    console.log(`${rows.length} stage records. JSON: ${resolve(input, 'summary.json')}; CSV: ${resolve(input, 'summary.csv')}`);
    return;
  }
  if (!['list', 'run', 'demo'].includes(command)) throw new Error(`Unknown scenario command: ${command}`);
  const { values } = parseArgs({ args, options: {
    pack: { type: 'string' }, config: { type: 'string' }, system: { type: 'string' }, scenario: { type: 'string' }, cutoff: { type: 'string' },
    adapter: { type: 'string' }, materials: { type: 'string' }, output: { type: 'string' }, protocol: { type: 'string' },
  } });
  const packPath = values.pack ?? 'benchmarks/mid-test/pack.json';
  const { pack, hash } = loadScenarioPack(packPath);
  if (command === 'list') {
    console.log(`${pack.title} (${pack.id}@${pack.version})`);
    for (const scenario of pack.scenarios) console.log(`${scenario.id}: ${scenario.title}; ${scenario.agents.length} roles; ${scenario.stages.length} sequential stages`);
    console.log('No teacher-provided scorer. Quality remains pending until independent review.');
    return;
  }
  const demo = command === 'demo';
  const config = parseConfig(readJson(values.config ?? 'configs/mock.json'));
  if (demo && config.runtime.provider !== 'mock') throw new Error('Demo must remain offline');
  if (values.output) config.outputDir = values.output;
  const cutoff = demo ? values.cutoff ?? '2026-11-15' : required(values.cutoff, 'cutoff');
  const systemId = demo ? values.system ?? 'offline-demo' : required(values.system, 'system');
  const selected = values.scenario ?? 'all';
  const scenarios = selected === 'all' ? pack.scenarios : pack.scenarios.filter(s => s.id === selected);
  if (!scenarios.length) throw new Error(`Unknown scenario: ${selected}`);
  const protocol = config.runtime.provider === 'mock' ? 'mock-plumbing' : values.protocol ?? 'live-human';
  if (!['live-human', 'controlled', 'mock-plumbing'].includes(protocol)) throw new Error('Invalid --protocol');
  let factory = createReferenceAdapter;
  const provenance = gitMetadata();
  if (values.adapter) {
    const adapterPath = resolve(values.adapter);
    const module = await import(pathToFileURL(adapterPath).href) as { createAdapter?: () => ScenarioAdapter };
    if (typeof module.createAdapter !== 'function') throw new Error('Adapter must export createAdapter()');
    factory = module.createAdapter;
    provenance.adapterPath = values.adapter;
    provenance.adapterSha256 = sha256(readFileSync(adapterPath));
  }
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  const terminal = config.runtime.provider === 'mock' ? undefined : createInterface({ input: process.stdin, output: process.stdout });
  terminal?.on('SIGINT', cancel);
  let failed = false;
  try {
    for (const scenario of scenarios) {
      if (controller.signal.aborted) break;
      const options: SessionOptions = {
        systemId, packId: pack.id, packVersion: pack.version, packSha256: hash, informationCutoff: cutoff,
        protocol: protocol as SessionOptions['protocol'], signal: controller.signal, materials: values.materials, provenance,
        onMessage: message => { if (terminal && ['requester', 'agent', 'submission'].includes(message.role)) console.log(`\n[${scenario.id}/${message.stageId}/${message.agentId ?? message.role}]\n${message.text}`); },
        human: terminal ? async request => terminal.question(`[${scenario.id}/${request.stageId}/${request.agentId ?? 'system'}] ${request.text}\n> `, { signal: request.signal })
          : async () => 'MOCK requester fixture. No real requirements were clarified.',
        ...(demo ? { runtimeFactory: tools => new PiRuntime(config.runtime, { captureMessages: true, createTools: () => tools, createMockStream: () => createScenarioDemoStream() }) } : {}),
      };
      console.log(`${config.runtime.provider === 'mock' ? '[MOCK / plumbing test] ' : ''}Starting ${systemId}/${scenario.id}; adapter=${values.adapter ?? 'four-role-reference'}`);
      const { report, directory } = await runScenario(config, scenario, factory(), options);
      console.log(`${report.execution}; quality=pending; logicalModelCalls=${report.usage.modelCalls}; ${directory}`);
      failed ||= report.execution !== 'completed';
    }
  } finally { terminal?.close(); process.removeListener('SIGINT', cancel); }
  if (failed || controller.signal.aborted) process.exitCode = 1;
}

main().catch(error => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
  process.exitCode = 1;
});
