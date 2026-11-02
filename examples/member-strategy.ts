/** Run from the repository root: npm run example:member. This is an offline SDK example. */
import { randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import {
  AgentRegistry,
  orderTasks,
  parseConfig,
  parseTasks,
  PiRuntime,
  readJson,
  runExperiment,
  TraceRecorder,
  type CollaborationStrategy,
  type TaskResult,
} from '../src/index.js';

// Replace only the strategy's decisions with your implementation. This example
// chooses the first capable registered agent; it makes no research claim.
export const memberStrategy: CollaborationStrategy = {
  id: 'member-example',
  async run(context) {
    const registry = new AgentRegistry(context.agents);
    const results: TaskResult[] = [];
    for (const task of orderTasks(context.tasks)) {
      const agent = registry.select(task);
      context.emit('member.example.dispatch', { strategyId: this.id }, { taskId: task.id, agentId: agent.id });
      results.push(await context.execute(task, agent));
    }
    return results;
  },
};

async function main(): Promise<void> {
  const config = parseConfig(readJson('configs/mock.json'), {});
  const tasks = parseTasks(readJson('examples/tasks.json'));
  const runId = `member-example-${Date.now()}-${randomUUID().slice(0, 8)}`;
  const trace = new TraceRecorder(runId, config.outputDir);
  // config.strategy remains the built-in fallback; the SDK option below selects
  // the custom implementation. Record that override rather than changing its enum.
  trace.writeJson('config.json', { ...config, strategyOverride: memberStrategy.id });
  trace.writeJson('tasks.json', tasks);
  const controller = new AbortController();
  const cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    const report = await runExperiment(config, tasks, new PiRuntime(config.runtime), trace.emit, {
      runId, signal: controller.signal, strategy: memberStrategy,
    });
    trace.writeJson('report.json', report);
    console.log(`[MOCK / SDK example] strategy=${report.strategy}, status=${report.status}, tasks=${report.results.length}, logicalModelCalls=${report.usage.modelCalls}`);
    console.log(`Local artifacts: ${trace.directory}`);
    if (report.status !== 'success') process.exitCode = 1;
  } catch (error) {
    trace.emit('run.error', { error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    process.removeListener('SIGINT', cancel);
  }
}

// Importing memberStrategy from another entry must not start the example run.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
