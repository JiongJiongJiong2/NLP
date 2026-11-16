import { terms } from '../text-evidence/corpus.js';
export type Experience = { version: 1; id: string; procedure: string; condition: string; invalidWhen: string; observationCount: number; successCount: number; failureCount: number; sourceRunIds: string[] };
export interface Observation { phase?: string; tools?: string[]; errors?: string[] }
/** A bounded procedural vocabulary, never task facts, gold, answers or private transcripts. */
export const procedures = {
  'source-before-claim': { procedure: 'Read full passages, check applicable versions, and publish only citations with recorded provenance. Structure checks do not prove inference.', condition: 'Multi-source evidence tasks', invalidWhen: 'No relevant corpus is available; preserve uncertainty instead of inventing sources.', tags: 'source evidence version applicable citation provenance' },
  'structured-fields': { procedure: 'Check the public requiredFields and tool schema before submission. Repair missing fields without treating structure feedback as a correct verdict.', condition: 'Structured findings or schema/provenance errors occurred', invalidWhen: 'A structure check cannot resolve a semantic disagreement.', tags: 'schema findings field structured format' },
  'bounded-dependency': { procedure: 'Request one concrete dependency, yield to release the slot, and inspect the peer result or refusal before continuing. Do not recursively delegate.', condition: 'Independent role work requires a specific dependency', invalidWhen: 'No remaining budget or the recipient has no useful independent work.', tags: 'dependency delegation peer collaboration' },
  'isolated-computation': { procedure: 'Use only pure solve(input) in the isolated guest, inspect every case outcome, and keep self-tests distinct from independent task acceptance.', condition: 'Arithmetic or executable checks support evidence reasoning', invalidWhen: 'Host files, credentials, network or process access would be required.', tags: 'compute code arithmetic test execute' },
  'plan-coverage': { procedure: 'Cover every public target, assign both workers necessary deliverables, and keep dependency paths shallow and acyclic.', condition: 'Owner plans a three-role evidence task', invalidWhen: 'Single-agent execution requires no worker assignment.', tags: 'plan graph target coverage dependent wide' },
  'targeted-conflict': { procedure: 'Request at most one focused repair for a blocking inconsistency or missing target; otherwise finalize with uncertainty rather than repeating all research.', condition: 'Owner triages published deliverables', invalidWhen: 'There is no concrete blocking issue or no remaining work allowance.', tags: 'triage conflict repair uncertainty' },
} as const;
export function validateExperiences(value: unknown): Experience[] {
  if (!Array.isArray(value) || value.length > Object.keys(procedures).length) throw Error('MEMORY_FORMAT');
  const ids = new Set<string>();
  for (const item of value) {
    const rule = typeof item?.id === 'string' && Object.hasOwn(procedures, item.id) ? procedures[item.id as keyof typeof procedures] : undefined;
    if (!rule || ids.has(item.id) || item.version !== 1 || item.procedure !== rule.procedure || item.condition !== rule.condition || item.invalidWhen !== rule.invalidWhen ||
      ![item.observationCount, item.successCount, item.failureCount].every(n => Number.isSafeInteger(n) && n >= 0) || item.successCount + item.failureCount !== item.observationCount ||
      !Array.isArray(item.sourceRunIds) || item.sourceRunIds.length !== item.observationCount || item.sourceRunIds.length > 256 || new Set(item.sourceRunIds).size !== item.sourceRunIds.length ||
      item.sourceRunIds.some((id: unknown) => typeof id !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(id)) ||
      Object.keys(item).some(key => !['version','id','procedure','condition','invalidWhen','observationCount','successCount','failureCount','sourceRunIds'].includes(key))) throw Error('MEMORY_FORMAT');
    ids.add(item.id);
  }
  return structuredClone(value);
}
export function observe(rows: Experience[], unitId: string, success: boolean, observation: Observation = {}) {
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,255}$/.test(unitId)) throw Error('MEMORY_SOURCE_ID');
  const selected = new Set<keyof typeof procedures>();
  if (observation.phase === 'plan') selected.add('plan-coverage');
  else if (observation.phase === 'triage') selected.add('targeted-conflict');
  else selected.add('source-before-claim');
  if (observation.tools?.some(x => ['check_final','publish_packet'].includes(x)) || observation.errors?.some(x => /SCHEMA|FINDING|CITATION|COVERAGE/.test(x))) selected.add('structured-fields');
  if (observation.tools?.includes('delegate_task')) selected.add('bounded-dependency');
  if (observation.tools?.includes('run_isolated_js')) selected.add('isolated-computation');
  const output = validateExperiences(rows);
  for (const id of selected) {
    let row = output.find(x => x.id === id);
    if (!row) { const { procedure, condition, invalidWhen } = procedures[id]; row = { id, version: 1, procedure, condition, invalidWhen, observationCount: 0, successCount: 0, failureCount: 0, sourceRunIds: [] }; output.push(row); }
    if (row.sourceRunIds.includes(unitId)) continue;
    if (row.sourceRunIds.length >= 256) throw Error('MEMORY_HISTORY_BOUND');
    const localFailure = id === 'source-before-claim' && observation.errors?.some(x=>/EVIDENCE|INVESTIGATION/.test(x)) || id === 'structured-fields' && observation.errors?.some(x => /SCHEMA|FINDING|CITATION|COVERAGE/.test(x)) || id === 'bounded-dependency' && observation.errors?.includes('DELEGATION_LIMIT_CYCLE_OR_SCOPE') || id === 'isolated-computation' && observation.errors?.includes('GUEST_CASE_FAILED');
    row.observationCount++; if (success && !localFailure) row.successCount++; else row.failureCount++;
    row.sourceRunIds.push(unitId);
  }
  return validateExperiences(output);
}
export function retrieve(rows: Experience[], query: string) {
  const tokens = new Set(terms(query));
  const score = (row: Experience) => terms(procedures[row.id as keyof typeof procedures].tags).filter(t => tokens.has(t)).length;
  // Exact tie-break is stable. Counts are observations of execution, never correctness labels.
  const selected = validateExperiences(rows).sort((a,b) => score(b)-score(a) || a.id.localeCompare(b.id)).slice(0,3)
    .map(row => ({ ...row, sourceRunIds: row.sourceRunIds.slice(-1) }));
  while (JSON.stringify(selected).length > 4000) selected.pop();
  return selected;
}
