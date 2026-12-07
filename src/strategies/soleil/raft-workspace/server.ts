import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { parseConfig, readJson, TraceRecorder, redact, runCollaboration, type Task } from '../../../index.js';
import { dispatcherAgent } from '../blackboard/system.js';
import { readRunArtifact, readRunView } from './run-view.js';
import { WorkspaceService, type WorkspaceMessage, type WorkspaceTask, type WorkspaceResult } from './workspace.js';

const webRoot = new URL('./web/', import.meta.url);
function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []; let bytes = 0;
  for await (const part of request) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    bytes += chunk.length;
    if (bytes > 50000) throw new Error('Request body is too large');
    chunks.push(chunk);
  }
  const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Request body must be a JSON object');
  return value as Record<string, unknown>;
}

interface WorkspaceRunOptions {
  fusion?: boolean;
  contextPool?: boolean;
  streamIdleTimeoutMs?: number;
  provider?: 'mock' | 'ust';
}

export function createWorkspaceService(statePath = '.cache/raft-workspace/state.json', options: WorkspaceRunOptions = {}): WorkspaceService {
  if (existsSync('.env')) loadEnvFile('.env');
  const { provider, ...runOptions } = options;
  const raw = readJson('configs/collaboration.mock.json') as { runtime: Record<string, unknown> };
  if ((provider ?? process.env.RAFT_WORKSPACE_PROVIDER) === 'ust') {
    raw.runtime.provider = 'ust';
    // Inherit the live provider's output/context defaults rather than the mock allowance.
    delete raw.runtime.maxOutputTokens; delete raw.runtime.contextWindow;
  }
  const config = parseConfig(raw);
  config.agents.push(structuredClone(dispatcherAgent));
  const workspaceRoot = resolve(dirname(statePath), 'artifacts');
  let service: WorkspaceService;
  const run = async (workspaceTask: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void, history: WorkspaceMessage[], review = false): Promise<WorkspaceResult> => {
    const task: Task = { id: review ? `review-${workspaceTask.id}-${randomUUID().slice(0, 8)}` : workspaceTask.id,
      prompt: review ? `Independently review the actual saved artifacts and evidence for this request. Identify missing requirements and concrete defects. Distinguish model execution, syntax checks, and verified behavior; do not claim acceptance without evidence. Do not rebuild working files.\nRequest:\n${workspaceTask.prompt}\nWorker answer:\n${workspaceTask.answer ?? ''}` : workspaceTask.prompt,
      ...(review ? { agentId: 'worker-b' } : workspaceTask.assignedAgentId && workspaceTask.assignedAgentId !== dispatcherAgent.id ? { agentId: workspaceTask.assignedAgentId } : {}) };
    const runId = `workspace-${task.id}-${randomUUID().slice(0, 8)}`;
    const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
    trace.writeJson('config.json', config); trace.writeJson('tasks.json', [task]);
    const result = await runCollaboration(structuredClone(config), [task], {
      ...runOptions, dispatcher: dispatcherAgent, workspaceRoot, runDirectory: trace.directory, runId, history,
      emit: (type, data, scope) => { trace.emit(type, data, scope); emit(type, redact({ ...scope, ...data }, [config.runtime.apiKey ?? '']) as Record<string, unknown>); },
      askHuman: ({ agentId, text }, signal) => service.askHuman(workspaceTask.id, agentId, text, signal),
    });
    trace.writeJson('report.json', result.report); writeFileSync(join(trace.directory, 'boards.json'), JSON.stringify(redact(result.boards, [config.runtime.apiKey ?? '']), null, 2), { mode: 0o600 });
    const output = result.report.results[0];
    return { answer: output?.answer || (output?.partialAnswer ? `Incomplete output from failed execution:\n${output.partialAnswer}` : ''), elapsedMs: result.report.elapsedMs,
      assignedAgentId: output?.agentId && output.agentId !== dispatcherAgent.id ? output.agentId : workspaceTask.assignedAgentId !== dispatcherAgent.id ? workspaceTask.assignedAgentId : undefined,
      dispatchReason: result.boards.at(-1)?.plan.reason,
      ...(result.report.status !== 'success' ? { error: output?.error ?? 'Task did not complete successfully' } : {}) };
  };
  service = new WorkspaceService({ path: statePath, artifactRoot: workspaceRoot, sanitizeText: (text) => redact(text, [config.runtime.apiKey ?? '']) as string,
    agents: config.agents.map(({ id, capabilities }) => ({ id, capabilities })), provider: config.runtime.provider, model: config.runtime.model,
    executeTask: (task, emit, history) => run(task, emit, history),
    reviewTask: (task, emit, history) => run(task, emit, history, true),
  });
  return service;
}

function streamRun(response: ServerResponse, directory: string, following: boolean): void {
  let previous = JSON.stringify(readRunView(directory, following));
  response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
  response.write(`event: state\ndata: ${previous}\n\n`);
  let lastSent = Date.now();
  const timer = setInterval(() => {
    if (response.writableNeedDrain) return;
    try {
      const next = JSON.stringify(readRunView(directory, following));
      if (next !== previous) {
        response.write(`event: state\ndata: ${next}\n\n`);
        previous = next;
        lastSent = Date.now();
      } else if (Date.now() - lastSent >= 20000) {
        response.write(': keep-alive\n\n');
        lastSent = Date.now();
      }
    } catch {
      response.end();
    }
  }, 1000);
  response.once('close', () => clearInterval(timer));
}

export function createWorkspaceServer(service?: WorkspaceService, runDirectory?: string, following = false) {
  const workspace = runDirectory ? undefined : service ?? createWorkspaceService();
  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (request.method === 'POST' && request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) return json(response, 403, { error: 'Cross-origin writes are not allowed' });
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        response.end(readFileSync(new URL('index.html', webRoot))); return;
      }
      if (request.method === 'GET' && url.pathname === '/api/run') {
        if (!runDirectory) { response.writeHead(204).end(); return; }
        return json(response, 200, readRunView(runDirectory, following));
      }
      if (runDirectory && request.method === 'GET') {
        if (url.pathname === '/api/run/events') return streamRun(response, runDirectory, following);
        if (url.pathname === '/api/run/artifact') {
          const path = url.searchParams.get('path') ?? '';
          let file: Buffer;
          try { file = readRunArtifact(runDirectory, path); }
          catch { return json(response, 404, { error: 'Artifact is unavailable' }); }
          const inline = url.searchParams.get('view') === '1' && /\.(md|txt|csv|json|log)$/i.test(path);
          const name = encodeURIComponent(path.split(/[\\/]/).at(-1) ?? 'artifact');
          response.writeHead(200, { 'content-type': inline ? 'text/plain; charset=utf-8' : 'application/octet-stream',
            'content-disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${name}`,
            'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
          response.end(file); return;
        }
      }
      if (!workspace) return json(response, 404, { error: 'Not found' });
      if (request.method === 'GET' && url.pathname === '/api/state') return json(response, 200, workspace.snapshot());
      if (request.method === 'GET' && url.pathname === '/api/artifacts') return json(response, 200, workspace.snapshot().artifacts);
      if (request.method === 'GET' && url.pathname === '/api/artifact') {
        const path = url.searchParams.get('path') ?? '';
        const file = workspace.artifact(path);
        response.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(path.split('/').at(-1) ?? 'artifact')}`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
        response.end(file); return;
      }
      if (request.method === 'GET' && url.pathname === '/api/events') {
        response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        response.write(`event: state\ndata: ${JSON.stringify(workspace.snapshot())}\n\n`);
        const unsubscribe = workspace.subscribe((event) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event.data)}\n\n`));
        const heartbeat = setInterval(() => response.write(': keep-alive\n\n'), 20000);
        request.on('close', () => { unsubscribe(); clearInterval(heartbeat); });
        return;
      }
      if (request.method === 'POST' && url.pathname === '/api/messages') {
        const body = await readBody(request);
        if (typeof body.text !== 'string') return json(response, 400, { error: 'text must be a string' });
        return json(response, 202, workspace.postMessage(body.text));
      }
      const questionMatch = url.pathname.match(/^\/api\/questions\/(question-[a-zA-Z0-9_-]+)\/answer$/);
      if (request.method === 'POST' && questionMatch) {
        const body = await readBody(request);
        if (typeof body.answer !== 'string') return json(response, 400, { error: 'answer must be a string' });
        return json(response, 200, workspace.answerQuestion(questionMatch[1]!, body.answer));
      }
      const taskMatch = url.pathname.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/(review|decision|close|continue)$/);
      if (request.method === 'POST' && taskMatch) {
        const [, taskId, action] = taskMatch;
        if (action === 'review') return json(response, 202, workspace.requestReview(taskId!));
        if (action === 'continue') return json(response, 202, workspace.continueTask(taskId!));
        if (action === 'close') return json(response, 200, workspace.close(taskId!));
        const body = await readBody(request);
        if (body.decision !== 'approve' && body.decision !== 'changes') return json(response, 400, { error: 'decision must be approve or changes' });
        return json(response, 200, workspace.decide(taskId!, body.decision));
      }
      json(response, 404, { error: 'Not found' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      json(response, message === 'Unknown task' ? 404 : 400, { error: message });
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: {
    'run-dir': { type: 'string' }, follow: { type: 'boolean' }, fusion: { type: 'boolean' }, school: { type: 'boolean' },
  } });
  const runDirectory = values['run-dir'] ? resolve(values['run-dir']) : undefined;
  if ((values.fusion && runDirectory) || (values.school && !values.fusion) || (values.follow && !runDirectory)) {
    throw new Error('Use --fusion [--school] to run the framework or --run-dir <path> [--follow] to view a recorded run.');
  }
  const service = values.fusion ? createWorkspaceService(
    `.cache/course-workspace/${values.school ? 'school' : 'mock'}/state.json`,
    { fusion: true, contextPool: true, streamIdleTimeoutMs: 0, provider: values.school ? 'ust' : 'mock' },
  ) : undefined;
  const server = createWorkspaceServer(service, runDirectory, values.follow);
  const port = Number(process.env.PORT ?? 4317);
  server.listen(port, '127.0.0.1', () => console.log(`Raft-style workspace running at http://127.0.0.1:${port}`));
}
