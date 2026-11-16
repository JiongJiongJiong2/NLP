import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { executeCode, executorVersion } from '../../src/services/code-executor.js';
import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
/** Independent post-run checks. Hidden cases never enter the task runtime. */
export async function scoreCodeArtifact(manifestPath: string, spec: { artifact: string; cases: { input: unknown; expected: unknown }[] }) {
 const manifestText = readFileSync(manifestPath, 'utf8');
 const manifest = JSON.parse(manifestText) as { files: { filename: string; sha256: string }[] };
 if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*\.txt$/.test(spec.artifact) || !spec.cases.length) throw Error('CODE_SCORE_SPEC_INVALID');
 const record = manifest.files.find(f => f.filename === spec.artifact);
 const code = readFileSync(join(dirname(manifestPath), spec.artifact), 'utf8');
 if (!record || documentHash(code) !== record.sha256) throw Error('CODE_SCORE_ARTIFACT_CHANGED');
 const execution = await executeCode(code, spec.cases.map(c => c.input), { timeoutMs: 5000 });
 const cases = spec.cases.map((c, index) => ({ index, passed: execution.cases[index]?.ok === true && isDeepStrictEqual(execution.cases[index]?.value, c.expected) }));
 return { artifactHash: documentHash(manifestText), executorVersion, execution, cases,
  passed: execution.status === 'completed' && cases.every(c => c.passed), explanationAcceptance: 'requires_independent_review' };
}
