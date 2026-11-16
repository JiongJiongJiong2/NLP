import type { ArtifactFile } from '../../../scenarios/workspace.js';
import type { VerificationResult } from '../v21/contracts.js';

interface HandoffOrder { id: string; owner: string; reviewer: string }
interface AcceptedOrder { order: HandoffOrder; evidence: readonly ArtifactFile[] }
export interface HandoffInput {
  stageId: string;
  state: 'validated' | 'failed';
  accepted: readonly AcceptedOrder[];
  pending: readonly HandoffOrder[];
  artifacts: readonly ArtifactFile[];
  verification?: { scope: 'code' | 'stage'; result: VerificationResult };
  stageOneArtifacts?: readonly ArtifactFile[];
  /** A checkpoint replay verifies a suffix, without completing a fresh workflow. */
  replay?: boolean;
}

const owners = ['lead', 'dev', 'qa', 'release'];

function sameFile(a: ArtifactFile, b: ArtifactFile | undefined): boolean {
  return Boolean(b && a.path === b.path && a.bytes === b.bytes && a.sha256 === b.sha256);
}

/** Render controller facts only. Agent summaries and peer prose stay in audit records. */
export function renderHandoff(input: HandoffInput): string {
  const artifacts = new Map(input.artifacts.map(file => [file.path, file]));
  const current = (files: readonly ArtifactFile[]) => files.length > 0 && files.every(file => sameFile(file, artifacts.get(file.path)));
  const result = input.verification?.result;
  const checkedSnapshotCurrent = Boolean(result && result.artifacts.length === input.artifacts.length
    && new Set(result.artifacts.map(file => file.path)).size === result.artifacts.length && current(result.artifacts));
  const checksComplete = Boolean(result && result.checks.length > 0
    && new Set(result.checks.map(check => check.id)).size === result.checks.length
    && result.passed && result.checks.every(check => check.passed));
  const stageGatePassed = input.verification?.scope === 'stage' && checkedSnapshotCurrent && checksComplete;
  const preservationChecks = result?.checks.filter(check => check.id === 'stage.booking-preserved'
    || check.id.startsWith('stage.preserved.')) ?? [];
  const baseline = input.stageOneArtifacts ?? [];
  const preservationPassed = input.stageId === 'task-2' && baseline.some(file => file.path === 'booking-v1.mjs')
    && baseline.some(file => file.path === 'booking-usage.md') && current(baseline) && checkedSnapshotCurrent
    && preservationChecks.some(check => check.id === 'stage.booking-preserved' && check.passed)
    && baseline.filter(file => file.path !== 'booking-v1.mjs').every(file =>
      preservationChecks.some(check => check.id === `stage.preserved.${file.path}` && check.passed));
  const acceptedCurrent = input.accepted.every(record => current(record.evidence));
  const rolesComplete = owners.every(owner => input.accepted.some(record => record.order.owner === owner));
  const stageComplete = input.state === 'validated' && !input.pending.length && rolesComplete && acceptedCurrent
    && stageGatePassed && (input.stageId !== 'task-2' || preservationPassed);
  const status = input.replay
    ? (stageComplete ? 'Checkpoint repair verified.' : 'Checkpoint repair remains unverified.')
    : (stageComplete ? 'Stage delivery verified against the recorded independent checks.' : 'Stage delivery remains unverified.');
  const lines = [
    'JiongleHe v2.2 handoff',
    `Stage ${input.stageId}. ${status}`,
    input.replay ? 'This record covers the checkpoint suffix only.' : 'This record covers this stage only.',
    'Public quality remains pending independent review. Natural-language notes require their own content audit.',
    `Accepted role work ${input.accepted.length}; pending orders ${input.pending.length}.`,
  ];
  for (const record of input.accepted) {
    const filesCurrent = current(record.evidence);
    lines.push(`Order ${record.order.id}; owner ${record.order.owner}; peer reviewer ${record.order.reviewer}; ${filesCurrent ? 'peer-accepted evidence present and unchanged' : 'evidence missing or changed; acceptance requires rechecking'}.`);
    for (const file of record.evidence) lines.push(`File ${JSON.stringify(file.path)}; SHA-256 ${file.sha256}; bytes ${file.bytes}.`);
  }
  for (const order of input.pending) lines.push(`Pending order ${order.id}; owner ${order.owner}; peer reviewer ${order.reviewer}.`);
  if (result) {
    lines.push(`Independent verifier ${result.verifierId}; scope ${input.verification!.scope}; checked snapshot ${checkedSnapshotCurrent ? 'matches current files' : 'missing or stale; current files unverified'}.`);
    lines.push(`Recorded checks ${result.checks.filter(check => check.passed).length}/${result.checks.length} passed. Aggregate result ${result.passed ? 'passed' : 'failed'}.`);
    for (const check of result.checks) lines.push(`${check.passed ? 'PASS' : 'FAIL'} ${check.id}.`);
    if (!stageGatePassed) lines.push('Required stage verification is incomplete, failed or stale.');
  } else {
    lines.push('Independent verification evidence is missing. Current delivery is unverified.');
  }
  if (input.stageId === 'task-2') lines.push(preservationPassed
    ? 'Recorded stage-one files are present with unchanged bytes and passing preservation checks.'
    : 'Stage-one preservation is unverified; required baseline files or current passing checks are missing.');
  lines.push('Current snapshot files');
  for (const file of input.artifacts) lines.push(`${JSON.stringify(file.path)}; SHA-256 ${file.sha256}; bytes ${file.bytes}.`);
  return lines.join('\n\n');
}
