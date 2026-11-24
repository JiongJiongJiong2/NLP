import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { artifactZip, listArtifacts, readArtifact, type WorkspaceArtifact } from './artifacts.js';
import { MAX_TASK_UPLOADS, UploadStore, uploadPrompt, type WorkspaceUpload } from './uploads.js';
import type { RequestIntent } from '../blackboard/planned.js';
import type { WorkCheckpoint } from '../blackboard/checkpoints.js';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export type WorkspaceTaskStatus = 'queued' | 'working' | 'waiting_for_input' | 'interrupted' | 'partial' | 'completed' | 'awaiting_review' | 'reviewing' | 'awaiting_approval' | 'needs_changes' | 'approved' | 'closed' | 'failed';
export interface WorkspaceMessage {
  id: string;
  authorId: string;
  authorName: string;
  kind: 'human' | 'agent' | 'system';
  text: string;
  taskId?: string;
  activity?: 'start' | 'handoff' | 'complete';
  artifacts?: string[];
  uploadIds?: string[];
  createdAt: string;
}
export interface WorkspaceTask {
  id: string;
  title: string;
  prompt: string;
  parentTaskId?: string;
  uploadIds?: string[];
  steps?: { id: string; agentId: string; prompt: string; status: string; dependsOn?: string[]; artifacts?: string[]; error?: string; completion?: string }[];
  intent?: RequestIntent;
  checkpoints?: WorkCheckpoint[];
  artifacts?: string[];
  artifactOwners?: Record<string, string>;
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
  uploads: WorkspaceUpload[];
  memory: 'workspace-persistent';
}
export interface WorkspaceResult { answer: string; elapsedMs: number; assignedAgentId?: string; dispatchReason?: string; error?: string; partial?: boolean }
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
  assertArtifactPathNoLinks(path);
  if (!existsSync(path)) return { version: 1, messages: [], tasks: [] };
  const parsed = JSON.parse(readFileSync(path, 'utf8')) as PersistedState;
  if (parsed.version !== 1 || !Array.isArray(parsed.messages) || !Array.isArray(parsed.tasks) || (parsed.questions !== undefined && !Array.isArray(parsed.questions))) throw new Error('Workspace state file has an unsupported format');
  return parsed;
}

export class WorkspaceService {
  readonly uploads: UploadStore;
  /** Trusted host location for registering this service; never accepted from HTTP input. */
  get statePath(): string { return this.options.path; }
  private readonly state: PersistedState;
  private readonly listeners = new Set<(event: { type: string; data: unknown }) => void>();
  private queue: Promise<void> = Promise.resolve();
  private readonly answers = new Map<string, (answer: string) => void>();

  constructor(private readonly options: WorkspaceOptions) {
    options.path = resolve(options.path);
    this.uploads = new UploadStore(resolve(dirname(options.path), 'uploads'), options.sanitizeText);
    this.state = load(options.path);
    this.state.questions ??= [];
    let changed = false;
    for (const task of this.state.tasks) {
      if (['queued', 'working', 'waiting_for_input', 'reviewing'].includes(task.status)) {
        task.status = 'interrupted'; task.error = 'Server restarted; the previous execution did not complete. Continue explicitly as a new attempt.'; changed = true;
      }
      // Legacy review gates describe completed executions, not quality acceptance.
      if (['awaiting_review', 'awaiting_approval'].includes(task.status)) {
        task.status = 'completed'; changed = true;
      }
    }
    if (changed) this.save();
  }

  snapshot(): WorkspaceSnapshot {
    assertArtifactPathNoLinks(this.options.path);
    return this.stateSnapshot(this.uploads.list(), listArtifacts(this.options.artifactRoot));
  }
  private stateSnapshot(uploads: WorkspaceUpload[], artifacts: WorkspaceArtifact[]): WorkspaceSnapshot {
    return structuredClone({ ...this.state, questions: this.state.questions!, uploads, artifacts, memory: 'workspace-persistent' as const, agents: this.options.agents, provider: this.options.provider, model: this.options.model });
  }

  subscribe(listener: (event: { type: string; data: unknown }) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private save(): void {
    assertArtifactPathNoLinks(this.options.path);
    mkdirSync(dirname(this.options.path), { recursive: true });
    assertArtifactPathNoLinks(this.options.path);
    const temporary = `${this.options.path}.${randomUUID()}.tmp`;
    writeFileSync(temporary, `${JSON.stringify(this.state, null, 2)}\n`, { mode: 0o600, flag: 'wx' });
    renameSync(temporary, this.options.path);
  }

  private emit(type: string, data: unknown): void {
    for (const listener of this.listeners) listener({ type, data });
    if (type === 'state') return;
    for (const listener of this.listeners) listener({ type: 'state', data: this.snapshot() });
  }

  private addMessage(authorId: string, authorName: string, kind: WorkspaceMessage['kind'], text: string, taskId?: string, extra: Pick<WorkspaceMessage, 'activity' | 'artifacts' | 'uploadIds'> = {}): WorkspaceMessage {
    const message: WorkspaceMessage = { id: randomUUID(), authorId, authorName, kind, text: this.options.sanitizeText?.(text) ?? text, ...(taskId ? { taskId } : {}), ...(extra.activity ? { activity: extra.activity } : {}), ...(extra.artifacts ? { artifacts: extra.artifacts } : {}), ...(extra.uploadIds?.length ? { uploadIds: extra.uploadIds } : {}), createdAt: new Date().toISOString() };
    this.state.messages.push(message);
    this.save();
    this.emit('message', message);
    return message;
  }

  private schedule(work: () => Promise<void>): void {
    const next = this.queue.then(work);
    this.queue = next.catch((error: unknown) => {
      try { this.addMessage('workspace', 'Workspace', 'system', `Background action failed: ${error instanceof Error ? error.message : 'unknown error'}`); }
      catch {
        // An unavailable directory must never redirect a background write or
        // cause an unhandled rejection while trying to persist its own error.
        for (const task of this.state.tasks) if (['queued', 'working', 'waiting_for_input', 'reviewing'].includes(task.status)) {
          task.status = 'interrupted'; task.error = '工作区存储不可用，未写入其他工作区。';
        }
        const data = this.stateSnapshot([], []);
        for (const listener of this.listeners) { try { listener({ type: 'state', data }); } catch { /* The client may already be disconnected. */ } }
      }
    });
  }

  async waitForIdle(): Promise<void> { await this.queue; }

  async uploadFile(name: string, data: Buffer): Promise<WorkspaceUpload> {
    const file = await this.uploads.add(name, data);
    this.emit('upload.created', file); return file;
  }

  private checkedUploads(ids: readonly string[]): string[] {
    if (!Array.isArray(ids) || ids.length > MAX_TASK_UPLOADS || ids.some(id => typeof id !== 'string')) throw new Error('每条消息最多附上 8 个已上传文件');
    const unique = [...new Set(ids)];
    for (const id of unique) this.uploads.get(id);
    return unique;
  }

  postMessage(rawText: string, uploadIds: readonly string[] = []): WorkspaceSnapshot {
    const text = this.options.sanitizeText?.(rawText.trim()) ?? rawText.trim();
    if (!text || text.length > 10000) throw new Error('Message must contain 1 to 10000 characters');
    const files = this.checkedUploads(uploadIds);
    const mention = text.match(/@([a-zA-Z0-9_-]+)/)?.[1];
    const knownMention = mention && this.options.agents.some((agent) => agent.id === mention) ? mention : undefined;
    const activeQuestions = this.state.questions!.filter((q) => q.status === 'pending' && this.answers.has(q.id));
    if (!knownMention && activeQuestions.length === 1) return this.answerQuestion(activeQuestions[0]!.id, text, files);
    const prompt = knownMention ? text.replace(`@${knownMention}`, '').trim() || text : text;
    const assignedAgentId = knownMention === 'board-dispatcher' ? undefined : knownMention;
    return this.enqueue(prompt, assignedAgentId, undefined, text, files);
  }

  private enqueue(prompt: string, assignedAgentId?: string, parentTaskId?: string, humanText = prompt, uploadIds: readonly string[] = []): WorkspaceSnapshot {
    const id = `task-${randomUUID().slice(0, 8)}`;
    const task: WorkspaceTask = { id, title: humanText.slice(0, 100), prompt, ...(uploadIds.length ? { uploadIds: [...uploadIds] } : {}), ...(parentTaskId ? { parentTaskId } : {}), ...(assignedAgentId ? { assignedAgentId } : {}), status: 'queued', createdAt: new Date().toISOString() };
    this.state.tasks.unshift(task);
    this.addMessage('human', 'You', 'human', humanText, id, { uploadIds: task.uploadIds });
    this.save(); this.emit('task.created', task);
    this.schedule(async () => {
      task.status = 'working'; this.save(); this.emit('task.updated', task);
      this.addMessage('board-dispatcher', '派发 Agent', 'agent', `收到任务，正在安排分工${assignedAgentId ? `（最终由 @${assignedAgentId} 交付）` : ''}。`, id);
      try {
        const activity = this.activityProjection(task);
        const result = await this.options.executeTask(structuredClone(task), (type, data) => {
          activity(type, data);
          if (type === 'member.soleil.blackboard.published' && (!data.taskId || data.taskId === id) && typeof data.assignedAgentId === 'string' && task.assignedAgentId !== data.assignedAgentId) {
            task.assignedAgentId = data.assignedAgentId;
            task.dispatchReason = typeof data.reason === 'string' ? data.reason : undefined;
            this.save(); this.emit('task.updated', task);
            this.addMessage('board-dispatcher', '派发 Agent', 'agent', task.steps?.length ? `各阶段将按计划接手，最后由 @${task.assignedAgentId} 汇总交付。` : `已安排 @${task.assignedAgentId} 处理这个任务。`, id);
          }
          this.save(); this.emit(type, { taskId: id, ...data });
        }, structuredClone(this.state.messages));
        result.answer = this.options.sanitizeText?.(result.answer) ?? result.answer;
        task.answer = result.answer; task.elapsedMs = result.elapsedMs;
        task.assignedAgentId = result.assignedAgentId ?? task.assignedAgentId;
        task.dispatchReason = result.dispatchReason ?? task.dispatchReason;
        if (result.error || result.partial) { task.error = result.error; task.status = result.partial || task.artifacts?.length ? 'partial' : 'failed'; }
        else task.status = 'completed';
        this.save(); this.emit('task.updated', task);
        this.addMessage(task.assignedAgentId ?? 'board-dispatcher', task.assignedAgentId ?? '派发 Agent', 'agent', result.answer || result.error || 'Task failed without a response.', id, { artifacts: task.artifacts });
        if (result.error) this.addMessage('workspace', 'Workspace', 'system', `${task.status === 'partial' ? '已保留部分成果，仍有未完成事项' : '任务未完成'}：${result.error}`, id);
      } catch (error) {
        task.status = task.artifacts?.length ? 'partial' : 'failed'; task.error = error instanceof Error ? error.message : 'Task execution failed';
        this.save(); this.emit('task.updated', task);
        this.addMessage('workspace', 'Workspace', 'system', `Task failed: ${task.error}`, id);
      }
    });
    return this.snapshot();
  }

  /** Present confirmed work and file transfers, never model reasoning or raw tool traffic. */
  private activityProjection(task: WorkspaceTask): (type: string, data: Record<string, unknown>) => void {
    const started = new Set<string>(), finished = new Set<string>();
    const receipts = new Map<string, WorkspaceMessage>();
    const owners = new Map<string, string>();
    for (const previous of [...this.state.tasks].reverse()) {
      for (const [path, owner] of Object.entries(previous.artifactOwners ?? {})) owners.set(path, owner);
    }
    const summary = (prompt: string) => prompt.split(/\n/)[0]!.replace(/\s+/g, ' ').slice(0, 100);
    return (type, data) => {
      if (type === 'member.soleil.blackboard.plan_published' || type === 'member.soleil.blackboard.recovery_planned') {
        const plan = data.plan as { intent?: RequestIntent; steps?: { id: string; agentId: string; prompt: string; dependsOn?: string[] }[] } | undefined;
        const prefix = typeof data.taskPrefix === 'string' ? data.taskPrefix : task.id;
        const steps = plan?.steps?.map(step => ({ ...step, id: `${prefix}-${step.id}`, dependsOn: step.dependsOn?.map(id => `${prefix}-${id}`), status: 'planned' })) ?? [];
        if (type === 'member.soleil.blackboard.plan_published') { task.steps = steps; task.intent = plan?.intent; }
        else task.steps = [...(task.steps ?? []), ...steps];
      }
      if (type === 'member.soleil.blackboard.recovery_started') {
        this.addMessage('board-dispatcher', '派发 Agent', 'agent', '正在检查已保存的文件和未完成步骤，将在本次剩余预算内尝试一次局部恢复。', task.id);
      }
      if (type === 'member.soleil.progress.saved') {
        const checkpoint = data as unknown as WorkCheckpoint;
        if (checkpoint.rootTaskId === task.id) task.checkpoints = [...(task.checkpoints ?? []).filter(item => item.taskId !== checkpoint.taskId), structuredClone(checkpoint)];
      }
      const executionId = typeof data.taskId === 'string' ? data.taskId : '';
      const step = task.steps?.find((item) => item.id === executionId);
      const agentId = typeof data.agentId === 'string' ? data.agentId : step?.agentId;
      if ((!step && executionId !== task.id) || !agentId || agentId === 'board-dispatcher') return;
      const doing = step ? summary(step.prompt) : '整理结果并完成交付';
      if (type === 'member.soleil.workspace.attachment_read' && typeof data.id === 'string') {
        const file = this.uploads.get(data.id), receiptKey = `${executionId}:${file.id}`;
        if (!receipts.has(receiptKey)) receipts.set(receiptKey, this.addMessage(agentId, agentId, 'agent', `已读取你上传的「${file.name}」中的相关内容，正在处理：${doing}。`, task.id, { activity: 'handoff', uploadIds: [file.id] }));
      }
      if (step && ['task.started', 'task.completed', 'task.failed', 'task.skipped'].includes(type)) step.status = type.slice(5);
      if (step && type === 'member.soleil.blackboard.finished' && typeof data.status === 'string') step.status = ({ success: 'completed', failed: 'failed', skipped: 'skipped' } as Record<string, string>)[data.status] ?? data.status;
      if (step && typeof data.error === 'string') step.error = data.error;
      if (step && data.completion === 'partial') { step.completion = 'partial'; step.status = 'partial'; }
      if (type === 'member.soleil.blackboard.claimed' && !started.has(executionId)) {
        started.add(executionId);
        const predecessors = task.steps?.filter((item) => (step?.dependsOn ?? (executionId === task.id ? task.steps?.map((s) => s.id) : []) ?? []).includes(item.id) && item.status === 'completed' && item.agentId !== agentId) ?? [];
        const from = [...new Set(predecessors.map((item) => `@${item.agentId}`))].join('、');
        this.addMessage(agentId, agentId, 'agent', `${from ? `接过 ${from} 已完成的工作，` : ''}开始处理：${doing}。`, task.id, { activity: 'start' });
      }
      if (type === 'member.soleil.blackboard.file_written' && typeof data.path === 'string') {
        const path = data.path;
        task.artifacts = [...new Set([...(task.artifacts ?? []), path])];
        (task.artifactOwners ??= Object.create(null) as Record<string, string>)[path] = agentId; owners.set(path, agentId);
        if (step) step.artifacts = [...new Set([...(step.artifacts ?? []), path])];
      }
      if (type === 'member.soleil.blackboard.file_read' && typeof data.path === 'string') {
        const path = data.path, owner = owners.get(path);
        if (owner === agentId) return;
        const receiptKey = `${executionId}:${owner ?? ''}`, receipt = receipts.get(receiptKey);
        const files = [...new Set([...(receipt?.artifacts ?? []), path])];
        const text = `已读取${owner ? ` @${owner} 交付的` : '共享'}文件「${files.slice(0, 3).join('」、「')}」${files.length > 3 ? `等 ${files.length} 个文件` : ''}，正在处理：${doing}。`;
        if (receipt) {
          receipt.text = this.options.sanitizeText?.(text) ?? text; receipt.artifacts = files;
          this.save(); this.emit('message.updated', receipt);
        } else receipts.set(receiptKey, this.addMessage(agentId, agentId, 'agent', text, task.id, { activity: 'handoff', artifacts: files }));
      }
      if (step && ['task.completed', 'task.failed', 'task.skipped'].includes(type) && !finished.has(executionId)) {
        finished.add(executionId);
        this.addMessage(agentId, agentId, 'agent', type === 'task.completed' ? `已完成：${doing}。${step.artifacts?.length ? '文件已交付，可直接查看或下载。' : '结果已交给后续步骤。'}` : `本阶段未完成：${doing}。后续交付将保留失败说明。`, task.id, { activity: 'complete', artifacts: step.artifacts });
      }
    };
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

  answerQuestion(id: string, rawAnswer: string, uploadIds: readonly string[] = []): WorkspaceSnapshot {
    const question = this.state.questions!.find((item) => item.id === id);
    if (!question || question.status !== 'pending') throw new Error('Question is not pending');
    const answer = this.options.sanitizeText?.(rawAnswer.trim()) ?? rawAnswer.trim();
    if (!answer || answer.length > 10000) throw new Error('Answer must contain 1 to 10000 characters');
    const task = this.findTask(question.taskId), deliver = this.answers.get(id);
    const files = this.checkedUploads([...new Set([...(task.uploadIds ?? []), ...this.checkedUploads(uploadIds)])]);
    if (files.length) task.uploadIds = files;
    question.status = 'answered'; question.answer = answer;
    this.addMessage('human', 'You', 'human', `回答：${answer}`, question.taskId, { uploadIds: [...uploadIds] });
    if (deliver) {
      deliver(answer + uploadPrompt(this.uploads, uploadIds));
      task.status = this.state.questions!.some((q) => q.taskId === task.id && q.status === 'pending' && this.answers.has(q.id)) ? 'waiting_for_input' : 'working';
      this.save(); this.emit('question.answered', question);
    }
    else {
      this.save(); this.emit('question.answered', question);
      this.enqueue(`${task.prompt}\n\nContinue the interrupted/failed attempt using existing files and history. Previous question: ${question.text}\nActual human answer: ${answer}\nThis is a new attempt with its own recorded budget; do not claim the previous attempt succeeded.`, task.assignedAgentId, task.id, `继续任务：${task.title}（已补充回答）`, files);
    }
    return this.snapshot();
  }

  continueTask(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (!['completed', 'partial', 'failed', 'interrupted', 'needs_changes'].includes(task.status)) throw new Error('Only completed, partial, failed, interrupted or returned tasks can be continued');
    return this.enqueue(`${task.prompt}\n\nContinue from the shared workspace files and prior messages. Inspect the previous failure/review and repair the remaining requirements. This is a new attempt; preserve the previous attempt status and evidence.`, task.assignedAgentId, task.id, `继续任务：${task.title}`, task.uploadIds);
  }

  artifact(path: string): Buffer {
    if (!this.options.artifactRoot) throw new Error('No artifact workspace configured');
    return readArtifact(this.options.artifactRoot, path);
  }

  artifactBundle(taskId?: string): Buffer {
    if (!this.options.artifactRoot) throw new Error('No artifact workspace configured');
    const available = listArtifacts(this.options.artifactRoot).map((file) => file.path);
    const paths = taskId ? (this.findTask(taskId).artifacts ?? []).filter((path) => available.includes(path)) : available;
    return artifactZip(this.options.artifactRoot, paths);
  }

  requestReview(taskId: string): WorkspaceSnapshot {
    const task = this.findTask(taskId);
    if (!['completed', 'awaiting_review', 'needs_changes'].includes(task.status)) throw new Error('Task is not ready for review');
    const previousStatus = task.status;
    task.status = 'reviewing'; this.save(); this.emit('task.updated', task);
    this.addMessage('human', 'You', 'human', `Requested a peer review from @worker-b.`, task.id);
    this.schedule(async () => {
      try {
        const result = await this.options.reviewTask(structuredClone(task), (type, data) => this.emit(type, { taskId, ...data }), structuredClone(this.state.messages));
        result.answer = this.options.sanitizeText?.(result.answer) ?? result.answer;
        task.review = result.answer; task.status = previousStatus;
        this.save(); this.emit('task.updated', task);
        this.addMessage('worker-b', 'worker-b · reviewer', 'agent', result.answer || result.error || 'Review did not return a result.', taskId);
      } catch (error) {
        task.status = previousStatus;
        this.save(); this.emit('task.updated', task);
        this.addMessage('workspace', 'Workspace', 'system', `Review failed: ${error instanceof Error ? error.message : 'Review failed'}`, taskId);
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
    if (task.status !== 'approved' && task.status !== 'completed') throw new Error('Only completed or approved tasks can be closed');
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
