import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { parseConfig, parseTasks, PiRuntime, readJson, redact, runExperiment, TraceRecorder } from '../src/index.js';
import { createCommitteeStrategy } from '../src/strategies/mediator/strategy.js';
import { committeeMockRuntime } from '../src/strategies/mediator/mock-runtime.js';

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { config: { type: 'string' }, tasks: { type: 'string' } } });
  if (existsSync('.env')) loadEnvFile('.env');
  const config = parseConfig(readJson(values.config ?? 'configs/mediator/mock.json'));
  const tasks = parseTasks(readJson(values.tasks ?? 'examples/mediator-tasks.json'));
  const options = { mediatorId: 'mediator', participantIds: ['performance', 'security', 'cost'], maxRounds: 3 };
  const strategy = createCommitteeStrategy(options);
  const runId = `mediator-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  trace.writeJson('config.json', { ...config, strategyOverride: strategy.id, mediatorOptions: options });
  trace.writeJson('tasks.json', tasks);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    const runtime = config.runtime.provider === 'mock' ? committeeMockRuntime : new PiRuntime(config.runtime);
    const report = await runExperiment(config, tasks, runtime, trace.emit,
      { runId, strategy, signal: controller.signal });
    trace.writeJson('report.json', report);
    console.log(`[${config.runtime.provider === 'mock' ? 'MOCK / plumbing test' : 'UST / execution only'}] ${report.strategy}: ${report.status}; logicalModelCalls=${report.usage.modelCalls}`);
    console.log(`Local artifacts: ${trace.directory}`);
    if (report.status !== 'success') process.exitCode = 1;
  } catch (error) {
    trace.emit('run.error', { error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    process.removeListener('SIGINT', cancel);
  }
}

main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
  process.exitCode = 1;
});
