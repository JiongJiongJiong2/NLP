import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';

export type WorkspaceTaskStatus = 'queued' | 'working' | 'awaiting_review' | 'reviewing' | 'awaiting_approval' | 'needs_changes' | 'approved' | 'closed' | 'failed';
export interface WorkspaceMessage {
  id: string;
  authorId: string;
  authorName: string;
  kind: 'human' | 'agent' | 'system';
  text: string;
  taskId?: string;
  createdAt: string;
}
export interface WorkspaceTask {
  id: string;
  title: string;
  prompt: string;
  assignedAgentId?: string;
  dispatchReason?: string;
  status: WorkspaceTaskStatus;
  answer?: string;
  review?: string;
  elapsedMs?: number;
  error?: string;
  createdAt: string;
}
export interface WorkspaceSnapshot {
  messages: WorkspaceMessage[];
  tasks: WorkspaceTask[];
  agents: { id: string; capabilities: string[] }[];
  provider: 'mock' | 'ust';
  model: string;
}
export interface WorkspaceResult { answer: string; elapsedMs: number; assignedAgentId?: string; dispatchReason?: string; error?: string }
interface PersistedState { version: 1; messages: WorkspaceMessage[]; tasks: WorkspaceTask[] }
interface WorkspaceOptions {
  path: string;
  agents: { id: string; capabilities: string[] }[];
  provider: 'mock' | 'ust';
  model: string;
  executeTask(task: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void): Promise<WorkspaceResult>;
  reviewTask(task: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void): Promise<WorkspaceResult>;
}

function load(path: string): PersistedState {
  if (!existsSync(path)) return { version: 1, messages: [], tasks: [] };
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as PersistedState;
  if (parsed.version !== 1 || !Array.isArray(parsed.messages) || !Array.isArray(parsed.tasks)) throw new Error('Workspace state file has an unsupported format');
  return parsed;
}

export class WorkspaceService {
  private readonly state: PersistedState;
  private readonly listeners = new Set<(event: { type: string; data: unknown }) => void>();
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly options: WorkspaceOptions) {
    options.path = resolve(options.path);
    this.state = load(options.path);
  }

  snapshot(): WorkspaceSnapshot {
    return structuredClone({ ...this.state, agents: this.options.agents, provider: this.options.provider, model: this.options.model });
  }

  subscribe(listener: (event: { type: string; data: unknown }) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private save(): void {
    mkdirSync(dirname(this.options.path), { recursive: true });
    const temporary = `${this.options.path}.${process.pid}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600 });
    renameSync(temporary, this.options.path);
  }

  private emit(type: string, data: unknown): void {
    for (const listener of this.listeners) listener({ type, data });
    if (type === 'state') return;
    for (const listener of this.listeners) listener({ type: 'state', data: this.snapshot() });
  }

  private addMessage(authorId: string, authorName: string, kind: WorkspaceMessage['kind'], text: string, taskId?: string): void {
    this.state.messages.push({ id: randomUUID(), authorId, authorName, kind, text, ...(taskId ? { taskId } : {}), createdAt: new Date().toISOString() });
    this.save();
    this.emit('message', this.state.messages.at(-1));
  }

  private schedule(work: () => Promise<void>): void {
    const next = this.queue.then(work);
    this.queue = next.catch((error: unknown) => {
      this.addMessage('workspace', 'Workspace', 'system', `Background action failed: ${error instanceof Error ? error.message : 'unknown error'}`);
    });
  }

  async waitForIdle(): Promise<void> { await this.queue; }

  postMessage(rawText: string): WorkspaceSnapshot {
    const text = rawText.trim();
    if (!text || text.length > 10000) throw new Error('Message must contain 1 to 10000 characters');
    this.addMessage('human', 'You', 'human', text);
    const mention = text.match(/@([a-zA-Z0-9_-]+)/)?.[1];
    if (!mention || !this.options.agents.some((agent) => agent.id === mention)) return this.snapshot();
    const id = `task-${randomUUID().slice(0, 8)}`;
    const prompt = text.replace(new RegExp(`@${mention}\\b`, 'g'), '').trim() || text;
    const assignedAgentId = mention === 'board-dispatcher' ? undefined : mention;
    const task: WorkspaceTask = { id, title: prompt.slice(0, 100), prompt, ...(assignedAgentId ? { assignedAgentId } : {}), status: 'queued', createdAt: new Date().toISOString() };
    this.state.tasks.unshift(task);
    this.save();
    this.emit('task.created', task);
    this.schedule(async () => {
      task.status = 'working'; this.save(); this.emit('task.updated', task);
      this.addMessage('board-dispatcher', '派发 Agent', 'agent', `收到任务，正在读取共享任务板并选择合适的 Worker${assignedAgentId ? `（人工指定 @${assignedAgentId}）` : ''}。`, id);
      try {
        const result = await this.options.executeTask(structuredClone(task), (type, data) => {
          this.emit(type, { taskId: id, ...data });
          if (type === 'member.soleil.blackboard.published' && typeof data.assignedAgentId === 'string') {
            task.assignedAgentId = data.assignedAgentId;
            task.dispatchReason = typeof data.reason === 'string' ? data.reason : undefined;
            this.save(); this.emit('task.updated', task);
            this.addMessage('board-dispatcher', '派发 Agent', 'agent', `已将任务发布到 @${task.assignedAgentId}。派发依据：${task.dispatchReason ?? '未提供'}`, id);
          }
        });
        task.answer = result.answer; task.elapsedMs = result.elapsedMs;
        task.assignedAgentId = result.assignedAgentId ?? task.assignedAgentId;
        task.dispatchReason = result.dispatchReason ?? task.dispatchReason;
        if (result.error) { task.error = result.error; task.status = 'failed'; }
        else task.status = 'awaiting_review';
        this.save(); this.emit('task.updated', task);
        this.addMessage(task.assignedAgentId ?? 'board-dispatcher', task.assignedAgentId ?? '派发 Agent', 'agent', result.answer || result.error || 'Task failed without a response.', id);
        if (result.error) this.addMessage('workspace', 'Workspace', 'system', `Task failed: ${result.error}`, id);
        else this.addMessage('workspace', 'Workspace', 'system', 'Work is ready. Request a peer review, then approve it or return it for changes.', id);
      } catch (error) {
        task.status = 'failed'; task.error = error instanceof Error ? error.message : 'Task execution failed';
        this.save(); this.emit('task.updated', task);
        this.addMessage('workspace', 'Workspace', 'system', `Task failed: ${task.error}`, id);
      }
    });
    return this.snapshot();
  }

  requestReview(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (task.status !== 'awaiting_review' && task.status !== 'needs_changes') throw new Error('Task is not ready for review');
    task.status = 'reviewing'; this.save(); this.emit('task.updated', task);
    this.addMessage('human', 'You', 'human', `Requested a peer review from @worker-b.`, task.id);
    this.schedule(async () => {
      try {
        const result = await this.options.reviewTask(structuredClone(task), (type, data) => this.emit(type, { taskId, ...data }));
        task.review = result.answer; task.status = result.error ? 'awaiting_review' : 'awaiting_approval';
        if (result.error) task.error = result.error;
        this.save(); this.emit('task.updated', task);
        this.addMessage('worker-b', 'worker-b · reviewer', 'agent', result.answer || result.error || 'Review did not return a result.', taskId);
        if (!result.error) this.addMessage('workspace', 'Workspace', 'system', 'Review is complete. Your approval is required to close this task.', taskId);
      } catch (error) {
        task.status = 'awaiting_review'; task.error = error instanceof Error ? error.message : 'Review failed';
        this.save(); this.emit('task.updated', task);
        this.addMessage('workspace', 'Workspace', 'system', `Review failed: ${task.error}`, taskId);
      }
    });
    return this.snapshot();
  }

  decide(taskId: string, decision: 'approve' | 'changes'): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (task.status !== 'awaiting_approval') throw new Error('Task is waiting for a peer review before human approval');
    if (decision === 'approve') {
      task.status = 'approved';
      this.addMessage('human', 'You', 'human', 'Approved the work.', taskId);
      this.addMessage('workspace', 'Workspace', 'system', 'Task approved. Close it when you are ready.', taskId);
    } else {
      task.status = 'needs_changes';
      this.addMessage('human', 'You', 'human', 'Returned the work for changes. Send a follow-up and mention an Agent to create the next task.', taskId);
    }
    this.save(); this.emit('task.updated', task);
    return this.snapshot();
  }

  close(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (task.status !== 'approved') throw new Error('Only approved tasks can be closed');
    task.status = 'closed'; this.save(); this.emit('task.updated', task);
    this.addMessage('human', 'You', 'human', 'Closed the task.', taskId);
    return this.snapshot();
  }

  private findTask(taskId: string): WorkspaceTask {
    const task = this.state.tasks.find((candidate) => candidate.id === taskId);
    if (!task) throw new Error('Unknown task');
    return task;
  }
}
