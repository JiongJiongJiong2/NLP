import { createHash } from 'node:crypto';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type Static, type TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

type ActorCall = { agentId: string; taskId: string; toolCallId: string };
type WriteTool = 'workspace_write' | 'workspace_replace';
type CheckTool = 'workspace_read' | 'artifact_check' | 'browser_check' | 'verify_calculation' | 'web_fetch';
type WriteCall = ActorCall & { tool: WriteTool; artifact: string };
type WriteReceipt = WriteCall & { sha256: string; sequence: number };
export type ReviewObservation = ActorCall & {
  tool: CheckTool; artifact: string; sha256: string; observed: string; passed?: boolean;
  /** Workspace file digests observed by the tool. A browser check includes every resource actually served. */
  resources?: Record<string, string>;
  /** Stable tool-provided identity of the scenario, assertion sequence, source URL, or arithmetic being repeated. */
  checkKey?: string;
};
type Observation = ReviewObservation & { sequence: number };

type Status = 'open' | 'fixed' | 'failed' | 'verified' | 'stale';
export type FusionReviewFinding = {
  findingId: string; producerId: string; reviewerId: string; artifact: string;
  status: Status; finding: string; originalWrite: WriteReceipt; originalCheck: Observation;
  repair?: { change: string; write: WriteReceipt };
  recheck?: { finding: string; passed: boolean; observation: Observation };
  sequence: number;
};
export type FusionReviewEvent = ActorCall & { kind: 'issue' | 'fixed' | 'recheck'; finding: FusionReviewFinding };

const digest = (bytes: Buffer | string) => createHash('sha256').update(bytes).digest('hex');
const pathKey = (path: string) => path.replaceAll('\\', '/');
const note = Type.String({ minLength: 1, maxLength: 1200, pattern: '\\S' });
const id = Type.String({ minLength: 1, maxLength: 500 });
const evidenceCallId = Type.Optional(id);
const issueArgs = Type.Object({ artifact: id, finding: note, evidenceCallId }, { additionalProperties: false });
const fixedArgs = Type.Object({ findingId: id, change: note }, { additionalProperties: false });
const recheckArgs = Type.Object({ findingId: id, passed: Type.Boolean(), finding: note, evidenceCallId }, { additionalProperties: false });

/** One ledger per root run. Only runtime wrappers can provide writes and direct tool observations. */
export class FusionReviewLedger {
  private sequence = 0;
  private writes = new Map<string, WriteReceipt>();
  private observations: Observation[] = [];
  private findings = new Map<string, FusionReviewFinding>();
  private seen = new Set<string>();

  constructor(private readCurrent: (artifact: string) => Buffer, private emit: (event: FusionReviewEvent) => void) {}

  private currentHash(artifact: string): string | undefined {
    try { return digest(this.readCurrent(artifact)); } catch { return undefined; }
  }
  private matchesVersion(observation: ReviewObservation): boolean {
    const { artifact, resources, sha256 } = observation;
    if (!resources) return observation.tool !== 'browser_check' && this.currentHash(artifact) === sha256;
    return Object.hasOwn(resources, artifact) && resources[artifact] === sha256 &&
      Object.entries(resources).every(([path, hash]) => this.currentHash(path) === hash);
  }
  private callKey(call: ActorCall): string { return JSON.stringify([call.agentId, call.taskId, call.toolCallId]); }

  recordWrite(call: WriteCall, content?: string): boolean {
    const artifact = pathKey(call.artifact);
    const sha256 = this.currentHash(artifact);
    const key = this.callKey(call);
    if (!sha256 || (content !== undefined && digest(content) !== sha256) || this.seen.has(key)) return false;
    this.seen.add(key);
    // An identical rewrite cannot transfer authorship of this version or qualify as a repair.
    if (this.writes.get(artifact)?.sha256 === sha256) return false;
    this.writes.set(artifact, { ...call, artifact, sequence: ++this.sequence, sha256 });
    return true;
  }

  recordObservation(call: ReviewObservation): boolean {
    const artifact = pathKey(call.artifact);
    const key = this.callKey(call);
    const observation = { ...structuredClone(call), artifact, observed: call.observed.slice(0, 2000) };
    if (!observation.observed.trim() || this.seen.has(key) || this.writes.get(artifact)?.sha256 !== call.sha256 ||
        !this.matchesVersion(observation)) return false;
    this.seen.add(key);
    this.observations.push({ ...observation, sequence: ++this.sequence });
    return true;
  }

  private snapshot(finding: FusionReviewFinding): FusionReviewFinding {
    const entry = structuredClone(finding);
    if ((entry.status === 'fixed' || entry.status === 'verified') && entry.repair?.write.sha256 !== this.currentHash(entry.artifact)) {
      entry.status = 'stale';
    }
    if (entry.status === 'verified' && entry.recheck && !this.matchesVersion(entry.recheck.observation)) entry.status = 'stale';
    return entry;
  }
  list(): FusionReviewFinding[] { return Array.from(this.findings.values(), finding => this.snapshot(finding)); }
  openFindings(): FusionReviewFinding[] { return this.list().filter(finding => finding.status !== 'verified'); }

  toolsFor(agentId: string, taskId: string, guardWork: () => void): AgentTool[] {
    const actor = { agentId, taskId };
    const tool = <P extends TSchema>(name: string, description: string, parameters: P,
      action: (args: Static<P>, call: ActorCall) => FusionReviewFinding): AgentTool => ({
      name, label: name, description, parameters,
      execute: async (toolCallId, args, signal) => {
        guardWork();
        signal?.throwIfAborted();
        if (!Value.Check(parameters, args)) throw new Error('Invalid review arguments');
        const call = { ...actor, toolCallId };
        if (this.seen.has(this.callKey(call))) throw new Error('Review call ID already recorded');
        const finding = action(args, call);
        return { content: [{ type: 'text', text: JSON.stringify(finding) }], details: finding };
      },
    });
    const get = (findingId: string) => {
      const found = this.findings.get(findingId);
      if (!found) throw new Error('Unknown review finding');
      return this.snapshot(found);
    };
    const evidence = (artifact: string, callId?: string, after = 0, original?: Observation) => {
      const result = this.observations.slice().reverse().find(item => item.agentId === agentId && item.taskId === taskId &&
        item.artifact === artifact && item.sequence > after && (!callId || item.toolCallId === callId) &&
        (!original || (item.tool === original.tool && item.checkKey === original.checkKey)) && this.matchesVersion(item));
      if (!result) throw new Error('Perform a fresh check on this artifact version in this task using the required tool');
      return result;
    };
    const commit = (kind: FusionReviewEvent['kind'], call: ActorCall, next: FusionReviewFinding) => {
      const finding = { ...next, sequence: this.sequence + 1 };
      this.emit({ kind, ...call, finding: structuredClone(finding) });
      this.seen.add(this.callKey(call));
      this.sequence = finding.sequence;
      this.findings.set(finding.findingId, finding);
      return structuredClone(finding);
    };
    return [
      tool('review_issue', 'Report a concrete defect found by checking a different worker’s artifact. Give the relative path and actual finding. Optionally select the check by its tool call ID; the default is your latest observation for this artifact.', issueArgs, (args, call) => {
        const artifact = pathKey(args.artifact);
        const write = this.writes.get(artifact);
        if (!write || write.sha256 !== this.currentHash(artifact)) throw new Error('Artifact version has no recorded author write');
        if (write.agentId === agentId) throw new Error('An independent reviewer is required');
        const check = evidence(artifact, args.evidenceCallId, write.sequence);
        return commit('issue', call, { findingId: `review-${this.findings.size + 1}`, artifact, producerId: write.agentId,
          reviewerId: agentId, status: 'open', finding: args.finding, originalWrite: write, originalCheck: check, sequence: 0 });
      }),
      tool('review_fixed', 'After writing the fix yourself, bind the changed artifact to the finding ID and describe the change. The original reviewer must recheck the result.', fixedArgs, (args, call) => {
        const found = get(args.findingId);
        if (found.producerId !== agentId) throw new Error('Only the original author can report a fix');
        if (found.status !== 'open' && found.status !== 'failed' && found.status !== 'stale') throw new Error('Finding is not awaiting a repair');
        const write = this.writes.get(found.artifact);
        if (!write || write.agentId !== agentId || write.sequence <= found.sequence || write.sha256 !== this.currentHash(found.artifact) ||
            write.sha256 === found.originalWrite.sha256 || write.sha256 === found.repair?.write.sha256) {
          throw new Error('An actual changed version written by the original author after the finding is required');
        }
        return commit('fixed', call, { ...found, status: 'fixed', repair: { change: args.change, write }, recheck: undefined });
      }),
      tool('review_recheck', 'Repeat the original check on the repaired file yourself, then report your observed result as passed or failed. Include the finding ID and actual result. The latest matching check is selected unless you give its tool call ID.', recheckArgs, (args, call) => {
        const found = get(args.findingId);
        if (found.reviewerId !== agentId) throw new Error('Only the original reviewer can recheck this finding');
        if (found.status !== 'fixed') throw new Error('A current author-reported repair is required before rechecking');
        const check = evidence(found.artifact, args.evidenceCallId, found.sequence, found.originalCheck);
        if (args.passed && (check.passed === false || (['browser_check', 'artifact_check'].includes(check.tool) && check.passed !== true))) {
          throw new Error('Tool evidence does not support a passing recheck');
        }
        return commit('recheck', call, { ...found, status: args.passed ? 'verified' : 'failed',
          recheck: { finding: args.finding, passed: args.passed, observation: check } });
      }),
    ];
  }
}
