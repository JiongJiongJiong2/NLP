import { emptyUsage, type CollaborationStrategy, type StrategyContext, type Task, type TaskResult } from '../core/contracts.js';
import { AgentRegistry } from '../core/registry.js';

/** Stable topological order; cycles and missing dependencies fail before any model call. */
export function orderTasks(tasks: readonly Task[]): Task[] {
  const byId = new Map<string, Task>();
  for (const task of tasks) {
    if (!task.id.trim()) throw new Error('Task IDs must not be empty.');
    if (byId.has(task.id)) throw new Error(`Duplicate task ID: ${task.id}`);
    byId.set(task.id, task);
  }
  const visited = new Set<string>();
  const active = new Set<string>();
  const ordered: Task[] = [];
  function visit(task: Task): void {
    if (visited.has(task.id)) return;
    if (active.has(task.id)) throw new Error(`Task dependency cycle at ${task.id}.`);
    active.add(task.id);
    for (const id of task.dependsOn ?? []) {
      const dependency = byId.get(id);
      if (!dependency) throw new Error(`Task ${task.id} depends on unknown task ${id}.`);
      visit(dependency);
    }
    active.delete(task.id);
    visited.add(task.id);
    ordered.push(task);
  }
  for (const task of tasks) visit(task);
  return ordered;
}

function notExecuted(task: Task, status: 'failed' | 'skipped', error: string): TaskResult {
  return { taskId: task.id, agentId: task.agentId ?? '', status, error, answer: '', elapsedMs: 0, usage: emptyUsage() };
}

async function runBaseline(context: StrategyContext, mode: 'single' | 'round-robin'): Promise<TaskResult[]> {
  const registry = new AgentRegistry(context.agents);
  const results = new Map<string, TaskResult>();
  let cursor = 0;
  for (const task of orderTasks(context.tasks)) {
    let result: TaskResult;
    const unsuccessfulDependency = (task.dependsOn ?? []).find((id) => results.get(id)?.status !== 'success');
    if (unsuccessfulDependency) {
      result = notExecuted(task, 'skipped', `Dependency ${unsuccessfulDependency} did not succeed.`);
    } else if (context.signal?.aborted) {
      result = notExecuted(task, 'skipped', 'Run cancelled.');
    } else {
      try {
        const agent = mode === 'single' ? registry.list()[0]! : registry.select(task, cursor++);
        if (mode === 'single' && task.agentId && task.agentId !== agent.id) {
          throw new Error(`Single-agent baseline only uses ${agent.id}; task ${task.id} requests ${task.agentId}.`);
        }
        if (!registry.supports(agent, task)) throw new Error(`Agent ${agent.id} lacks capabilities for task ${task.id}.`);
        result = await context.execute(task, agent);
        results.set(task.id, result);
        continue;
      } catch (error) {
        result = notExecuted(task, 'failed', error instanceof Error ? error.message : 'Task routing failed.');
      }
    }
    context.emit(`task.${result.status}`, { error: result.error }, { taskId: task.id, agentId: result.agentId });
    results.set(task.id, result);
  }
  return context.tasks.map((task) => results.get(task.id)!);
}

export const singleAgentStrategy: CollaborationStrategy = {
  id: 'single',
  run: (context) => runBaseline(context, 'single'),
};

/** Fixed sequential dispatch, not the team's proposed dynamic blackboard algorithm. */
export const roundRobinStrategy: CollaborationStrategy = {
  id: 'round-robin',
  run: (context) => runBaseline(context, 'round-robin'),
};
