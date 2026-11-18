import type { TeacherFullAttempt, TeacherScenario } from './budget.js';

export const teacherScenarios: readonly TeacherScenario[] = ['software', 'newsroom', 'fund'];
/** Ledger array order is reservation order; retain the report's finalized-attempt semantics. */
export function latestFinalizedTeacherAttempts(attempts: readonly TeacherFullAttempt[], suiteId: string) {
  const latest = new Map<TeacherScenario, TeacherFullAttempt>();
  for (const attempt of attempts) if (attempt.phase === 'final' && attempt.suiteId === suiteId
    && attempt.status !== 'reserved' && attempt.scenarioId) latest.set(attempt.scenarioId, attempt);
  return latest;
}
/** Delivery must never fall back to a previous pass or proceed with unresolved usage. */
export function requireTeacherDeliverySelection(attempts: readonly TeacherFullAttempt[], suiteId: string) {
  const suiteAttempts = attempts.filter(attempt => attempt.phase === 'final' && attempt.suiteId === suiteId);
  if (suiteAttempts.some(attempt => attempt.status !== 'settled' || attempt.usageComplete !== true))
    throw new Error('All final suite attempts must be settled with complete usage before delivery');
  const latest = latestFinalizedTeacherAttempts(attempts, suiteId);
  return teacherScenarios.map(scenario => {
    const attempt = latest.get(scenario);
    if (!attempt || attempt.status !== 'settled' || attempt.usageComplete !== true || attempt.passed !== true)
      throw new Error('Latest finalized scenario has no validated result: ' + scenario);
    return attempt;
  });
}
export function requireTeacherExportSelection(metadata: { selectedAttemptIds?: unknown }, selectedAttemptIds: readonly string[]) {
  if (!Array.isArray(metadata.selectedAttemptIds) || JSON.stringify(metadata.selectedAttemptIds) !== JSON.stringify(selectedAttemptIds))
    throw new Error('Prepared export has missing or changed final attempt selection; independent provenance must be verified before retry');
}
