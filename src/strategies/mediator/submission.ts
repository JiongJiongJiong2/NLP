import type { ArtifactWorkspace } from '../../scenarios/workspace.js';
import { committeeHeader, isCommitteeRecord } from './strategy.js';

export { contradictsCommitteeOutcome as conflictsWithOutcome, isCommitteeRecord } from './strategy.js';

export function findSubmittedRecord(workspace: ArtifactWorkspace, changed: string[], reply: string, outcome: string) {
  const cited = new Set([...reply.matchAll(/`([^`\r\n]+)`/g)].map(match => match[1]!));
  const records = changed.filter(path => cited.has(path)).map(path => ({path, text:workspace.read(path)}))
    .filter(file => /^Protocol outcome:/i.test(committeeHeader(file.text.trimStart().split(/\r?\n/, 1)[0]!)));
  if (records.length !== 1) return undefined;
  const record = records[0]!;
  if (!isCommitteeRecord(record.text, outcome)) throw new Error('The submitted committee record contradicts the recorded vote: ' + record.path);
  return record;
}
