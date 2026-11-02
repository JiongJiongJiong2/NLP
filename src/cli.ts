import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { parseConfig, parseTasks, readJson } from './config.js';
import { runExperiment } from './core/runner.js';
import { PiRuntime } from './runtime/pi-runtime.js';
import { readTrace, redact, TraceRecorder } from './trace.js';

const help = `NLP multi-agent foundation (local)

  npm run demo
  npm start -- run --config configs/mock.json --tasks examples/tasks.json
  npm start -- doctor --config configs/ust.example.json
  npm start -- run --config configs/ust.example.json --tasks examples/ust-smoke.json
  npm run replay -- runs/<run-id>/events.jsonl

run options: --config PATH --tasks PATH [--output DIR] [--strategy single|round-robin]
Reads .env when present. doctor validates configuration only; it does not call the API.
Mock results verify plumbing, not model quality. No remote services used in demo.`;

async function main(): Promise<void> {
  if (existsSync('.env')) loadEnvFile('.env');
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === '--help' || command === 'help') { console.log(help); return; }
  if (!['run', 'doctor', 'replay'].includes(command)) throw new Error(`Unknown command: ${command}`);
  const { values, positionals } = parseArgs({ args, allowPositionals: true, options: {
    config: { type: 'string' }, tasks: { type: 'string' }, output: { type: 'string' }, strategy: { type: 'string' }, help: { type: 'boolean' },
  } });
  if (values.help) { console.log(help); return; }
  if (command === 'replay') {
    if (positionals.length !== 1) throw new Error('replay requires one events.jsonl path');
    const events = readTrace(positionals[0]!);
    for (const event of events) console.log(`${String(event.sequence).padStart(3)} ${event.type} ${event.agentId ?? ''} ${event.taskId ?? ''} ${JSON.stringify(event.data)}`);
    console.log(`Replayed ${events.length} local events; no model calls.`);
    return;
  }
  if (positionals.length) throw new Error('Unexpected positional arguments');
  const raw = readJson(values.config ?? 'configs/mock.json');
  const config = parseConfig(values.strategy ? { ...(raw as object), strategy: values.strategy } : raw);
  if (values.output) config.outputDir = values.output;
  if (command === 'doctor') {
    console.log(`Configuration valid: provider=${config.runtime.provider}, model=${config.runtime.model}, agents=${config.agents.length}. No API request made.`);
    return;
  }
  const tasks = parseTasks(readJson(values.tasks ?? 'examples/tasks.json'));
  const runId = `${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}`;
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  // Store only a redacted local snapshot. Secrets remain in memory and .env only.
  trace.writeJson('config.json', config);
  trace.writeJson('tasks.json', tasks);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    const report = await runExperiment(config, tasks, new PiRuntime(config.runtime), trace.emit, { signal: controller.signal, runId });
    trace.writeJson('report.json', report);
    console.log(`${config.runtime.provider === 'mock' ? '[MOCK / plumbing test] ' : ''}${report.status}: ${report.results.filter((r) => r.status === 'success').length}/${report.results.length} tasks executed successfully; ${report.usage.modelCalls} logical model calls, ${report.usage.toolCalls} tool calls.`);
    console.log(`Local artifacts: ${trace.directory}`);
    if (report.status !== 'success') process.exitCode = 1;
  } catch (error) {
    trace.emit('run.error', { error: error instanceof Error ? error.message : String(error) });
    console.error(`Failed run trace: ${trace.path}`);
    throw error;
  } finally {
    process.removeListener('SIGINT', cancel);
  }
}

main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
  process.exitCode = 1;
});
