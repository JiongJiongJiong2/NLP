import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { listArtifacts, readArtifact, type WorkspaceArtifact } from './artifacts.js';

export type WorkspaceTaskStatus = 'queued' | 'working' | 'waiting_for_input' | 'interrupted' | 'awaiting_review' | 'reviewing' | 'awaiting_approval' | 'needs_changes' | 'approved' | 'closed' | 'failed';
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
  parentTaskId?: string;
  steps?: { id: string; agentId: string; prompt: string; status: string }[];
  assignedAgentId?: string;
  dispatchReason?: string;
  status: WorkspaceTaskStatus;
  answer?: string;
  review?: string;
  elapsedMs?: number;
  error?: string;
  createdAt: string;
}
export interface WorkspaceQuestion {
  id: string; taskId: string; agentId: string; text: string; status: 'pending' | 'answered'; answer?: string; createdAt: string;
}
export interface WorkspaceSnapshot {
  messages: WorkspaceMessage[];
  tasks: WorkspaceTask[];
  agents: { id: string; capabilities: string[] }[];
  provider: 'mock' | 'ust';
  model: string;
  questions: WorkspaceQuestion[];
  artifacts: WorkspaceArtifact[];
  memory: 'workspace-persistent';
}
export interface WorkspaceResult { answer: string; elapsedMs: number; assignedAgentId?: string; dispatchReason?: string; error?: string }
interface PersistedState { version: 1; messages: WorkspaceMessage[]; tasks: WorkspaceTask[]; questions?: WorkspaceQuestion[] }
interface WorkspaceOptions {
  path: string;
  artifactRoot?: string;
  sanitizeText?: (text: string) => string;
  agents: { id: string; capabilities: string[] }[];
  provider: 'mock' | 'ust';
  model: string;
  executeTask(task: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void, history: WorkspaceMessage[]): Promise<WorkspaceResult>;
  reviewTask(task: WorkspaceTask, emit: (type: string, data: Record<string, unknown>) => void, history: WorkspaceMessage[]): Promise<WorkspaceResult>;
}

function load(path: string): PersistedState {
  if (!existsSync(path)) return { version: 1, messages: [], tasks: [] };
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as PersistedState;
  if (parsed.version !== 1 || !Array.isArray(parsed.messages) || !Array.isArray(parsed.tasks) || (parsed.questions !== undefined && !Array.isArray(parsed.questions))) throw new Error('Workspace state file has an unsupported format');
  return parsed;
}

export class WorkspaceService {
  private readonly state: PersistedState;
  private readonly listeners = new Set<(event: { type: string; data: unknown }) => void>();
  private queue: Promise<void> = Promise.resolve();
  private readonly answers = new Map<string, (answer: string) => void>();

  constructor(private readonly options: WorkspaceOptions) {
    options.path = resolve(options.path);
    this.state = load(options.path);
    this.state.questions ??= [];
    let changed = false;
    for (const task of this.state.tasks) {
      if (['queued', 'working', 'waiting_for_input', 'reviewing'].includes(task.status)) {
        task.status = 'interrupted'; task.error = 'Server restarted; the previous execution did not complete. Continue explicitly as a new attempt.'; changed = true;
      }
    }
    if (changed) this.save();
  }

  snapshot(): WorkspaceSnapshot {
    return structuredClone({ ...this.state, questions: this.state.questions!, artifacts: listArtifacts(this.options.artifactRoot), memory: 'workspace-persistent' as const, agents: this.options.agents, provider: this.options.provider, model: this.options.model });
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
    const text = this.options.sanitizeText?.(rawText.trim()) ?? rawText.trim();
    if (!text || text.length > 10000) throw new Error('Message must contain 1 to 10000 characters');
    const mention = text.match(/@([a-zA-Z0-9_-]+)/)?.[1];
    const knownMention = mention && this.options.agents.some((agent) => agent.id === mention) ? mention : undefined;
    const activeQuestions = this.state.questions!.filter((q) => q.status === 'pending' && this.answers.has(q.id));
    if (!knownMention && activeQuestions.length === 1) return this.answerQuestion(activeQuestions[0]!.id, text);
    const prompt = knownMention ? text.replace(`@${knownMention}`, '').trim() || text : text;
    const assignedAgentId = knownMention === 'board-dispatcher' ? undefined : knownMention;
    return this.enqueue(prompt, assignedAgentId, undefined, text);
  }

  private enqueue(prompt: string, assignedAgentId?: string, parentTaskId?: string, humanText = prompt): WorkspaceSnapshot {
    const id = `task-${randomUUID().slice(0, 8)}`;
    const task: WorkspaceTask = { id, title: humanText.slice(0, 100), prompt, ...(parentTaskId ? { parentTaskId } : {}), ...(assignedAgentId ? { assignedAgentId } : {}), status: 'queued', createdAt: new Date().toISOString() };
    this.state.tasks.unshift(task);
    this.addMessage('human', 'You', 'human', humanText, id);
    this.save(); this.emit('task.created', task);
    this.schedule(async () => {
      task.status = 'working'; this.save(); this.emit('task.updated', task);
      this.addMessage('board-dispatcher', '派发 Agent', 'agent', `收到任务，正在读取共享任务板并选择合适的 Worker${assignedAgentId ? `（人工指定 @${assignedAgentId}）` : ''}。`, id);
      try {
        const result = await this.options.executeTask(structuredClone(task), (type, data) => {
          if (type === 'member.soleil.blackboard.plan_published') {
            const plan = data.plan as { steps?: { id: string; agentId: string; prompt: string }[] } | undefined;
            task.steps = plan?.steps?.map((step) => ({ ...step, id: `${id}-${step.id}`, status: 'planned' }));
          }
          const step = task.steps?.find((item) => item.id === data.taskId);
          if (step && ['task.started', 'task.completed', 'task.failed', 'task.skipped'].includes(type)) step.status = type.slice(5);
          if (type === 'member.soleil.blackboard.published' && (!data.taskId || data.taskId === id) && typeof data.assignedAgentId === 'string') {
            task.assignedAgentId = data.assignedAgentId;
            task.dispatchReason = typeof data.reason === 'string' ? data.reason : undefined;
            this.save(); this.emit('task.updated', task);
            this.addMessage('board-dispatcher', '派发 Agent', 'agent', `已将任务发布到 @${task.assignedAgentId}。派发依据：${task.dispatchReason ?? '未提供'}`, id);
          }
          this.save(); this.emit(type, { taskId: id, ...data });
        }, structuredClone(this.state.messages));
        result.answer = this.options.sanitizeText?.(result.answer) ?? result.answer;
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

  askHuman(taskId: string, agentId: string, text: string, signal?: AbortSignal): Promise<string> {
    const task = this.findTask(taskId);
    if (signal?.aborted) return Promise.reject(signal.reason ?? new Error('Question cancelled'));
    text = this.options.sanitizeText?.(text) ?? text;
    const question: WorkspaceQuestion = { id: `question-${randomUUID()}`, taskId, agentId, text, status: 'pending', createdAt: new Date().toISOString() };
    this.state.questions!.push(question);
    task.status = 'waiting_for_input'; this.save(); this.emit('question.created', question);
    this.addMessage(agentId, agentId, 'agent', `需要你补充：${text}`, taskId);
    return new Promise<string>((resolve, reject) => {
      const abort = () => { this.answers.delete(question.id); signal?.removeEventListener('abort', abort); reject(signal?.reason ?? new Error('Question cancelled')); };
      this.answers.set(question.id, (answer) => { signal?.removeEventListener('abort', abort); this.answers.delete(question.id); resolve(answer); });
      signal?.addEventListener('abort', abort, { once: true });
      if (signal?.aborted) abort();
    });
  }

  answerQuestion(id: string, rawAnswer: string): WorkspaceSnapshot {
    const question = this.state.questions!.find((item) => item.id === id);
    if (!question || question.status !== 'pending') throw new Error('Question is not pending');
    const answer = this.options.sanitizeText?.(rawAnswer.trim()) ?? rawAnswer.trim();
    if (!answer || answer.length > 10000) throw new Error('Answer must contain 1 to 10000 characters');
    const task = this.findTask(question.taskId), deliver = this.answers.get(id);
    question.status = 'answered'; question.answer = answer;
    this.addMessage('human', 'You', 'human', `回答：${answer}`, question.taskId);
    if (deliver) {
      deliver(answer);
      task.status = this.state.questions!.some((q) => q.taskId === task.id && q.status === 'pending' && this.answers.has(q.id)) ? 'waiting_for_input' : 'working';
      this.save(); this.emit('question.answered', question);
    }
    else {
      this.save(); this.emit('question.answered', question);
      this.enqueue(`${task.prompt}\n\nContinue the interrupted/failed attempt using existing files and history. Previous question: ${question.text}\nActual human answer: ${answer}\nThis is a new attempt with its own recorded budget; do not claim the previous attempt succeeded.`, task.assignedAgentId, task.id, `继续任务：${task.title}（已补充回答）`);
    }
    return this.snapshot();
  }

  continueTask(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (!['failed', 'interrupted', 'needs_changes'].includes(task.status)) throw new Error('Only failed, interrupted or returned tasks can be continued');
    return this.enqueue(`${task.prompt}\n\nContinue from the shared workspace files and prior messages. Inspect the previous failure/review and repair the remaining requirements. This is a new attempt; preserve the previous attempt status and evidence.`, task.assignedAgentId, task.id, `继续任务：${task.title}`);
  }

  artifact(path: string): Buffer {
    if (!this.options.artifactRoot) throw new Error('No artifact workspace configured');
    return readArtifact(this.options.artifactRoot, path);
  }

  requestReview(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (task.status !== 'awaiting_review' && task.status !== 'needs_changes') throw new Error('Task is not ready for review');
    task.status = 'reviewing'; this.save(); this.emit('task.updated', task);
    this.addMessage('human', 'You', 'human', `Requested a peer review from @worker-b.`, task.id);
    this.schedule(async () => {
      try {
        const result = await this.options.reviewTask(structuredClone(task), (type, data) => this.emit(type, { taskId, ...data }), structuredClone(this.state.messages));
        result.answer = this.options.sanitizeText?.(result.answer) ?? result.answer;
        task.review = result.answer; task.status = result.error ? 'awaiting_review' : 'awaiting_approval';
        if (result.error) task.error = result.error; else delete task.error;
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
      this.addMessage('human', 'You', 'human', 'Returned the work for changes. Send a follow-up to create the next task with the shared context.', taskId);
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
