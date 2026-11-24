import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { artifactPath } from '../raft-workspace/artifacts.js';
import type { EmitEvent, TaskResult } from '../../../core/contracts.js';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export interface WorkCheckpoint {
  rootTaskId: string; taskId: string; agentId: string; updatedAt: string;
  status: 'working' | 'success' | 'failed' | 'skipped';
  completion?: 'partial';
  failureCauses?: TaskResult['failureCauses'];
  summary: string; nextAction: string; error?: string;
  artifacts: { path: string; bytes: number; sha256: string }[];
}

/** Progress evidence, not an evaluator and never a replacement for a runtime result. */
export class CheckpointStore {
  private records: WorkCheckpoint[];
  constructor(private readonly path: string, private readonly workspaceRoot: string, private readonly emit: EmitEvent, private readonly clean: <T>(value: T) => T = value => value) {
    assertArtifactPathNoLinks(path);
    const state = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) as { version: number; records: WorkCheckpoint[] } : { version: 1, records: [] };
    if (state.version !== 1 || !Array.isArray(state.records)) throw new Error('Unsupported progress file');
    this.records = state.records;
  }
  private entry(rootTaskId: string, taskId: string, agentId: string): WorkCheckpoint {
    assertArtifactPathNoLinks(this.path);
    let record = this.records.find(record => record.taskId === taskId);
    if (record && (record.rootTaskId !== rootTaskId || record.agentId !== agentId)) throw new Error('Checkpoint owner mismatch');
    if (!record) {
      record = { rootTaskId, taskId, agentId, updatedAt: new Date().toISOString(), status: 'working', summary: '', nextAction: '', artifacts: [] };
      this.records.push(record);
    }
    return record;
  }
  private save(record: WorkCheckpoint) {
    assertArtifactPathNoLinks(this.path);
    record.updatedAt = new Date().toISOString();
    this.records = this.clean(this.records.slice(-200));
    mkdirSync(dirname(this.path), { recursive: true });
    assertArtifactPathNoLinks(this.path);
    const temporary = `${this.path}.${randomUUID()}.tmp`;
    writeFileSync(temporary, JSON.stringify({ version: 1, records: this.records }, null, 2), { mode: 0o600, flag: 'wx' });
    renameSync(temporary, this.path);
    this.emit('member.soleil.progress.saved', this.clean({ ...record }), { taskId: record.taskId, agentId: record.agentId });
  }
  artifact(rootTaskId: string, taskId: string, agentId: string, path: string) {
    const bytes = readFileSync(artifactPath(this.workspaceRoot, path));
    const record = this.entry(rootTaskId, taskId, agentId);
    record.artifacts = [...record.artifacts.filter(file => file.path !== path), { path, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') }].slice(-200);
    if (!record.summary) record.summary = 'Saved work is available; execution has not yet finished.';
    this.save(record);
  }
  note(rootTaskId: string, taskId: string, agentId: string, summary: string, nextAction: string) {
    if (!summary.trim() || summary.length > 800 || nextAction.length > 800) throw new Error('Checkpoint summary/nextAction must be concise (at most 800 characters)');
    const record = this.entry(rootTaskId, taskId, agentId);
    record.summary = summary; record.nextAction = nextAction; this.save(record);
    return this.read(rootTaskId).find(record => record.taskId === taskId)!;
  }
  finish(rootTaskId: string, result: TaskResult) {
    const record = this.entry(rootTaskId, result.taskId, result.agentId);
    record.status = result.status; record.error = result.error;
    record.completion = result.completion; record.failureCauses = result.failureCauses;
    if (result.status === 'success' && result.completion !== 'partial') record.nextAction = '';
    else if (!record.nextAction) record.nextAction = 'Inspect the saved artifacts and original requirements; continue only the remaining work.';
    if (!record.summary) record.summary = result.answer.slice(0, 800) || result.error || result.status;
    this.save(record);
  }
  read(rootTaskId?: string) {
    return this.clean(this.records.filter(record => !rootTaskId || record.rootTaskId === rootTaskId).slice(-40).map(record => ({
      ...structuredClone(record), artifacts: record.artifacts.map(file => {
        try {
          const bytes = readFileSync(artifactPath(this.workspaceRoot, file.path));
          return { ...file, unchanged: createHash('sha256').update(bytes).digest('hex') === file.sha256 };
        } catch { return { ...file, unchanged: false }; }
      }),
    })));
  }
}
