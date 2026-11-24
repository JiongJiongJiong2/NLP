import type { TaskResult } from './contracts.js';

export function dependencyFailures(results: readonly (TaskResult | undefined)[]): NonNullable<TaskResult['failureCauses']> {
  const failures = results.flatMap(result => !result || (result.status === 'success' && result.completion !== 'partial') ? [] : result.failureCauses?.length ? result.failureCauses : [{ taskId: result.taskId, agentId: result.agentId, error: result.error ?? 'Required work remains incomplete' }]);
  return [...new Map(failures.map(failure => [failure.taskId, structuredClone(failure)])).values()];
}
