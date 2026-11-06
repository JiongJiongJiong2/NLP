import { existsSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { parseConfig, parseTasks, PiRuntime, readJson, runExperiment, TraceRecorder, redact } from '../src/index.js';
import { createBlackboardSystem, dispatcherAgent } from '../src/strategies/soleil/blackboard/system.js';
import { createBoardMockStream } from '../src/strategies/soleil/blackboard/mock.js';

async function main() {
  if (existsSync('.env')) loadEnvFile('.env');
  const { values } = parseArgs({ options: { config: { type: 'string' }, tasks: { type: 'string' }, output: { type: 'string' } } });
  const config = parseConfig(readJson(values.config ?? 'configs/mock.json'));
  const tasks = parseTasks(readJson(values.tasks ?? 'examples/tasks.json'));
  if (config.agents.some((agent) => agent.id === dispatcherAgent.id)) throw new Error('Dispatcher ID collides with a configured worker');
  // Reuse the main-branch worker prompts/capabilities and shared runtime configuration.
  config.agents.push(structuredClone(dispatcherAgent));
  if (values.output) config.outputDir = values.output;
  const runId = `blackboard-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  trace.writeJson('config.json', { ...config, strategyOverride: 'soleil-blackboard' });
  trace.writeJson('tasks.json', tasks);
  const system = createBlackboardSystem(tasks, trace.emit);
  const runtime = new PiRuntime(config.runtime, {
    createTools: system.createTools,
    createMockStream: (agent, task) => createBoardMockStream(system.board, task, agent.id),
  });
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    const report = await runExperiment(config, tasks, runtime, trace.emit, { runId, signal: controller.signal, strategy: system.strategy });
    trace.writeJson('report.json', report);
    writeFileSync(`${trace.directory}/board.json`, `${JSON.stringify(redact(system.board.snapshot(), [config.runtime.apiKey ?? '']), null, 2)}\n`);
    console.log(`${config.runtime.provider === 'mock' ? '[MOCK / plumbing only] ' : ''}Blackboard ${report.status}; ${report.usage.modelCalls} logical model calls (includes dispatcher and bids).`);
    for (const entry of system.board.snapshot().tasks) console.log(`${entry.task.id}: ${entry.status}, owner=${entry.ownerAgentId ?? '-'}, bids=${entry.bids.map((bid) => `${bid.agentId}:${bid.score}`).join(', ')}`);
    console.log(`Artifacts: ${trace.directory}`);
    if (report.status !== 'success') process.exitCode = 1;
  } finally { process.removeListener('SIGINT', cancel); }
}

main().catch((error: unknown) => {
  console.error(redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']));
  process.exitCode = 1;
});
