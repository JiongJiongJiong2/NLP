import type { ArtifactWorkspace } from '../../scenarios/workspace.js';
import { contradictsCommitteeOutcome } from './strategy.js';

export function conflictsWithOutcome(text: string, outcome: string): boolean {
  const first = text.trimStart().split(/\r?\n/, 1)[0]!;
  return (/^Protocol outcome:/i.test(first) && first.trim() !== 'Protocol outcome: ' + outcome)
    || contradictsCommitteeOutcome(text, outcome);
}

export function isCommitteeRecord(text: string, outcome: string): boolean {
  return text.trimStart().split(/\r?\n/, 1)[0]?.trim() === 'Protocol outcome: ' + outcome
    && !conflictsWithOutcome(text, outcome);
}

export function findSubmittedRecord(workspace: ArtifactWorkspace, changed: string[], reply: string, outcome: string) {
  const cited = new Set([...reply.matchAll(/`([^`\r\n]+)`/g)].map(match => match[1]!));
  const records = changed.filter(path => cited.has(path)).map(path => ({path, text:workspace.read(path)}))
    .filter(file => /^Protocol outcome:/i.test(file.text.trimStart()));
  if (records.length !== 1) return undefined;
  const record = records[0]!;
  if (!isCommitteeRecord(record.text, outcome)) throw new Error('The submitted committee record contradicts the recorded vote: ' + record.path);
  return record;
}
