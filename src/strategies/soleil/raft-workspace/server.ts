import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { loadEnvFile } from 'node:process';
import { randomUUID } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { parseConfig, readJson, TraceRecorder, redact, runCollaboration, type EmitEvent, type Task } from '../../../index.js';
import type { CollaborationOptions } from '../../../collaboration/engine.js';
import { dispatcherAgent } from '../blackboard/system.js';
import { WorkspaceService, type WorkspaceMessage, type WorkspaceTask, type WorkspaceResult } from './workspace.js';
import { previewType } from './artifacts.js';
import { createUploadTools, MAX_UPLOAD_BYTES, uploadPrompt, validateUploadName } from './uploads.js';
import { WorkspaceDirectory, WorkspaceDirectoryError } from './workspace-directory.js';

const webRoot = new URL('./web/', import.meta.url);
function json(response: ServerResponse, status: number, value: unknown): void {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(value));
}
async function readBytes(request: IncomingMessage, maximum: number): Promise<Buffer> {
  if (Number(request.headers['content-length']) > maximum) { request.resume(); throw new Error('Request body is too large'); }
  const chunks: Buffer[] = []; let bytes = 0;
  for await (const part of request) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part);
    bytes += chunk.length;
    if (bytes > maximum) throw new Error('Request body is too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function readBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse((await readBytes(request, 50000)).toString('utf8') || '{}');
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Request body must be a JSON object');
  return value as Record<string, unknown>;
}

export function createWorkspaceService(statePath = '.cache/raft-workspace/state.json', hooks: Pick<CollaborationOptions, 'mockStream'> = {}): WorkspaceService {
  if (existsSync('.env')) loadEnvFile('.env');
  const raw = readJson('configs/collaboration.mock.json') as { runtime: Record<string, unknown> };
  if (!hooks.mockStream && process.env.RAFT_WORKSPACE_PROVIDER === 'ust') {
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
      prompt: (review ? `Independently review the actual saved artifacts and evidence for this request. Identify missing requirements and concrete defects. Distinguish model execution, syntax checks, and verified behavior; do not claim acceptance without evidence. Do not rebuild working files.\nRequest:\n${workspaceTask.prompt}\nWorker answer:\n${workspaceTask.answer ?? ''}` : workspaceTask.prompt) + uploadPrompt(service.uploads, workspaceTask.uploadIds),
      ...(review ? { agentId: 'worker-b' } : workspaceTask.assignedAgentId && workspaceTask.assignedAgentId !== dispatcherAgent.id ? { agentId: workspaceTask.assignedAgentId } : {}) };
    const runId = `workspace-${task.id}-${randomUUID().slice(0, 8)}`;
    const trace = new TraceRecorder(runId, config.outputDir, [config.runtime.apiKey ?? '']);
    trace.writeJson('config.json', config); trace.writeJson('tasks.json', [task]);
    const emitRuntime: EmitEvent = (type, data, scope) => { trace.emit(type, data, scope); emit(type, redact({ ...scope, ...data }, [config.runtime.apiKey ?? '']) as Record<string, unknown>); };
    const result = await runCollaboration(structuredClone(config), [task], {
      dispatcher: dispatcherAgent, workspaceRoot, runDirectory: trace.directory, runId, history,
      emit: emitRuntime, mockStream: hooks.mockStream,
      resumeFrom: workspaceTask.parentTaskId ? [workspaceTask.parentTaskId] : [],
      additionalTools: (agent, task) => createUploadTools(service.uploads, workspaceTask.uploadIds ?? [], agent, task, emitRuntime),
      askHuman: ({ agentId, text }, signal) => service.askHuman(workspaceTask.id, agentId, text, signal),
    });
    trace.writeJson('report.json', result.report); writeFileSync(join(trace.directory, 'boards.json'), JSON.stringify(redact(result.boards, [config.runtime.apiKey ?? '']), null, 2), { mode: 0o600 });
    const output = result.report.results[0];
    const failures = output?.failureCauses;
    return { answer: output?.answer || (output?.partialAnswer ? `Incomplete output from failed execution:\n${output.partialAnswer}` : ''), elapsedMs: result.report.elapsedMs,
      assignedAgentId: output?.agentId && output.agentId !== dispatcherAgent.id ? output.agentId : workspaceTask.assignedAgentId !== dispatcherAgent.id ? workspaceTask.assignedAgentId : undefined,
      dispatchReason: result.boards.at(-1)?.plan.reason,
      ...(output?.completion === 'partial' ? { partial: true } : {}),
      ...(result.report.status !== 'success' ? { error: failures?.length ? failures.map(failure => `${failure.taskId}: ${failure.error}`).join('\n') : output?.error ?? 'Task did not complete successfully' } : {}) };
  };
  service = new WorkspaceService({ path: statePath, artifactRoot: workspaceRoot, sanitizeText: (text) => redact(text, [config.runtime.apiKey ?? '']) as string,
    agents: config.agents.map(({ id, capabilities }) => ({ id, capabilities })), provider: config.runtime.provider, model: config.runtime.model,
    executeTask: (task, emit, history) => run(task, emit, history),
    reviewTask: (task, emit, history) => run(task, emit, history, true),
  });
  return service;
}

export function createWorkspaceServer(legacy = createWorkspaceService(), options: { createService?: (statePath: string) => WorkspaceService } = {}) {
  const directory = new WorkspaceDirectory(legacy, options.createService ?? createWorkspaceService);
  const catalog = (workspace?: ReturnType<WorkspaceDirectory['create']>) => ({ workspaces: directory.list(), defaultWorkspaceId: directory.defaultWorkspaceId, ...(workspace ? { workspace } : {}) });
  const workspaceName = (body: Record<string, unknown>) => {
    if (Object.keys(body).some(key => key !== 'name')) throw new WorkspaceDirectoryError('请仅提供工作区名称 name');
    return body.name;
  };
  return createServer(async (request, response) => {
    try {
      // URL() normalizes dot and backslash segments. Reject those before they
      // can turn an invalid scoped URL into a genuine legacy API request.
      const rawPath = (request.url ?? '/').split(/[?#]/, 1)[0]!;
      for (const segment of rawPath.split('/')) {
        const decoded = decodeURIComponent(segment);
        if (decoded === '.' || decoded === '..' || /[/\\\x00-\x1f\x7f]/.test(decoded)) throw new WorkspaceDirectoryError('工作区请求路径无效', 404);
      }
      const url = new URL(request.url ?? '/', 'http://localhost');
      if (request.method === 'POST' && request.headers.origin && request.headers.origin !== `http://${request.headers.host}`) return json(response, 403, { error: 'Cross-origin writes are not allowed' });
      if (url.pathname === '/api/workspaces') {
        if (request.method === 'GET') return json(response, 200, catalog());
        if (request.method === 'POST') return json(response, 201, catalog(directory.create(workspaceName(await readBody(request)))));
        return json(response, 404, { error: 'Not found' });
      }
      const scope = url.pathname.match(/^\/api\/workspaces\/([^/]+)(\/.*)?$/);
      let service = legacy;
      if (scope) {
        const id = decodeURIComponent(scope[1]!);
        service = directory.get(id);
        if (scope[2] === '/rename' && request.method === 'POST') return json(response, 200, catalog(directory.rename(id, workspaceName(await readBody(request)))));
        url.pathname = `/api${scope[2] ?? ''}`;
      }
      if (request.method === 'GET' && url.pathname === '/api/state') return json(response, 200, service.snapshot());
      if (request.method === 'POST' && url.pathname === '/api/uploads') {
        const name = validateUploadName(url.searchParams.get('name'));
        const file = await service.uploadFile(name, await readBytes(request, MAX_UPLOAD_BYTES));
        return json(response, 201, { file });
      }
      const uploadMatch = url.pathname.match(/^\/api\/uploads\/(upload-[0-9a-f-]{36})\/(original|text)$/);
      if (request.method === 'GET' && uploadMatch) {
        const id = uploadMatch[1]!, original = uploadMatch[2] === 'original', file = service.uploads.get(id);
        const content = original ? service.uploads.original(id) : service.uploads.text(id);
        response.writeHead(200, { 'content-type': original ? 'application/octet-stream' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
          ...(original ? { 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` } : {}) });
        response.end(content); return;
      }
      if (request.method === 'GET' && url.pathname === '/api/artifacts') return json(response, 200, service.snapshot().artifacts);
      if (request.method === 'GET' && url.pathname === '/api/artifacts.zip') {
        const taskId = url.searchParams.get('taskId') ?? undefined;
        const file = service.artifactBundle(taskId);
        response.writeHead(200, { 'content-type': 'application/zip', 'content-disposition': 'attachment; filename="agent-products.zip"', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
        response.end(file); return;
      }
      if (request.method === 'GET' && url.pathname === '/api/artifact') {
        const path = url.searchParams.get('path') ?? '';
        const file = service.artifact(path);
        const preview = url.searchParams.get('preview') === '1';
        response.writeHead(200, { 'content-type': preview ? previewType(path) : 'application/octet-stream', 'content-disposition': `${preview ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.split('/').at(-1) ?? 'artifact')}`, 'x-content-type-options': 'nosniff', 'cache-control': 'no-store',
          ...(preview ? { 'content-security-policy': "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'self'", 'referrer-policy': 'no-referrer' } : {}) });
        response.end(file); return;
      }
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
        return json(response, 202, service.postMessage(body.text, body.uploadIds as string[] | undefined));
      }
      const questionMatch = url.pathname.match(/^\/api\/questions\/(question-[a-zA-Z0-9_-]+)\/answer$/);
      if (request.method === 'POST' && questionMatch) {
        const body = await readBody(request);
        if (typeof body.answer !== 'string') return json(response, 400, { error: 'answer must be a string' });
        return json(response, 200, service.answerQuestion(questionMatch[1]!, body.answer, body.uploadIds as string[] | undefined));
      }
      const taskMatch = url.pathname.match(/^\/api\/tasks\/([a-zA-Z0-9_-]+)\/(review|decision|close|continue)$/);
      if (request.method === 'POST' && taskMatch) {
        const [, taskId, action] = taskMatch;
        if (action === 'review') return json(response, 202, service.requestReview(taskId!));
        if (action === 'continue') return json(response, 202, service.continueTask(taskId!));
        if (action === 'close') return json(response, 200, service.close(taskId!));
        const body = await readBody(request);
        if (body.decision !== 'approve' && body.decision !== 'changes') return json(response, 400, { error: 'decision must be approve or changes' });
        return json(response, 200, service.decide(taskId!, body.decision));
      }
      if (request.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
        response.end(readFileSync(new URL('index.html', webRoot))); return;
      }
      if (request.method === 'GET' && ['/workspace-client.js', '/app.js'].includes(url.pathname)) {
        response.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', 'x-content-type-options': 'nosniff' });
        response.end(readFileSync(new URL(url.pathname.slice(1), webRoot))); return;
      }
      json(response, 404, { error: 'Not found' });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Request failed';
      if (!response.headersSent) json(response, error instanceof WorkspaceDirectoryError ? error.status : message === 'Request body is too large' ? 413 : message === 'Unknown task' ? 404 : 400, { error: message });
      else response.end();
    }
  });
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const server = createWorkspaceServer();
  const port = Number(process.env.PORT ?? 4317);
  server.listen(port, '127.0.0.1', () => console.log(`blackboard running at http://127.0.0.1:${port}`));
}
