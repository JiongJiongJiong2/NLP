import { createHash, randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  emptyUsage,
  type AgentDefinition,
  type AgentRuntime,
  type CollaborationStrategy,
  type EmitEvent,
  type RunConfig,
  type RunReport,
  type Task,
  type TaskResult,
  type Usage,
} from './contracts.js';
import { AgentRegistry } from './registry.js';
import { orderTasks, roundRobinStrategy, singleAgentStrategy } from '../strategies/baselines.js';
import { ResourceLedger } from './resources.js';
import type { ArtifactAuthority, ArtifactReceipt, WorkUnitAuthority } from './contracts.js';

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

function validateUsage(usage: Usage): void {
  for (const key of Object.keys(emptyUsage()) as (keyof Usage)[]) {
    if (!Number.isSafeInteger(usage[key]) || usage[key] < 0) throw new Error(`Runtime returned invalid ${key}.`);
  }
}

function validateResult(result: TaskResult): void {
  if (!['success', 'failed', 'skipped'].includes(result.status) || typeof result.answer !== 'string') {
    throw new Error('Strategy/runtime returned an invalid task result.');
  }
  if (!Number.isFinite(result.elapsedMs) || result.elapsedMs < 0) throw new Error('Invalid elapsedMs in result.');
  validateUsage(result.usage);
}

function failure(task: Task, agentId: string, error: string, status: 'failed' | 'skipped' = 'failed'): TaskResult {
  return { taskId: task.id, agentId, status, error, answer: '', elapsedMs: 0, usage: emptyUsage() };
}

export interface RunOptions {
  signal?: AbortSignal;
  /** Opt-in concurrency requires a root resource account; default stays serial. */
  maxInFlight?: number;
  /** Calls unavailable to non-root units, retained for root finalization. */
  reserveModelCalls?: number;
  strategy?: CollaborationStrategy;
  /** Supply the trace writer's ID so report and JSONL events share one identity. */
  runId?: string;
  artifacts?: ArtifactAuthority;
  workUnits?: WorkUnitAuthority;
  resources?: { deadline: number; maxTools: number; initialUsage?: Usage; initialDispatches?: number; initialTools?: number };
}

/** Executes strategies through a bounded runtime gateway; serial by default. */
export async function runExperiment(
  config: RunConfig,
  tasks: Task[],
  runtime: AgentRuntime,
  emit: EmitEvent,
  options: RunOptions = {},
): Promise<RunReport> {
  const width = options.maxInFlight ?? 1;
  if (!Number.isSafeInteger(width) || width < 1 || width > 3) throw new Error('maxInFlight must be 1, 2 or 3');
  const reserve = options.reserveModelCalls ?? 0;
  if ((width > 1 || reserve > 0) && !options.resources) throw new Error('Concurrent execution/reserve requires root resources');
  if (!Number.isSafeInteger(reserve) || reserve < 0 || reserve >= config.maxModelCalls) throw new Error('Invalid finalization reserve');
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const registry = new AgentRegistry(config.agents);
  orderTasks(tasks);
  if (tasks.length === 0) throw new Error('At least one task is required.');
  for (const [name, limit] of Object.entries({ maxTasks: config.maxTasks, maxModelCalls: config.maxModelCalls })) {
    if (!Number.isSafeInteger(limit) || limit <= 0) throw new Error(`${name} must be a positive integer.`);
  }
  if (tasks.length > config.maxTasks) throw new Error('Input tasks exceed maxTasks.');
  const strategy = options.strategy ?? (config.strategy === 'single' ? singleAgentStrategy : roundRobinStrategy);
  const runId = options.runId ?? randomUUID();
  const started = performance.now();
  const startedAt = new Date().toISOString();
  const ledger = options.resources ? new ResourceLedger({ calls: config.maxModelCalls, tools: options.resources.maxTools,
    dispatches: config.maxTasks, deadline: options.resources.deadline }, { usage: options.resources.initialUsage,
      dispatches: options.resources.initialDispatches, tools: options.resources.initialTools }) : undefined;
  const usage = ledger?.usage ?? emptyUsage();
  const completed = new Map<string, TaskResult>();
  const invoked = new Set<string>();
  let attempts = options.resources?.initialDispatches ?? 0;
  let runtimeFault = false;
  let budgetOverrun = false;
  let queue: Promise<void> = Promise.resolve();
  let closed = false;
  const pending: Array<{ task: Task; agent: AgentDefinition; resolve: (r: TaskResult) => void; reject: (e: unknown) => void }> = [];
  const inFlight = new Set<Promise<void>>();
  const busyActors = new Set<string>();
  const input = freezeDeep(structuredClone(tasks));

  emit('run.started', { runId, name: config.name, provider: config.runtime.provider, model: config.runtime.model, strategy: strategy.id, taskCount: tasks.length });

  async function executeOne(task: Task, requestedAgent: AgentDefinition): Promise<TaskResult> {
    if (!task.id.trim()) throw new Error('Task IDs must not be empty.');
    if (invoked.has(task.id)) throw new Error(`Task ${task.id} was already executed; use a unique subtask ID.`);
    invoked.add(task.id);
    const agent = registry.get(requestedAgent.id);
    const scope = { taskId: task.id, agentId: agent.id };
    let result: TaskResult;
    const prerequisite = (task.dependsOn ?? []).find((id) => completed.get(id)?.status !== 'success');
    if (signal.aborted || closed) {
      result = failure(task, agent.id, 'Run cancelled.', 'skipped');
    } else if (prerequisite) {
      result = failure(task, agent.id, `Dependency ${prerequisite} has not succeeded.`, 'skipped');
    } else if (!registry.supports(agent, task)) {
      result = failure(task, agent.id, `Agent ${agent.id} lacks required capabilities.`);
    } else if (task.agentId && task.agentId !== agent.id) {
      result = failure(task, agent.id, `Task explicitly requires agent ${task.agentId}.`);
    } else if (attempts >= config.maxTasks) {
      result = failure(task, agent.id, 'Run maxTasks budget exhausted.');
    } else if (runtimeFault) {
      result = failure(task, agent.id, 'Runtime threw unexpectedly; further calls stopped because usage is unknown.');
    } else if (usage.modelCalls >= config.maxModelCalls) {
      result = failure(task, agent.id, 'Run maxModelCalls budget exhausted.');
    } else {
      attempts++;
      ledger?.consumeDispatch();
      const remainingCalls = config.maxModelCalls - usage.modelCalls;
      const shared = Object.fromEntries([...completed].map(([id, value]) => [id, structuredClone(value)]));
      // Each execution sees an immutable snapshot, never another agent's private transcript.
      Object.setPrototypeOf(shared, null);
      emit('task.started', { remainingModelCalls: remainingCalls }, scope);
      const unitAccount = width > 1 || reserve > 0 ? ledger!.scope(task.id, { calls: remainingCalls,
        tools: ledger!.snapshot().remainingTools, reserveCalls: input.some(t => t.id === task.id) ? 0 : reserve }) : undefined;
      try {
        const beforeCalls = ledger?.usage.modelCalls;
        result = await runtime.execute(agent, freezeDeep(structuredClone(task)), {
          shared: freezeDeep(shared), emit, signal, maxModelCalls: remainingCalls, budget: unitAccount ?? ledger,
        });
        validateResult(result);
        if(result.workUnit&&(!options.workUnits?.verifyWorkUnit(result.workUnit,{rootTaskId:task.rootTaskId??task.id,workUnitId:task.id,actor:agent.id})
          ||result.completedBy!=='work_unit_service'||result.workUnit.payloadHash!==createHash('sha256').update(result.answer).digest('hex')))throw new Error('Work-unit success lacks a valid scoped service receipt');
        if(result.completedBy==='work_unit_service'&&!result.workUnit)throw new Error('Missing work-unit receipt');
        if (task.outputKind === 'artifact' && result.status === 'success' && (!result.artifact || result.artifact.workUnitId !== task.id
          || !options.artifacts?.verify(result.artifact, { rootTaskId: task.rootTaskId ?? task.id, actor: agent.id }))) throw new Error('Artifact runtime success lacks a valid service receipt');
        if (ledger && result.usage.modelCalls !== (unitAccount ? unitAccount.usage.modelCalls : ledger.usage.modelCalls - beforeCalls!)) throw new Error('Runtime bypassed the shared model resource account');
        if (result.taskId !== task.id || result.agentId !== agent.id) throw new Error('Runtime returned mismatched task/agent IDs.');
        if (!ledger) for (const key of Object.keys(usage) as (keyof Usage)[]) usage[key] += result.usage[key];
        if (result.usage.modelCalls > remainingCalls) {
          budgetOverrun = true;
          result = { ...result, status: 'failed', error: 'Runtime exceeded its supplied model-call budget.' };
        }
      } catch (error) {
        runtimeFault = true;
        if (width > 1) controller.abort();
        result = failure(task, agent.id, error instanceof Error ? error.message : 'Runtime failed.');
        if (unitAccount) result.usage = unitAccount.usage;
      }
    }
    const saved = freezeDeep(structuredClone(result));
    completed.set(task.id, saved);
    emit(`task.${saved.status === 'success' ? 'completed' : saved.status}`, { answer: saved.answer, error: saved.error, elapsedMs: saved.elapsedMs, usage: saved.usage }, scope);
    return saved;
  }

  function pump(): void {
    while (inFlight.size < width) {
      const index = pending.findIndex(item => !busyActors.has(item.agent.id));
      if (index < 0) return;
      const item = pending.splice(index, 1)[0]!;
      busyActors.add(item.agent.id);
      const work = executeOne(item.task, item.agent).then(item.resolve, item.reject).finally(() => {
        inFlight.delete(work); busyActors.delete(item.agent.id); pump();
      });
      inFlight.add(work);
    }
  }
  function execute(task: Task, agent: AgentDefinition): Promise<TaskResult> {
    if (closed) return Promise.reject(new Error('Strategy execution gateway closed'));
    if (width === 1) {
      const next = queue.then(() => executeOne(task, agent));
      queue = next.then(() => undefined, () => undefined);
      return next;
    }
    return new Promise((resolve, reject) => { pending.push({ task, agent, resolve, reject }); pump(); });
  }
  async function closeAndDrain(): Promise<void> {
    if (width === 1) { await queue; closed = true; return; }
    closed = true;
    if (pending.length || inFlight.size) controller.abort();
    pump();
    while (inFlight.size) await Promise.all([...inFlight]);
  }

  const completeArtifact = (rootTaskId: string, receipt: ArtifactReceipt): TaskResult => {
    const root = input.find((task) => task.id === rootTaskId);
    if (!root || root.outputKind !== 'artifact' || !options.artifacts?.verify(receipt, { rootTaskId, scope: 'root' })) throw new Error('No valid service-issued root artifact receipt');
    const existing = completed.get(rootTaskId);
    if (existing?.artifact?.id === receipt.id) return existing;
    const result: TaskResult = { taskId: rootTaskId, agentId: receipt.actor, status: 'success', answer: '', elapsedMs: performance.now() - started,
      usage: emptyUsage(), completedBy: 'artifact_service', artifact: receipt,
      execution: existing?.execution ?? { status: 'artifact_terminated', reason: 'Deterministic service completion; no model call' } };
    completed.set(rootTaskId, freezeDeep(structuredClone(result)));
    emit('task.artifact_completed', { receipt, resources: ledger?.snapshot(), modelCallAdded: false }, { taskId: rootTaskId, agentId: receipt.actor });
    return result;
  };
  let results: TaskResult[];
  try {
    results = await strategy.run({ tasks: input, agents: registry.list(), execute, emit, signal, budget: ledger, completeArtifact });
    await closeAndDrain();
    const ids = new Set<string>();
    for (const result of results) {
      validateResult(result);
      if (result.status === 'success' && !isDeepStrictEqual(result, completed.get(result.taskId))) {
        throw new Error(`Strategy returned unsupported success for task ${result.taskId}; execute a final root task through the runtime.`);
      }
      if (ids.has(result.taskId)) throw new Error(`Strategy returned duplicate task ${result.taskId}.`);
      ids.add(result.taskId);
    }
    if (results.length !== tasks.length || tasks.some((task) => !ids.has(task.id))) {
      throw new Error('Strategy must return one final result for every input task.');
    }
    const byId = new Map(results.map((result) => [result.taskId, result]));
    results = tasks.map((task) => structuredClone(byId.get(task.id)!));
  } catch (error) {
    await closeAndDrain();
    const message = error instanceof Error ? error.message : 'Strategy failed.';
    emit('strategy.failed', { error: message });
    results = tasks.map((task) => failure(task, completed.get(task.id)?.agentId ?? task.agentId ?? '', message));
  }

  let checked = 0;
  let passed = 0;
  for (let index = 0; index < tasks.length; index++) {
    const checks = tasks[index]!.expectedContains;
    if (!checks?.length) continue;
    checked++;
    const result = results[index]!;
    const success = result.status === 'success' && checks.every((part) => result.answer.includes(part));
    if (success) passed++;
    emit('evaluation.checked', { passed: success, kind: 'expectedContains' }, { taskId: result.taskId, agentId: result.agentId });
  }
  const report: RunReport = {
    schemaVersion: 1, runId, name: config.name, provider: config.runtime.provider, model: config.runtime.model,
    strategy: strategy.id, status: !runtimeFault && !budgetOverrun && results.every((result) => result.status === 'success') && checked === passed ? 'success' : 'failed',
    startedAt, elapsedMs: performance.now() - started, results, usage,
    evaluation: { checked, passed, successRate: checked ? passed / checked : null },
    ...(ledger && options.artifacts ? { contracts: { completion: 'artifact-v2' as const, resources: 'root-account-v2' as const } } : {}),
  };
  emit('run.completed', { status: report.status, elapsedMs: report.elapsedMs, usage, evaluation: report.evaluation });
  return report;
}
