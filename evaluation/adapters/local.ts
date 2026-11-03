import type { RunReport, Task } from '../../src/index.js';
import type { SystemOutput, TaskPackage } from '../contracts.js';

/** Public inputs only. No scorer module or answer store is imported here. */
export function toRuntimeTask(task: TaskPackage): Task {
  return { id: task.id, prompt: task.prompt };
}

export function toSystemOutput(report: RunReport, taskId: string, timedOut = false): SystemOutput {
  const result = report.results.find((row) => row.taskId === taskId);
  if (!result) throw new Error(`Missing root output: ${taskId}`);
  const executionStatus = timedOut || /^Task timed out after /i.test(result.error ?? '') ? 'timeout'
    : result.status === 'success' ? 'completed'
      : /budget exhausted|model call limit reached/i.test(result.error ?? '') ? 'budget_exhausted' : 'failed';
  return { taskId, finalAnswer: result.answer, artifactRefs: [], executionStatus };
}
