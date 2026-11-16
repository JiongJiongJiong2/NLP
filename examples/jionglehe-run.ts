import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { parseConfig, readJson, loadScenarioPack, runScenario, redact } from '../src/index.js';
import { createJiongleHeAdapter } from '../src/strategies/jionglehe/adapter.js';
import { createJiongleHeRuntime } from '../src/strategies/jionglehe/runtime.js';
import { createJiongleHeV2Adapter } from '../src/strategies/jionglehe/v2/adapter.js';

/** Live entry is explicit; never used by demo or CI. Every model call uses Pi. */
async function main() {
  const { values } = parseArgs({ options: {
    help: { type: 'boolean' }, cutoff: { type: 'string' }, scenario: { type: 'string' },
    config: { type: 'string' }, materials: { type: 'string' }, 'no-memory': { type: 'boolean' },
    version: { type: 'string' }, 'no-replan': { type: 'boolean' }, 'no-context': { type: 'boolean' }, 'no-routing': { type: 'boolean' },
  } });
  if (values.help) {
    console.log('npm run jionglehe:run -- --cutoff YYYY-MM-DD [--scenario software|newsroom|fund|all] [--config PATH] [--materials DIR] [--no-memory] [--version v1|v2]');
    console.log('V2: --no-replan, --no-context, --no-routing independently disable architecture features. npm run jionglehe:v2 -- --help');
    console.log('Uses real DeepSeek/HKGAI calls and terminal requester replies. Built-in tools only read/write files; no search, shell or Git execution.');
    return;
  }
  const version = values.version ?? 'v1';
  if (version !== 'v1' && version !== 'v2') throw new Error('--version must be v1 or v2');
  if (version === 'v1' && (values['no-replan'] || values['no-context'] || values['no-routing'])) throw new Error('Architecture feature flags require --version v2');
  if (!values.cutoff) throw new Error('Declare --cutoff YYYY-MM-DD before making API calls');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = parseConfig(readJson(values.config ?? 'configs/jionglehe/ust.example.json'));
  if (config.runtime.provider !== 'ust') throw new Error('For mock execution use npm run jionglehe:demo');
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const selected = values.scenario ?? 'software';
  const scenarios = pack.scenarios.filter(s => selected === 'all' || selected === s.id);
  if (!scenarios.length) throw new Error('Unknown scenario');
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  const terminal = createInterface({ input: process.stdin, output: process.stdout });
  let revision = 'unavailable'; let dirty = true;
  try {
    revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    dirty = Boolean(execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim());
  } catch { /* Explicit unavailable provenance for checkouts without git. */ }
  try {
    console.log(`Real API run. Per scenario: ${config.maxTasks} executions, ${config.maxModelCalls} logical calls maximum. Independent quality remains pending.`);
    for (const scenario of scenarios) {
      controller.signal.throwIfAborted();
      const featureOptions = { useMemory: !values['no-memory'], dynamicPlan: !values['no-replan'],
        scopedContext: !values['no-context'], cooperationRouting: !values['no-routing'] };
      const adapter = version === 'v2' ? createJiongleHeV2Adapter(featureOptions) : createJiongleHeAdapter(featureOptions);
      const result = await runScenario(config, scenario, adapter, {
        systemId: 'JiongleHe', packId: pack.id, packVersion: pack.version, packSha256: hash,
        protocol: 'live-human', informationCutoff: values.cutoff, signal: controller.signal,
        ...(values.materials ? { materials: values.materials } : {}),
        provenance: { revision, dirty, member: adapter.id, memoryEnabled: featureOptions.useMemory,
          dynamicPlan: version === 'v2' && featureOptions.dynamicPlan, scopedContext: version === 'v2' && featureOptions.scopedContext,
          cooperationRouting: version === 'v2' && featureOptions.cooperationRouting, toolPolicy: 'controller-human-only-v1' },
        human: request => terminal.question(`\n${request.text}\n> `, request.signal ? { signal: request.signal } : {}),
        // Remove direct human tool: only bounded adapter requests reach the requester.
        runtimeFactory: tools => createJiongleHeRuntime(config.runtime, tools),
      });
      console.log(`${scenario.id}: ${result.report.execution}; quality=pending; ${result.directory}`);
      if (result.report.execution !== 'completed') process.exitCode = 1;
    }
  } finally { terminal.close(); process.removeListener('SIGINT', cancel); }
}

main().catch(error => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
  process.exitCode = 1;
});
