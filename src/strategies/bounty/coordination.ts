import { randomUUID } from 'node:crypto';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type TSchema, type Static } from '@sinclair/typebox';
import type { EmitEvent } from '../../core/contracts.js';
import { contentHash, WorkspaceStore } from '../../services/workspaces.js';
import { executorVersion } from '../../services/code-executor.js';
import { BountyLedger } from './ledger.js';
import type { ArtifactService } from '../../services/artifacts.js';

/** Tools enqueue only. claim/verify/settle are private scheduler operations. */
export class BountySession {
  readonly ledger: BountyLedger;
  private readonly bids = new Map<string, Map<string, string>>();
  phase: 'owner' | 'bidding' | 'solving' | 'final' = 'owner';
  private sequence = 0;
  constructor(readonly owner: string, agents: readonly string[], readonly files: WorkspaceStore, readonly emit: EmitEvent,
    private readonly options: { autoIntegrate?: boolean } = {}) {
    this.ledger = new BountyLedger(agents);
  }
  tools(actor: string, taskId: string): AgentTool[] {
    const tool = <S extends TSchema>(name: string, description: string, parameters: S, action: (params: Static<S>) => unknown): AgentTool => ({
      name, label: name, description, parameters,
      execute: async (_id, params, signal) => {
        this.files.consumeTool(signal);
        const result = action(params as Static<S>);
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} };
      },
    });
    return [
      tool('read_board', 'View published SOLVE requests. No lease secrets or private submissions.', Type.Object({}, { additionalProperties: false }), () => this.ledger.board()),
      tool('post_bounty', 'If blocked, request help on this task. Enqueues immediately; end your turn so a helper can be dispatched. Only SOLVE is supported.', Type.Object({ description: Type.String({ minLength: 1, maxLength: 2000 }) }, { additionalProperties: false }), (p) => {
        if (actor !== this.owner || this.phase !== 'owner') throw new Error('Only the owner work phase may post; nested delegation is disabled.');
        const row = this.ledger.post(actor, { id: `solve-${++this.sequence}`, kind: 'SOLVE', description: p.description,
          acceptanceSpec: 'Pass immutable public examples under the original task specification.',
          target: { id: 'candidate', revision: 1, artifactHash: contentHash(this.files.read(actor)) } });
        this.emit('member.bounty.posted', { bounty: this.ledger.board().find((item) => item.id === row.id) }, { agentId: actor, taskId });
        return { id: row.id, queued: true, instruction: 'End this work round; helpers run after you return.' };
      }),
      tool('bid_bounty', 'Volunteer with a concrete plan. The deterministic scheduler assigns the lease after this round.', Type.Object({ bountyId: Type.String(), plan: Type.String({ minLength: 1, maxLength: 2000 }) }, { additionalProperties: false }), (p) => {
        const row = this.ledger.get(p.bountyId);
        if (this.phase !== 'bidding' || row.status !== 'open' || row.issuer === actor) throw new Error('Not eligible to bid.');
        const bids = this.bids.get(row.id) ?? new Map<string, string>();
        bids.set(actor, p.plan); this.bids.set(row.id, bids);
        this.emit('member.bounty.bid', { bountyId: row.id, plan: p.plan }, { agentId: actor, taskId });
        return { recorded: true };
      }),
      tool('submit_bounty', 'Submit your current candidate for independent PUBLIC verification. This does not accept or pay a bounty.', Type.Object({ bountyId: Type.String() }, { additionalProperties: false }), (p) => {
        const row = this.ledger.get(p.bountyId);
        if (this.phase !== 'solving' || row.claimant !== actor || !row.lease) throw new Error('No active assignment.');
        const artifact = this.files.export(actor);
        const submitted = this.ledger.submit(actor, row.id, row.version, row.lease.token, {
          evidenceRef: artifact.ref, evidenceHash: artifact.sha256, reproduction: 'Execute frozen candidate on immutable public examples.', target: row.target,
        });
        this.emit('member.bounty.submitted', { bountyId: row.id, artifact }, { agentId: actor, taskId });
        return { submitted: submitted.id, awaitingVerification: true };
      }),
    ];
  }
  bidders(id: string): string[] { return [...(this.bids.get(id)?.keys() ?? [])]; }
  assign(id: string, actor: string, leaseMs = 180000): void {
    const row = this.ledger.get(id);
    this.ledger.claim(actor, id, row.version, leaseMs);
    this.emit('member.bounty.claimed', { bountyId: id }, { agentId: actor });
  }
  grantArtifactDelivery(service: ArtifactService, id: string, actor: string, workUnitId: string) {
    const target = this.ledger.get(id).target;
    service.grant({ actor, workUnitId, scope: 'work', goalId: id, baseHash: target.artifactHash,
      authorize: () => {
        const row = this.ledger.get(id);
        if (row.claimant !== actor || !['claimed','submitted','accepted'].includes(row.status)
          || row.target.artifactHash !== target.artifactHash || row.status === 'claimed' && (!row.lease || row.lease.expiresAt <= Date.now())) throw new Error('Expired, stale or wrong contract capability');
      },
      onCommit: (ref, hash) => {
        const row = this.ledger.get(id);
        this.ledger.submit(actor, id, row.version, row.lease!.token, { evidenceRef: ref, evidenceHash: hash, reproduction: 'Service syntax and immutable public checks', target });
        this.emit('member.bounty.submitted', { bountyId: id, ref, hash, service: 'artifact-v2' }, { agentId: actor, taskId: workUnitId });
      } });
  }
  async verify(id: string, signal?: AbortSignal): Promise<void> {
    const row = this.ledger.get(id);
    if (row.status !== 'submitted' || !row.submission) return;
    const current = { ...row.target, artifactHash: contentHash(this.files.read(row.issuer)) };
    if (current.artifactHash !== row.target.artifactHash) {
      this.ledger.cancel(id, row.version, 'Owner target changed before verification.');
      this.emit('member.bounty.cancelled', { bountyId: id, reason: 'stale_target' });
      return;
    }
    const checked = await this.files.checkCode(this.files.artifact(row.submission.evidenceRef), signal);
    const result = this.ledger.settle(id, row.version, {
      id: randomUUID(), verdict: checked.passed ? 'valid' : checked.execution.status === 'completed' ? 'invalid' : 'indeterminate',
      verifierVersion: executorVersion, currentTarget: current, evidenceHash: row.submission.evidenceHash,
      reproduced: checked.execution.status === 'completed', withinOriginalSpec: true,
    });
    this.emit('member.bounty.verified', { bountyId: id, status: result.status, artifactRef: row.submission.evidenceRef, checks: checked.checks });
    if (result.status === 'accepted' && this.options.autoIntegrate !== false) this.files.import(this.owner, row.submission.evidenceRef);
  }
  async close(): Promise<void> {
    for (const row of this.ledger.board()) {
      if (['open', 'claimed', 'submitted'].includes(row.status)) this.ledger.cancel(row.id, row.version, 'Root task ended.');
    }
    this.emit('member.bounty.closed', { board: this.ledger.board(), credits: this.ledger.credits() });
  }
}
