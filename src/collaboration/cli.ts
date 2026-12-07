import { existsSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { join, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parseConfig, parseTasks, readJson } from '../config.js';
import { TraceRecorder, redact } from '../trace.js';
import { dispatcherAgent } from '../strategies/soleil/blackboard/system.js';
import { runCollaboration } from './engine.js';

async function main() {
  if (existsSync('.env')) loadEnvFile('.env');
  const { values } = parseArgs({ options: {
    config: { type: 'string', default: 'configs/collaboration.mock.json' }, tasks: { type: 'string', default: 'examples/tasks.json' },
    workspace: { type: 'string', default: '.cache/collaboration/artifacts' }, interactive: { type: 'boolean', default: false }, fusion: { type: 'boolean', default: false },
    'context-pool': { type: 'boolean', default: false },
  } });
  const config = parseConfig(readJson(values.config));
  config.callPolicy ??= 'record-only';
  const tasks = parseTasks(readJson(values.tasks));
  const dispatcher = config.agents.find((agent) => agent.capabilities.includes('dispatch')) ?? structuredClone(dispatcherAgent);
  const registered = config.agents.find((agent) => agent.id === dispatcher.id);
  if (registered && !registered.capabilities.includes('dispatch')) throw new Error('Default dispatcher ID collides with a worker; configure a role with the dispatch capability.');
  if (!registered) config.agents.push(dispatcher);
  const runId = `collaboration-${Date.now()}-${randomUUID().slice(0, 6)}`;
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  trace.writeJson('config.json', { ...config, fusion: values.fusion, contextPool: values['context-pool'] }); trace.writeJson('tasks.json', tasks);
  const controller = new AbortController(), cancel = () => controller.abort();
  process.once('SIGINT', cancel);
  try {
    const { report, boards } = await runCollaboration(config, tasks, {
      runId, dispatcher, workspaceRoot: resolve(values.workspace), runDirectory: trace.directory,
      emit: trace.emit, signal: controller.signal, fusion: values.fusion, contextPool: values['context-pool'],
      askHuman: values.interactive ? async ({ agentId, text }, signal) => {
        const input = createInterface({ input: process.stdin, output: process.stdout });
        try { return await input.question(`\n${agentId}: ${text}\nYour answer: `, { signal }); } finally { input.close(); }
      } : undefined,
    });
    trace.writeJson('report.json', report); writeFileSync(join(trace.directory, 'boards.json'), JSON.stringify(redact(boards, [config.runtime.apiKey ?? '']), null, 2), { mode: 0o600 });
    console.log(JSON.stringify({ runtimeStatus: report.status, validatedCorrectness: null, modelCalls: report.usage.modelCalls, directory: trace.directory }));
    if (report.status !== 'success') process.exitCode = 1;
  } finally { process.removeListener('SIGINT', cancel); }
}
main().catch((error: unknown) => { console.error(error instanceof Error ? error.message : 'Collaboration failed'); process.exitCode = 1; });
