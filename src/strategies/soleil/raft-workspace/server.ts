import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { parseConfig, readJson, PiRuntime, runExperiment, TraceRecorder, type Task } from '../../../index.js';
import { createBlackboardSystem, dispatcherAgent } from '../blackboard/system.js';
import { createBoardMockStream } from '../blackboard/mock.js';
import { WorkspaceService, type WorkspaceTask, type WorkspaceResult } from './workspace.js';

const webRoot = new URL('./web/', import.meta.url);
function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  let body = '';
  for await (const part of request) {
    body += part;
    if (body.length > 20000) throw new Error('Request body is too large');
  }
  const value: unknown = JSON.parse(body || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Request body must be a JSON object');
  return value as Record<string, unknown>;
}

function makeRuntime(config: ReturnType<typeof parseConfig>, tasks: Task[], runId: string, onEvent: (type: string, data: Record<string, unknown>) => void) {
  if (config.agents.some((agent) => agent.id === dispatcherAgent.id)) throw new Error('Dispatcher ID collides with a worker');
  config.agents.push(structuredClone(dispatcherAgent));
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  trace.writeJson('config.json', config);
  trace.writeJson('tasks.json', tasks);
  const emit = (type: string, data: Record<string, unknown>, scope?: { taskId?: string; agentId?: string }) => {
    trace.emit(type, data, scope);
    onEvent(type, { ...scope, ...data });
  };
  const system = createBlackboardSystem(tasks, emit);
  const runtime = new PiRuntime(config.runtime, {
    createTools: system.createTools,
    createMockStream: (agent, task) => createBoardMockStream(system.board, task, agent.id),
  });
  return { trace, system, runtime, emit };
}

export function createWorkspaceService(statePath = '.cache/raft-workspace/state.json'): WorkspaceService {
  if (existsSync('.env')) loadEnvFile('.env');
  const raw = readJson(process.env.RAFT_WORKSPACE_PROVIDER === 'ust' ? 'configs/ust.example.json' : 'configs/mock.json');
  const config = parseConfig(raw);
  config.maxModelCalls = 60;
  config.maxTasks = 20;
  config.runtime.maxTurns = 6;
  const workers = [
    { id: dispatcherAgent.id, capabilities: [...dispatcherAgent.capabilities] },
    ...config.agents.map(({ id, capabilities }) => ({ id, capabilities })),
  ];
  const runTask = async (workspaceTask: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void): Promise<WorkspaceResult> => {
    const task: Task = { id: workspaceTask.id, prompt: workspaceTask.prompt,
      ...(workspaceTask.assignedAgentId ? { agentId: workspaceTask.assignedAgentId } : {}) };
    const runId = `workspace-${workspaceTask.id}-${randomUUID().slice(0, 8)}`;
    const { trace, system, runtime, emit: runEmit } = makeRuntime(structuredClone(config), [task], runId, emit);
    const report = await runExperiment({ ...config, agents: [...config.agents, structuredClone(dispatcherAgent)] }, [task], runtime, runEmit,
      { runId, strategy: system.strategy });
    trace.writeJson('report.json', report);
    const assignment = system.board.entry(task.id);
    return { answer: report.results[0]?.answer ?? '', elapsedMs: report.elapsedMs,
      ...(assignment.assignedAgentId ? { assignedAgentId: assignment.assignedAgentId } : {}),
      ...(assignment.dispatchReason ? { dispatchReason: assignment.dispatchReason } : {}),
      ...(report.status !== 'success' ? { error: report.results[0]?.error ?? 'Task did not complete successfully' } : {}) };
  };
  const reviewTask = async (task: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void): Promise<WorkspaceResult> => {
    const reviewer = config.agents.find((agent) => agent.id === 'worker-b');
    if (!reviewer) return { answer: '', elapsedMs: 0, error: 'No worker-b reviewer is configured' };
    const reviewConfig = structuredClone(config);
    reviewConfig.runtime.maxTurns = 4;
    const runId = `workspace-review-${task.id}-${randomUUID().slice(0, 8)}`;
    const { trace, runtime, runEmit } = makeReviewRuntime(reviewConfig, runId, emit);
    const result = await runtime.execute(reviewer, {
      id: `review-${task.id}`,
      prompt: `Review this completed task. Identify concrete correctness issues, missing requirements, and evidence. If the supplied answer is only a mock fixture, say that it cannot validate correctness.\n\nTask:\n${task.prompt}\n\nWorker answer:\n${task.answer ?? ''}`,
    }, { shared: {}, emit: runEmit });
    trace.writeJson('report.json', { taskId: task.id, reviewer: reviewer.id, result });
    return { answer: result.answer, elapsedMs: result.elapsedMs, ...(result.status !== 'success' ? { error: result.error ?? 'Review failed' } : {}) };
  };
  return new WorkspaceService({ path: statePath, agents: workers, provider: config.runtime.provider, model: config.runtime.model, executeTask: runTask, reviewTask });
}

function makeReviewRuntime(config: ReturnType<typeof parseConfig>, runId: string, onEvent: (type: string, data: Record<string, unknown>) => void) {
  const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
  trace.writeJson('config.json', config);
  const runEmit = (type: string, data: Record<string, unknown>, scope?: { taskId?: string; agentId?: string }) => {
    trace.emit(type, data, scope);
    onEvent(type, { ...scope, ...data });
  };
  const createMockStream = (): StreamFn => (model) => {
    const stream = createAssistantMessageEventStream();
    const message: AssistantMessage = { role: 'assistant', api: model.api, model: model.id, provider: model.provider,
      timestamp: Date.now(), stopReason: 'stop', content: [{ type: 'text', text: 'MOCK review fixture: the review flow ran offline. This is not an assessment of answer correctness.' }],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: 'stop', message });
    stream.end();
    return stream;
  };
  const runtime = new PiRuntime(config.runtime, { createMockStream });
  return { trace, runtime, runEmit };
}

export function createWorkspaceServer(service = createWorkspaceService()) {
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (request.method === 'GET' && url.pathname === '/api/state') return json(response, 200, service.snapshot());
      if (request.method === 'GET' && url.pathname === '/api/events') {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        response.write(`event: state\ndata: ${JSON.stringify(service.snapshot())}\n\n`);
        const unsubscribe = service.subscribe((event) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`));
        const heartbeat = setInterval(() => response.write(': keep-alive\n\n'), 20000);
        request.on('close', () => { unsubscribe(); clearInterval(heartbeat); });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/messages') {
        const body = await readBody(request);
        if (typeof body.text !== 'string') return json(response, 400, { error: 'text must be a string' });
        return json(response, 202, service.postMessage(body.text));
      }
      const taskMatch = url.pathname.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/(review|decision|close)$/);
      if (request.method === 'POST' && taskMatch) {
        const [, taskId, action] = taskMatch;
        if (action === 'review') return json(response, 202, service.requestReview(taskId!));
        if (action === 'close') return json(response, 200, service.close(taskId!));
        const body = await readBody(request);
        if (body.decision !== 'approve' && body.decision !== 'changes') return json(response, 400, { error: 'decision must be approve or changes' });
        return json(response, 200, service.decide(taskId!, body.decision));
      }
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        response.end(readFileSync(new URL('index.html', webRoot)));
        return;
      }
      json(response, 404, { error: 'Not found' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      json(response, message === 'Unknown task' ? 404 : 400, { error: message });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const server = createWorkspaceServer();
  const port = Number(process.env.PORT ?? 4317);
  server.listen(port, '127.0.0.1', () => console.log(`Raft-style workspace running at http://127.0.0.1:${port}`));
}
