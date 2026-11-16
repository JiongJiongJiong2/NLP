import { Type, type Static } from '@sinclair/typebox';
import { ClaimSchema, type EvidenceTask } from './contracts.js';
import { id, str, parse, canonical } from '../text-evidence/contracts.js';
export const StructuredClaimSchema = Type.Omit(ClaimSchema, ['explanation']);
export const MemoInputSchema = Type.Object({ taskId: id, claims: Type.Array(StructuredClaimSchema, { minItems: 1, maxItems: 8 }) }, { additionalProperties: false });
export const MemoFinalSchema = Type.Object({ ...MemoInputSchema.properties, markdown: str(16000) }, { additionalProperties: false });
export type StructuredFinal = Static<typeof MemoFinalSchema>;
const cell = (value: string) => value.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\\/g,'\\\\').replace(/\|/g,'\\|').replace(/`/g,'\\`').replace(/\r?\n/g,'<br>');
/** Rendering takes only public task + submitted claims. No truth labels, hidden facts or corrected answer. */
export function renderMemo(task: EvidenceTask, input: Static<typeof MemoInputSchema>): string {
  if (input.taskId !== task.id || input.claims.length !== task.targets.length || new Set(input.claims.map(c=>c.targetId)).size !== task.targets.length) throw Error('MEMO_TARGET_COVERAGE');
  const lines = [`# Evidence memo: ${cell(task.id)}`, '', 'Scope: supplied source snapshots and public decision rules.', ''];
  for (const target of task.targets) {
    const claim = input.claims.find(c=>c.targetId===target.id); if (!claim) throw Error('MEMO_TARGET_COVERAGE');
    const keys = target.requiredFields ?? [];
    if (canonical(Object.keys(claim.findings ?? {}).sort()) !== canonical([...keys].sort())) throw Error('MEMO_FINDING_KEYS');
    lines.push(`## ${cell(target.id)}`, '', `Proposition: ${cell(target.question)}`, '', `Verdict: **${claim.verdict}**`, '', '| Finding | Value |', '| --- | --- |');
    for (const key of keys) lines.push(`| ${cell(key)} | ${cell(claim.findings![key]!)} |`);
    lines.push('', 'Read references (including any additional background):');
    const references = [...new Set(claim.citations.map(r=>`${r.docId}/${r.passageId} sha256:${r.passageSha256}`))].sort();
    for (const ref of references) lines.push(`- ${cell(ref)}`);
    if (!references.length) lines.push('- none');
    lines.push('');
  }
  const markdown=lines.join('\n'); if(markdown.length>16000)throw Error('CANONICAL_MEMO_LIMIT'); return markdown;
}
export function prepareMemo(task: EvidenceTask, input: unknown): StructuredFinal {
  const parsed = parse(MemoInputSchema,input); return {...parsed,markdown:renderMemo(task,parsed)};
}
export function validateMemo(task: EvidenceTask, input: unknown): StructuredFinal {
  const parsed = parse(MemoFinalSchema,input); if(parsed.markdown!==renderMemo(task,parsed))throw Error('MEMO_MARKDOWN_NOT_CANONICAL'); return parsed;
}
