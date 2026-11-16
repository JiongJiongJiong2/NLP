/** Freeze role-scoped procedural memory from completed course development runs. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import {
  procedures, validateExperiences, type Experience,
} from '../src/strategies/bounty/performance-pipeline/memory.js';

const [destination, ...development] = process.argv.slice(2);
if (!destination || development.length !== 6) throw new Error('Pass an output folder and six development outputs.');
const actors = ['owner', 'researcher', 'verifier'] as const;
const sources: Record<string, string> = {};
const seen = new Set<string>();
const learned = Object.fromEntries(actors.map(actor => [actor, new Map<string, Experience>()])) as
  Record<typeof actors[number], Map<string, Experience>>;

for (const path of development) {
  const bytes = readFileSync(path);
  const row = JSON.parse(bytes.toString('utf8'));
  const id = row.input?.id;
  if (row.kind !== 'model-execution-unreviewed' || !/^round2-(documents|code|clarification)-0[12]$/.test(id) ||
      seen.has(id) || row.frozenMemorySha256 || !row.memoryFinal) throw new Error('Expected distinct unfrozen development run');
  seen.add(id);
  sources[id] = createHash('sha256').update(bytes).digest('hex');
  for (const actor of actors) {
    for (const item of validateExperiences(row.memoryFinal[actor])) {
      const current = learned[actor].get(item.id);
      if (!current) {
        learned[actor].set(item.id, item);
        continue;
      }
      if (item.sourceRunIds.some(source => current.sourceRunIds.includes(source))) throw new Error('Duplicate unit observation');
      current.sourceRunIds.push(...item.sourceRunIds);
      current.observationCount += item.observationCount;
      current.successCount += item.successCount;
      current.failureCount += item.failureCount;
    }
  }
}
const off = Object.fromEntries(actors.map(actor => [actor, []]));
const staticRules = Object.entries(procedures).map(([id, rule]): Experience => ({
  version: 1, id, procedure: rule.procedure, condition: rule.condition, invalidWhen: rule.invalidWhen,
  observationCount: 0, successCount: 0, failureCount: 0, sourceRunIds: [],
}));
const variants = {
  off,
  static: Object.fromEntries(actors.map(actor => [actor, validateExperiences(staticRules)])),
  learned: Object.fromEntries(actors.map(actor => [actor, validateExperiences([...learned[actor].values()])])),
};
mkdirSync(destination);
const hashes: Record<string, string> = {};
for (const [id, snapshot] of Object.entries(variants)) {
  const bytes = JSON.stringify(snapshot, null, 2) + '\n';
  writeFileSync(join(destination, id + '.json'), bytes, { flag: 'wx' });
  hashes[id] = createHash('sha256').update(bytes).digest('hex');
}
writeFileSync(join(destination, 'manifest.json'), JSON.stringify({
  sources, hashes, learnedDefinition: 'Role-specific procedure selection from observed execution, not semantic labels or generated reflections.',
}, null, 2) + '\n', { flag: 'wx' });
