import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  emptyUsage,
  type AgentDefinition,
  type AgentRuntime,
  type CollaborationStrategy,
  type EmitEvent,
  type ExecutionLimits,
  type RunConfig,
  type RunReport,
  type Task,
  type TaskResult,
  type Usage,
} from './contracts.js';
import { AgentRegistry } from './registry.js';
import { dependencyFailures } from './dependencies.js';
import { orderTasks, roundRobinStrategy, singleAgentStrategy } from '../strategies/baselines.js';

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
  if (result.completion !== undefined && result.completion !== 'partial') throw new Error('Invalid completion state.');
  if (result.failureCauses !== undefined && (!Array.isArray(result.failureCauses) || result.failureCauses.some(cause => !cause || typeof cause.taskId !== 'string' || typeof cause.agentId !== 'string' || typeof cause.error !== 'string'))) throw new Error('Invalid failure causes.');
}

function failure(task: Task, agentId: string, error: string, status: 'failed' | 'skipped' = 'failed'): TaskResult {
  return { taskId: task.id, agentId, status, error, answer: '', elapsedMs: 0, usage: emptyUsage() };
}

export interface RunOptions {
  signal?: AbortSignal;
  strategy?: CollaborationStrategy;
  /** Supply the trace writer's ID so report and JSONL events share one identity. */
  runId?: string;
  /** Historical results are readable context, never charged as new executions. */
  initialShared?: readonly TaskResult[];
}

/** Executes strategies through one bounded, sequential runtime gateway. */
export async function runExperiment(
  config: RunConfig,
  tasks: Task[],
  runtime: AgentRuntime,
  emit: EmitEvent,
  options: RunOptions = {},
): Promise<RunReport> {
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
  const usage = emptyUsage();
  const completed = new Map<string, TaskResult>();
  for (const result of options.initialShared ?? []) {
    validateResult(result);
    if (typeof result.taskId !== 'string' || !result.taskId.trim() || typeof result.agentId !== 'string') throw new Error('Invalid historical result identity.');
    if (tasks.some((task) => task.id === result.taskId) || completed.has(result.taskId)) throw new Error('Historical task IDs must be unique and distinct from new root IDs.');
    completed.set(result.taskId, freezeDeep(structuredClone(result)));
  }
  const invoked = new Set<string>();
  let attempts = 0;
  let runtimeFault = false;
  let budgetOverrun = false;
  let queue: Promise<void> = Promise.resolve();
  const input = freezeDeep(structuredClone(tasks));

  emit('run.started', { runId, name: config.name, provider: config.runtime.provider, model: config.runtime.model, strategy: strategy.id, taskCount: tasks.length });

  const getBudget = () => Object.freeze({ maxModelCalls: config.maxModelCalls, usedModelCalls: usage.modelCalls,
    remainingModelCalls: Math.max(0, config.maxModelCalls - usage.modelCalls), remainingTasks: Math.max(0, config.maxTasks - attempts) });

  async function executeOne(task: Task, requestedAgent: AgentDefinition, limits: ExecutionLimits): Promise<TaskResult> {
    if (!task.id.trim()) throw new Error('Task IDs must not be empty.');
    if (invoked.has(task.id)) throw new Error(`Task ${task.id} was already executed; use a unique subtask ID.`);
    invoked.add(task.id);
    const agent = registry.get(requestedAgent.id);
    const scope = { taskId: task.id, agentId: agent.id };
    let result: TaskResult;
    const dependencies = (task.dependsOn ?? []).map(id => completed.get(id));
    const causes = dependencyFailures(dependencies);
    const prerequisite = (task.dependsOn ?? []).find(id => !completed.has(id) || (task.dependsOnMode !== 'settled' && (completed.get(id)?.status !== 'success' || completed.get(id)?.completion === 'partial')));
    const reserved = limits.reserveModelCalls ?? 0;
    const available = Math.max(0, config.maxModelCalls - usage.modelCalls - reserved);
    const remainingCalls = Math.min(available, limits.maxModelCalls === undefined ? available : Math.min(limits.maxModelCalls, config.runtime.maxTurns));
    if (options.signal?.aborted) {
      result = failure(task, agent.id, 'Run cancelled.', 'skipped');
    } else if (prerequisite) {
      result = { ...failure(task, agent.id, `Dependency ${prerequisite} has not succeeded.`, 'skipped'), ...(causes.length ? { failureCauses: causes } : {}) };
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
    } else if (!remainingCalls) {
      result = failure(task, agent.id, 'Remaining model calls are reserved for later stages.');
    } else {
      attempts++;
      const shared = Object.fromEntries([...completed].map(([id, value]) => [id, structuredClone(value)]));
      // Each execution sees an immutable snapshot, never another agent's private transcript.
      Object.setPrototypeOf(shared, null);
      emit('task.started', { remainingModelCalls: remainingCalls, runRemainingModelCalls: config.maxModelCalls - usage.modelCalls,
        reservedModelCalls: reserved, ...(limits.phase ? { budgetPhase: limits.phase } : {}) }, scope);
      try {
        result = await runtime.execute(agent, freezeDeep(structuredClone(task)), {
          shared: freezeDeep(shared), emit, signal: options.signal, maxModelCalls: remainingCalls,
          ...(limits.phase ? { budgetPhase: limits.phase } : {}),
        });
        validateResult(result);
        if (result.taskId !== task.id || result.agentId !== agent.id) throw new Error('Runtime returned mismatched task/agent IDs.');
        for (const key of Object.keys(usage) as (keyof Usage)[]) usage[key] += result.usage[key];
        if (result.usage.modelCalls > remainingCalls) {
          budgetOverrun = true;
          result = { ...result, status: 'failed', error: 'Runtime exceeded its supplied model-call budget.' };
        }
      } catch (error) {
        runtimeFault = true;
        result = failure(task, agent.id, error instanceof Error ? error.message : 'Runtime failed.');
      }
    }
    if (task.dependsOnMode === 'settled' && causes.length && result.status === 'success') result = { ...result, completion: 'partial', failureCauses: causes };
    const saved = freezeDeep(structuredClone(result));
    completed.set(task.id, saved);
    emit(`task.${saved.status === 'success' ? 'completed' : saved.status}`, { answer: saved.answer, error: saved.error, completion: saved.completion, failureCauses: saved.failureCauses, elapsedMs: saved.elapsedMs, usage: saved.usage }, scope);
    return saved;
  }

  // Serializing this boundary also keeps Promise.all-based plugins within one exact run budget.
  function execute(task: Task, agent: AgentDefinition, limits: ExecutionLimits = {}): Promise<TaskResult> {
    const savedLimits = structuredClone(limits);
    if (savedLimits.maxModelCalls !== undefined && (!Number.isSafeInteger(savedLimits.maxModelCalls) || savedLimits.maxModelCalls < 1)) throw new Error('Execution maxModelCalls must be a positive integer.');
    if (savedLimits.reserveModelCalls !== undefined && (!Number.isSafeInteger(savedLimits.reserveModelCalls) || savedLimits.reserveModelCalls < 0)) throw new Error('Execution reserveModelCalls must be a non-negative integer.');
    if (savedLimits.phase !== undefined && (typeof savedLimits.phase !== 'string' || !savedLimits.phase.trim() || savedLimits.phase.length > 80)) throw new Error('Invalid execution budget phase.');
    const next = queue.then(() => executeOne(task, agent, savedLimits));
    queue = next.then(() => undefined, () => undefined);
    return next;
  }

  let results: TaskResult[];
  try {
    results = await strategy.run({ tasks: input, agents: registry.list(), execute, getBudget, emit, signal: options.signal });
    await queue;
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
    await queue;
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
    const success = result.status === 'success' && result.completion !== 'partial' && checks.every((part) => result.answer.includes(part));
    if (success) passed++;
    emit('evaluation.checked', { passed: success, kind: 'expectedContains' }, { taskId: result.taskId, agentId: result.agentId });
  }
  const report: RunReport = {
    schemaVersion: 1, runId, name: config.name, provider: config.runtime.provider, model: config.runtime.model,
    strategy: strategy.id, status: !runtimeFault && !budgetOverrun && results.every((result) => result.status === 'success' && result.completion !== 'partial') && checked === passed ? 'success' : 'failed',
    startedAt, elapsedMs: performance.now() - started, results, usage,
    evaluation: { checked, passed, successRate: checked ? passed / checked : null },
  };
  emit('run.completed', { status: report.status, elapsedMs: report.elapsedMs, usage, evaluation: report.evaluation });
  return report;
}
