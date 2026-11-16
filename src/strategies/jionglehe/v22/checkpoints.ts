import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { ArtifactWorkspace, type ArtifactFile } from '../../../scenarios/workspace.js';
import type { TraceEvent } from '../../../core/contracts.js';
import type { RecordOfWork, V22Checkpoint } from './adapter.js';
import type { V22CheckpointId } from './budget.js';
import { verifyArtifacts } from '../v21/verification/index.js';

export const CHECKPOINT_SOURCES = Object.freeze({
  'a5-stalled': { runId: 'session-JiongleHe-v21-final-a-5-software-core-v21-c6e7afda-3fdf-4d22-81e5-b1ffa90a328c', taskId: 'task-1-10', stageId: 'task-1', caseId: 'final-a' as const, attemptsUsed: 3, stalled: true },
  'b1-first-rejection': { runId: 'session-JiongleHe-v21-final-b-1-software-core-v21-c2e58e73-e6c0-492b-a37d-90d16a36cf42', taskId: 'task-2-18', stageId: 'task-2', caseId: 'final-b' as const, attemptsUsed: 1, stalled: false },
});
export interface V22CheckpointManifest {
  schemaVersion: 1; id: V22CheckpointId; caseId: 'final-a' | 'final-b'; checkpoint: V22Checkpoint;
  artifacts: ArtifactFile[]; initialFailureIds: string[];
  source: { runId: string; taskId: string; cutoffSequence: number; eventSha256: string; boardSha256: string;
    verifierSha256: string; targetWriteHashes: string[]; prefixSha256: string };
}
const digest = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');
const json = <T>(path: string) => JSON.parse(readFileSync(path, 'utf8')) as T;
function sameFiles(a: readonly ArtifactFile[], b: readonly ArtifactFile[]) {
  return a.length === b.length && a.every(file => b.some(other => other.path === file.path && other.sha256 === file.sha256 && other.bytes === file.bytes));
}

/** Reconstruct recorded successful writes, never a hand-corrected historical snapshot. */
export function reconstructPrefix(events: readonly TraceEvent[], taskId: string, initial: ReadonlyMap<string, string>) {
  const cutoff = events.find(event => event.type === 'task.completed' && event.taskId === taskId)?.sequence;
  if (cutoff === undefined) throw new Error('Recorded checkpoint task did not complete');
  const files = new Map(initial); const ownFiles: Record<string, string[]> = {};
  const starts = new Map<string, TraceEvent>(); const targetWriteHashes: string[] = [];
  const taskFingerprints = new Map<string, string>();
  for (const event of events) {
    if (event.sequence > cutoff) break;
    if (event.type === 'pi.tool_execution_start' && event.data.toolName === 'write_artifact') starts.set(String(event.data.toolCallId), event);
    if (event.type === 'pi.tool_execution_end' && event.data.toolName === 'write_artifact' && event.data.isError === false) {
      const start = starts.get(String(event.data.toolCallId));
      const args = start?.data.args as { path?: unknown; content?: unknown } | undefined;
      if (!start || !start.agentId || typeof args?.path !== 'string' || typeof args.content !== 'string') throw new Error('Successful write has no authentic start/content');
      files.set(args.path, args.content);
      ownFiles[start.agentId] = [...new Set([...(ownFiles[start.agentId] ?? []), args.path])];
      if (start.agentId === 'release' && start.taskId?.startsWith(taskId.slice(0, 6))) targetWriteHashes.push(digest(args.content));
    }
    if (event.type === 'task.completed' && event.agentId === 'release') taskFingerprints.set(event.taskId!, digest(JSON.stringify([...files].sort(([a], [b]) => a.localeCompare(b)))));
  }
  return { files, ownFiles, targetWriteHashes, cutoff, taskFingerprints };
}

/** Offline preparation only. Private originals stay ignored; each arm later copies these exact bytes. */
export async function prepareV22Checkpoints(outputRoot = '.cache/jionglehe-v22/checkpoints', runsRoot = 'runs', verifierSha256: string) {
  const result = [];
  for (const id of ['a5-stalled', 'b1-first-rejection'] as const) {
    const source = CHECKPOINT_SOURCES[id]; const directory = resolve(outputRoot, id);
    if (existsSync(directory)) throw new Error('Checkpoint already exists; never overwrite frozen replay inputs');
    const run = resolve(runsRoot, source.runId);
    const eventBytes = readFileSync(join(run, 'events.jsonl'));
    const events = eventBytes.toString('utf8').trim().split(/\r?\n/).map(line => JSON.parse(line) as TraceEvent);
    const config = json<{ initialArtifacts: ArtifactFile[] }>(join(run, 'session-config.json'));
    const initial = new Map<string, string>();
    for (const artifact of config.initialArtifacts) {
      const content = readFileSync(join(run, 'stages', 'task-1', 'artifacts', artifact.path), 'utf8');
      if (digest(content) !== artifact.sha256) throw new Error('Historical input material hash changed');
      initial.set(artifact.path, content);
    }
    const prefix = reconstructPrefix(events, source.taskId, initial);
    const boardPath = join(run, 'jionglehe-v21', source.stageId, 'board.json');
    const boardBytes = readFileSync(boardPath);
    const board = JSON.parse(boardBytes.toString('utf8')) as { accepted: RecordOfWork[]; pending: RecordOfWork['order'][] };
    const orders = [...board.accepted.map(work => work.order), ...board.pending].filter(order => order.owner === 'release');
    if (orders.length !== 1) throw new Error('Historical release order is ambiguous');
    const order = orders[0]!; const accepted = board.accepted.filter(work => work.order.id !== order.id);
    const ownerRequests = events.filter(event => event.sequence <= prefix.cutoff && event.type === 'task.started' && event.agentId === 'release')
      .flatMap(event => { const match = /JIONGLEHE_V21_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V21_REQUEST/u.exec(String(event.data.prompt)); return match ? [JSON.parse(match[1]!)] : []; })
      .filter(request => request.mode === 'work' && request.stageId === source.stageId && request.order.id === order.id);
    if (Math.max(...ownerRequests.map(request => request.attempt)) !== source.attemptsUsed) throw new Error('Historical owner-turn prefix mismatch');
    if (source.stalled) {
      const workTasks = events.filter(event => event.sequence <= prefix.cutoff && event.type === 'task.started' && event.agentId === 'release'
        && String(event.data.prompt).includes('"mode":"work"') && event.taskId?.startsWith(source.stageId)).map(event => event.taskId!);
      const last = workTasks.slice(-2).map(task => prefix.taskFingerprints.get(task));
      if (last.length !== 2 || !last[0] || last[0] !== last[1]) throw new Error('Stalled checkpoint lacks identical consecutive rejected bytes');
    }
    const workspace = new ArtifactWorkspace(join(directory, 'materials'));
    for (const [path, content] of prefix.files) workspace.write(path, content);
    const artifacts = workspace.list();
    if (accepted.flatMap(work => work.evidence).some(file => !artifacts.some(actual => actual.path === file.path && actual.sha256 === file.sha256))) throw new Error('Historical accepted prefix differs from successful write trace');
    let stageOneEvidence: ArtifactFile[] | undefined;
    if (source.stageId === 'task-2') {
      const report = json<{ stages: { stageId: string; artifacts: ArtifactFile[] }[] }>(join(run, 'session-report.json'));
      stageOneEvidence = report.stages.find(stage => stage.stageId === 'task-1')!.artifacts.filter(file => ['booking-v1.mjs', 'booking-usage.md'].includes(file.path));
      if (!stageOneEvidence.every(file => artifacts.some(actual => actual.path === file.path && actual.sha256 === file.sha256))) throw new Error('Stage one original delivery not retained at checkpoint');
    }
    const validation = await verifyArtifacts({ workspace: workspace.root, stageId: source.stageId, caseId: source.caseId, scope: 'stage',
      outputDirectory: join(directory, 'initial-verification'), ...(stageOneEvidence ? { expectedStageOne: stageOneEvidence } : {}) });
    if (validation.passed) throw new Error('Historical replay must begin from a genuinely rejected candidate');
    const failures = validation.checks.filter(check => !check.passed).map(({ id, message }) => ({ id, message }));
    const manifest: V22CheckpointManifest = { schemaVersion: 1, id, caseId: source.caseId,
      checkpoint: { stageId: source.stageId, order, attemptsUsed: source.attemptsUsed, accepted, ownFiles: prefix.ownFiles,
        ...(stageOneEvidence ? { stageOneEvidence } : {}), initialFailures: failures, stalled: source.stalled }, artifacts,
      initialFailureIds: failures.map(check => check.id).sort(),
      source: { runId: source.runId, taskId: source.taskId, cutoffSequence: prefix.cutoff, eventSha256: digest(eventBytes), boardSha256: digest(boardBytes),
        verifierSha256, targetWriteHashes: prefix.targetWriteHashes, prefixSha256: digest(JSON.stringify(artifacts)) } };
    const text = JSON.stringify(manifest, null, 2) + '\n';
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, 'checkpoint.json'), text, { flag: 'wx' });
    writeFileSync(join(directory, 'checkpoint.sha256'), digest(text) + '\n', { flag: 'wx' });
    result.push({ id, directory, sha256: digest(text), initialFailureIds: manifest.initialFailureIds });
  }
  return result;
}

export async function loadV22Checkpoint(root: string, id: V22CheckpointId, verifierSha256: string) {
  if (!['a5-stalled', 'b1-first-rejection'].includes(id)) throw new Error('Unknown v2.2 checkpoint');
  const directory = resolve(root, id); const text = readFileSync(join(directory, 'checkpoint.json'), 'utf8');
  const expected = readFileSync(join(directory, 'checkpoint.sha256'), 'utf8').trim();
  if (digest(text) !== expected) throw new Error('Frozen checkpoint manifest changed');
  const manifest = JSON.parse(text) as V22CheckpointManifest;
  if (manifest.schemaVersion !== 1 || manifest.id !== id || manifest.source.verifierSha256 !== verifierSha256) throw new Error('Checkpoint verifier/configuration changed; prepare before freezing the candidate');
  const workspace = new ArtifactWorkspace(join(directory, 'materials'));
  if (!sameFiles(workspace.list(), manifest.artifacts)) throw new Error('Frozen checkpoint artifact bytes changed');
  // Never mutate frozen input or its original verification evidence during admission.
  return { manifest, sha256: expected, directory, materials: workspace.root };
}
