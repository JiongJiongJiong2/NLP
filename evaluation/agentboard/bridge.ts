/** JSON stdin/stdout boundary: one environment decision per invocation. */
import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { parseConfig, readJson, PiRuntime, runExperiment, TraceRecorder, redact, type Task } from '../../src/index.js';
import { createBlackboardSystem, dispatcherAgent } from '../../src/strategies/soleil/blackboard/system.js';
import { createBoardMockStream } from '../../src/strategies/soleil/blackboard/mock.js';

function fixtureStream(task: Task, blackboard: boolean): StreamFn {
  let turn = 0;
  return (model) => {
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = { role: 'assistant', api: model.api, model: model.id, provider: model.provider,
      timestamp: Date.now(), stopReason: 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    turn++;
    const call = (name: string, args: Record<string, unknown>) => {
      message.stopReason = 'toolUse'; message.content.push({ type: 'toolCall', id: `fixture-${turn}`, name, arguments: args });
    };
    if (blackboard && turn === 1) call('board_read', {});
    else if (blackboard && turn === 2) call('board_claim', {});
    else if (blackboard && turn === 3) call('board_post', { content: `MOCK interface fixture for ${task.id}; requesting valid actions only.` });
    else message.content = [{ type: 'text', text: JSON.stringify({ action: 'check available actions' }) }];
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: message.stopReason === 'toolUse' ? 'toolUse' : 'stop', message });
    stream.end(); return stream;
  };
}

async function main() {
  if (existsSync('.env')) loadEnvFile('.env');
  const request = JSON.parse(readFileSync(0, 'utf8'));
  if (!['mock', 'ust'].includes(request.provider) || !['single', 'blackboard'].includes(request.system)) throw new Error('Invalid provider/system');
  if (typeof request.prompt !== 'string' || !request.prompt.trim() || request.prompt.length > 100000) throw new Error('Invalid environment prompt');
  if (!Number.isSafeInteger(request.maxModelCalls) || request.maxModelCalls < 1) throw new Error('Model budget must be positive');
  const config = parseConfig(readJson(request.provider === 'mock' ? 'configs/mock.json' : 'configs/ust.example.json'));
  config.maxModelCalls = request.maxModelCalls;
  config.maxTasks = 20;
  config.runtime.maxTurns = 6;
  config.runtime.timeoutMs = 30000;
  const task = { id: 'environment-action', prompt: request.prompt };
  const runId = `action-${randomUUID()}`;
  const trace = new TraceRecorder(runId, resolve(request.outputDir), [config.runtime.apiKey ?? '']);
  const blackboard = request.system === 'blackboard';
  if (blackboard) config.agents.push(structuredClone(dispatcherAgent));
  config.strategy = 'single';
  trace.writeJson('config.json', { ...config, strategyOverride: blackboard ? 'soleil-blackboard' : 'single' });
  trace.writeJson('tasks.json', [task]);
  const boardSystem = blackboard ? createBlackboardSystem([task], trace.emit) : undefined;
  const runtime = new PiRuntime(config.runtime, {
    createTools: boardSystem?.createTools,
    createMockStream: (agent, input) => {
      if (!boardSystem) return fixtureStream(input, false);
      return boardSystem.board.phase(input.id, agent.id).kind === 'work'
        ? fixtureStream(input, true) : createBoardMockStream(boardSystem.board, input, agent.id);
    },
  });
  const report = await runExperiment(config, [task], runtime, trace.emit, { runId, strategy: boardSystem?.strategy });
  trace.writeJson('report.json', report);
  if (boardSystem) writeFileSync(`${trace.directory}/board.json`, JSON.stringify(redact(boardSystem.board.snapshot(), [config.runtime.apiKey ?? '']), null, 2));
  let action: string | undefined;
  let error: string | undefined = report.results[0]?.error;
  if (report.status === 'success') {
    try {
      const raw = report.results[0]!.answer.trim().replace(/^```(?:json)?\s*\n?/, '').replace(/\n?```$/, '');
      const parsed = JSON.parse(raw);
      if (typeof parsed.action !== 'string' || !parsed.action.trim() || parsed.action.length > 500) throw new Error('Missing action');
      action = parsed.action.trim();
    } catch { error = 'Agent final answer must be a JSON object with a nonempty action string'; }
  }
  process.stdout.write(JSON.stringify({ ok: !!action, action, error, usage: report.usage,
    tokenUsageAvailable: request.provider === 'ust' && report.usage.totalTokens > 0,
    elapsedMs: report.elapsedMs, artifacts: trace.directory }) + '\n');
}
main().catch((error: unknown) => {
  process.stdout.write(JSON.stringify({ ok: false, infrastructureError: true,
    error: redact(error instanceof Error ? error.message : String(error), [process.env.UST_API_KEY ?? '']) }) + '\n');
  process.exitCode = 1;
});
