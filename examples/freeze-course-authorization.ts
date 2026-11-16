/** Bind the current goal authorization to a specific local course plan. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const [directory, reference] = process.argv.slice(2);
if (!directory || !reference?.trim()) throw new Error('Pass a course plan directory and its user authorization reference.');
const bytes = readFileSync(join(directory, 'plan.json'));
const plan = JSON.parse(bytes.toString('utf8'));
const scopeHash = createHash('sha256').update(bytes).digest('hex');
if (readFileSync(join(directory, 'plan.json.sha256'), 'utf8').trim() !== scopeHash
  || plan.version !== 'course-natural-plan-v2' || plan.kind !== 'live-proposal-unapproved'
  || plan.config.runtime.provider !== 'ust' || plan.config.runtime.baseUrl !== 'https://api1.hkgai.net/v1') {
  throw new Error('The live course plan is outside the school endpoint scope or has changed.');
}
writeFileSync(join(directory, 'authorization.json'), JSON.stringify({
  version: 'course-natural-authorization-v2', decision: 'approve', scopeHash,
  logicalCalls: plan.budget.logicalCalls, httpAttempts: plan.budget.httpAttempts,
  wallTimeMs: plan.budget.wallTimeMs, model: plan.config.runtime.model, baseUrl: plan.config.runtime.baseUrl,
  evidence: { kind: 'explicit_user_message', text: reference },
}, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
