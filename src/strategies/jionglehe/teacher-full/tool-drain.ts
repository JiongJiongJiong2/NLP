import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { emptyUsage, type TaskResult } from '../../../core/contracts.js';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export interface TeacherToolScope { agentId: string; taskId: string; toolName: string }
export interface TeacherPendingTool extends TeacherToolScope { id: string; startedAt: string }
export interface TeacherToolDrainFailure {
  schemaVersion: 1;
  code: 'TEACHER_TOOL_DRAIN_TIMEOUT';
  message: string;
  at: string;
  timeoutMs: number;
  pending: TeacherPendingTool[];
  persistenceError?: string;
}
export interface TeacherToolDrainOptions {
  /** At most three seconds; smaller values are useful for explicit offline fixtures. */
  timeoutMs?: number;
  /** A host-owned ignored run-state file, outside the public artifact workspace. */
  errorFile?: string;
  onPoison?: (failure: Readonly<TeacherToolDrainFailure>) => void;
}
export class TeacherToolDrainError extends Error {
  readonly code = 'TEACHER_TOOL_DRAIN_TIMEOUT';
  constructor(readonly failure: TeacherToolDrainFailure) { super(failure.message); this.name = 'TeacherToolDrainError'; }
}

/** One gate per teacher runtime. A timed-out outstanding tool poisons every later role invocation. */
export class TeacherToolDrain {
  private readonly pending = new Map<string, { scope: TeacherPendingTool; settled: Promise<void> }>();
  private readonly timeoutMs: number;
  private draining?: Promise<void>;
  private failure?: TeacherToolDrainFailure;
  constructor(private readonly options: TeacherToolDrainOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? 3000;
    if (!Number.isSafeInteger(this.timeoutMs) || this.timeoutMs < 1 || this.timeoutMs > 3000) throw new Error('Teacher tool drain must wait between one and 3000 milliseconds');
    if (options.errorFile) assertArtifactPathNoLinks(resolve(options.errorFile));
  }
  snapshot() {
    return { pending: structuredClone([...this.pending.values()].map(item => item.scope)), draining: this.draining !== undefined,
      poisoned: this.failure !== undefined, ...(this.failure ? { failure: structuredClone(this.failure) } : {}) };
  }
  assertReady(): void {
    if (this.failure) throw new TeacherToolDrainError(structuredClone(this.failure));
    if (this.draining) throw new Error('Previous teacher invocation tools are still draining; model/tool admission is closed');
  }
  track<T>(scope: TeacherToolScope, operation: () => Promise<T>): Promise<T> {
    this.assertReady();
    if (Object.values(scope).some(value => typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,200}$/u.test(value))) {
      throw new Error('Tool drain scope requires safe original Agent, task and tool identifiers');
    }
    const item: TeacherPendingTool = { ...scope, id: randomUUID(), startedAt: new Date().toISOString() };
    // Register before starting operation, including a backend that throws synchronously.
    const running = Promise.resolve().then(operation);
    const remove = () => { this.pending.delete(item.id); };
    const settled = running.then(remove, remove);
    this.pending.set(item.id, { scope: item, settled });
    return running;
  }
  private poison(): TeacherToolDrainError {
    if (!this.failure) {
      const pending = structuredClone([...this.pending.values()].map(item => item.scope));
      this.failure = { schemaVersion: 1, code: 'TEACHER_TOOL_DRAIN_TIMEOUT', at: new Date().toISOString(), timeoutMs: this.timeoutMs,
        pending, message: `Teacher tools did not settle within ${this.timeoutMs} ms. Runtime poisoned; later Agent model/tool calls are blocked to prevent cross-stage private workspace races. Pending: ${pending.map(item => item.agentId + '/' + item.taskId + '/' + item.toolName).join(', ')}.` };
      if (this.options.errorFile) {
        try {
          const file = resolve(this.options.errorFile); assertArtifactPathNoLinks(file); mkdirSync(dirname(file), { recursive: true });
          writeFileSync(file, JSON.stringify(this.failure, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
        } catch (error) { this.failure.persistenceError = error instanceof Error ? error.message : String(error); }
      }
      try { this.options.onPoison?.(structuredClone(this.failure)); } catch { /* Reporting cannot reopen model/tool admission. */ }
    }
    return new TeacherToolDrainError(structuredClone(this.failure));
  }
  async drain(): Promise<void> {
    if (this.failure) throw new TeacherToolDrainError(structuredClone(this.failure));
    if (this.draining) return this.draining;
    if (!this.pending.size) return;
    const pending = [...this.pending.values()].map(item => item.settled);
    const wait = async () => {
      let timeout: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([Promise.all(pending), new Promise<never>((_resolve, reject) => {
          timeout = setTimeout(() => reject(this.poison()), this.timeoutMs);
        })]);
      } finally { if (timeout) clearTimeout(timeout); }
    };
    const draining = wait(); this.draining = draining;
    try { await draining; } finally { if (this.draining === draining) this.draining = undefined; }
  }
}

/**
 * Wrap the existing Pi execute method. A drain failure changes task status while
 * preserving its observed usage. An already poisoned runtime makes no model call.
 */
export async function drainTeacherTools(gate: TeacherToolDrain, scope: { agentId: string; taskId: string }, execute: () => Promise<TaskResult>): Promise<TaskResult> {
  const started = performance.now();
  try { gate.assertReady(); }
  catch (error) {
    return { ...scope, status: 'failed', answer: '', error: error instanceof Error ? error.message : String(error),
      elapsedMs: performance.now() - started, usage: emptyUsage() };
  }
  let result: TaskResult;
  try { result = await execute(); }
  catch (error) {
    // Preserve an unknown runtime rejection for the session's conservative accounting.
    await gate.drain().catch(() => undefined);
    throw error;
  }
  try { await gate.drain(); }
  catch (error) {
    return { ...result, status: 'failed', answer: '', error: [result.error, error instanceof Error ? error.message : String(error)].filter(Boolean).join('\n'),
      elapsedMs: Math.max(result.elapsedMs, performance.now() - started) };
  }
  return result;
}
