import type { createHandoffPlan } from './plan.js';
export interface ComparisonRow {
 taskId: string; method: 'S' | 'B' | 'R'; execution: 'not_run' | 'failed' | 'submitted';
 semanticPassed: boolean | null; methodCompliant: boolean | null;
 elapsedMs: number | null; logical: number; http: number; knownTokens: number | null; usageComplete: boolean;
}
/** Descriptive only. No imputation of missing quality, time or tokens. */
export function summarizeHandoff(plan: ReturnType<typeof createHandoffPlan>, observed: ComparisonRow[]) {
 for (const row of observed) {
  if (![row.logical, row.http].every(n => Number.isSafeInteger(n) && n >= 0) ||
   row.knownTokens !== null && (!Number.isSafeInteger(row.knownTokens) || row.knownTokens < 0) ||
   row.elapsedMs !== null && (!Number.isFinite(row.elapsedMs) || row.elapsedMs < 0) ||
   row.execution === 'not_run' && (row.logical !== 0 || row.http !== 0 || row.semanticPassed !== null)) throw Error('REPORT_INVALID_MEASUREMENT');
 }
 const keys = observed.map(r => `${r.taskId}/${r.method}`);
 if (new Set(keys).size !== keys.length) throw Error('REPORT_DUPLICATE_RESULT');
 const rows = plan.inputs.flatMap(input => input.methods.map(method => observed.find(r => r.taskId === input.id && r.method === method) ?? {
  taskId: input.id, method: method as ComparisonRow['method'], execution: 'not_run' as const, semanticPassed: null, methodCompliant: null,
  elapsedMs: null, logical: 0, http: 0, knownTokens: null, usageComplete: false
 }));
 if (rows.filter(r => keys.includes(`${r.taskId}/${r.method}`)).length !== observed.length) throw Error('REPORT_UNPLANNED_RESULT');
 return { version: 'handoff-comparison-v1', planHash: plan.planHash, rows,
  totals: { logical: rows.reduce((n, r) => n + r.logical, 0), http: rows.reduce((n, r) => n + r.http, 0),
   knownTokens: rows.reduce((n, r) => n + (r.knownTokens ?? 0), 0), unknownTokenRows: rows.filter(r => r.execution !== 'not_run' && !r.usageComplete).length },
  methods: ['S', 'B', 'R'].map(method => { const group = rows.filter(r => r.method === method); return { method, planned: group.length,
   submitted: group.filter(r => r.execution === 'submitted').length, semanticallyPassed: group.filter(r => r.semanticPassed === true).length,
   compliantPassed: group.filter(r => r.semanticPassed === true && r.methodCompliant === true).length,
   notRun: group.filter(r => r.execution === 'not_run').length, ungraded: group.filter(r => r.execution !== 'not_run' && r.semanticPassed === null).length }; }),
  conclusion: observed.length ? 'Inspect paired task results before choosing a default; no statistical claim computed.' : 'No model experiments run; no evidence of incremental benefit.' };
}
