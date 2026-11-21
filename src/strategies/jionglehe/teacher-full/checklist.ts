import type { TeacherRequest } from './runtime.js';

/** The policy and tool builder must agree on the exact current owner duty. */
export function checklistEnabled(request: TeacherRequest, agentId: string): boolean {
  return Boolean(request.acceptanceChecklist && request.mode === 'work'
    && request.order?.owner === agentId && request.acceptanceChecklist.testerId === agentId
    && !request.acceptedDelivery && request.developmentProfile !== 'bounded-handoff-v1');
}

/** Duplicate IDs are rejected as a group, independent of patch order. */
export function duplicateChecklistIds(patch: readonly { id: string }[]): Set<string> {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const check of patch) {
    if (seen.has(check.id)) duplicates.add(check.id);
    seen.add(check.id);
  }
  return duplicates;
}
