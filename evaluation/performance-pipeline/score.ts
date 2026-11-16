if (process.env.NLP_PERFORMANCE_EXECUTION === '1') throw Error('SCORER_IMPORTED_DURING_EXECUTION');
import { readFileSync } from 'node:fs';
import { digest, canonical, parse } from '../../src/strategies/bounty/text-evidence/contracts.js';
import { validateMemo } from '../../src/strategies/bounty/performance-pipeline/memo.js';
import { FinalSchema, type EvidenceTask } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
import { CorpusStore } from '../../src/strategies/bounty/text-evidence/corpus.js';
/** Private structured-fact rubric. No model judge and no substring-based semantic claims. */
export interface Gold {
  version: 'performance-structured-gold-v1'; taskId: string;
  targets: { targetId: string; verdict: 'supported' | 'refuted' | 'insufficient';
    findings: Record<string, string[]>; evidencePackages: string[][]; evidenceRequirements?: string[][][] }[];
}
export function gradeFinal(raw: unknown, task: EvidenceTask, corpus: CorpusStore, gold: Gold) {
  if (gold.version !== 'performance-structured-gold-v1' || gold.taskId !== task.id ||
    gold.targets.length !== task.targets.length || new Set(gold.targets.map(t => t.targetId)).size !== task.targets.length ||
    task.targets.some(t => !gold.targets.some(g => g.targetId === t.id))) throw Error('GOLD_TASK_MISMATCH');
  if (gold.targets.some(g => canonical(Object.keys(g.findings).sort()) !== canonical([...(task.targets.find(t => t.id === g.targetId)!.requiredFields ?? [])].sort()) || Object.values(g.findings).some(values => !values.length) || !g.evidencePackages.length || g.verdict !== 'insufficient' && g.evidencePackages.some(pack => !pack.length) || g.evidenceRequirements !== undefined && !g.evidenceRequirements.length || g.evidenceRequirements?.some(requirement => !requirement.length || requirement.some(pack => !pack.length)))) throw Error('GOLD_PUBLIC_FIELD_MISMATCH');
  let answer: ReturnType<typeof parse<typeof FinalSchema>> | ReturnType<typeof validateMemo>;
  try { answer = task.deliveryFormat === 'structured-memo-v1' ? validateMemo(task,raw) : parse(FinalSchema, raw); }
  catch { return { structuredPass: false, targets: [], reason: 'invalid_format', proseReviewRequired: task.deliveryFormat !== 'structured-memo-v1' }; }
  if (answer.taskId !== task.id || answer.claims.length !== task.targets.length || new Set(answer.claims.map(c => c.targetId)).size !== task.targets.length)
    return { structuredPass: false, targets: [], reason: 'target_coverage', proseReviewRequired: task.deliveryFormat !== 'structured-memo-v1' };
  const targets = gold.targets.map(expected => {
    const claim = answer.claims.find(c => c.targetId === expected.targetId);
    if (!claim) return { targetId: expected.targetId, passed: false, reasons: ['missing_target'] };
    const reasons: string[] = [];
    if (claim.verdict !== expected.verdict) reasons.push('wrong_verdict');
    // Explicit values, including conditions/version, are scored exactly after Unicode/whitespace normalization.
    const normalize = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, ' ');
    for (const [key, values] of Object.entries(expected.findings)) {
      const actual = claim.findings && Object.hasOwn(claim.findings, key) && typeof claim.findings[key] === 'string' ? claim.findings[key]! : '';
      if (!values.some(v => normalize(v) === normalize(actual))) reasons.push(`wrong_or_missing_finding:${key}`);
    }
    const refs = new Set<string>();
    for (const ref of claim.citations) {
      try { corpus.read(ref); refs.add(`${ref.docId}/${ref.passageId}`); }
      catch { reasons.push('fabricated_or_stale_reference'); }
    }
    const completeEvidence = expected.evidenceRequirements ? expected.evidenceRequirements.every(requirement => requirement.some(pack => pack.every(ref => refs.has(ref)))) : expected.evidencePackages.some(pack => pack.every(ref => refs.has(ref)));
    if (!completeEvidence) reasons.push('missing_necessary_evidence');
    return { targetId: expected.targetId, passed: reasons.length === 0, reasons };
  });
  return { structuredPass: targets.every(t => t.passed), targets, reason: null, proseReviewRequired: task.deliveryFormat !== 'structured-memo-v1' };
}
export function gradeSealed(outputPath: string, task: EvidenceTask, corpus: CorpusStore, gold: Gold,
  review?: { outputSha256: string; allExplanationsAndMarkdownConsistent: boolean; reviewer: string; limitation: string }) {
  const raw = readFileSync(outputPath), seal = JSON.parse(readFileSync(`${outputPath}.seal.json`, 'utf8'));
  if (seal.version !== 'performance-output-seal-v1' || seal.outputSha256 !== digest(raw) || seal.taskSha256 !== digest(canonical(task)) || seal.corpusSha256 !== corpus.sha256) throw Error('SCORE_SEAL_MISMATCH');
  const output = JSON.parse(raw.toString('utf8'));
  const structured = gradeFinal(output.final, task, corpus, gold);
  const reviewValid = review !== undefined && review.outputSha256 === seal.outputSha256 && review.reviewer.trim().length > 0 && review.limitation.trim().length > 0;
  let actualFinal: unknown = null;
  try { actualFinal = JSON.parse(output.report?.results?.[0]?.answer); } catch { /* invalid runtime text is an ordinary failed submission */ }
  const submitted = output.report?.results?.[0]?.taskId === task.id && output.report.results[0].status === 'success' &&
    canonical(actualFinal) === canonical(output.final) && output.validationError === null;
  return { ...structured, submitted, methodCompliance: output.methodCompliance === true,
    rootPass: !structured.proseReviewRequired ? structured.structuredPass && submitted && output.methodCompliance === true : reviewValid ? structured.structuredPass && submitted && output.methodCompliance === true && review!.allExplanationsAndMarkdownConsistent : null,
    reviewStatus: !structured.proseReviewRequired ? 'canonical_structured_memo_no_llm_judge' : reviewValid ? 'reviewed_with_disclosed_limitations' : 'required', outputSha256: seal.outputSha256 };
}
