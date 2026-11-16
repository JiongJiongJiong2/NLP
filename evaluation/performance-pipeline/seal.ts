import { readFileSync, writeFileSync } from 'node:fs';
import { digest, canonical } from '../../src/strategies/bounty/text-evidence/contracts.js';
import type { EvidenceTask } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
import type { CorpusStore } from '../../src/strategies/bounty/text-evidence/corpus.js';
/** Persist only after all root outputs exist. A seal never includes itself. */
export function sealScoreInput(outputPath: string, task: EvidenceTask, corpus: CorpusStore) {
  const seal = { version: 'performance-output-seal-v1', outputSha256: digest(readFileSync(outputPath)), taskSha256: digest(canonical(task)), corpusSha256: corpus.sha256 };
  writeFileSync(`${outputPath}.seal.json`, JSON.stringify(seal, null, 2) + '\n', { flag: 'wx' }); return seal;
}
