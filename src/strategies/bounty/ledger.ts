// Typed migration of the handoff reference/ledger.mjs; server-only settlement.
/**
 * Offline protocol reference, not an LLM system or sandbox.
 * Agent identity must be bound by the tool factory; settle is server-only.
 * Pure ESM keeps this executable without changing the target repository's lockfile.
 */
import { randomUUID } from 'node:crypto';
import type { TargetRef, BountySpec, BountyRow, Submission, Receipt } from './contracts.js';

const terminal = new Set(['accepted', 'rejected', 'inconclusive', 'cancelled', 'delivered']);
const hashPattern = /^[a-f0-9]{64}$/;

function requireValue(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}
function validateTarget(target: TargetRef) {
  requireValue(target && typeof target.id === 'string' && target.id.length > 0, 'target id required');
  requireValue(Number.isSafeInteger(target.revision) && target.revision >= 1, 'invalid target revision');
  requireValue(hashPattern.test(target.artifactHash), 'target must bind a SHA-256 artifact hash');
}
function sameTarget(a: TargetRef, b: TargetRef) {
  return a.id === b.id && a.revision === b.revision && a.artifactHash === b.artifactHash;
}
function targetKey(target: TargetRef) {
  return JSON.stringify([target.id, target.revision, target.artifactHash]);
}

export class BountyLedger {
  #agents: Set<string>;
  #rows = new Map<string, BountyRow>();
  #credits = new Map<string, number>();
  #receipts = new Map<string, { signature: string; result: BountyRow }>();
  #paidEvidence = new Set<string>();
  #paidChallenges = new Set<string>();
  #clock: () => number;

  constructor(agentIds: readonly string[], { clock = () => Date.now() }: { clock?: () => number } = {}) {
    requireValue(Array.isArray(agentIds) && agentIds.length === 3, 'exactly three agents required');
    requireValue(agentIds.every(x => typeof x === 'string' && x.length > 0), 'invalid agent id');
    this.#agents = new Set(agentIds);
    requireValue(this.#agents.size === 3, 'duplicate agent id');
    this.#clock = clock;
  }

  #agent(actor: string) {
    requireValue(this.#agents.has(actor), 'unknown agent');
  }
  #row(id: string) {
    const row = this.#rows.get(id);
    requireValue(row, 'unknown bounty');
    return row;
  }
  #version(row: BountyRow, expectedVersion: number) {
    requireValue(row.version === expectedVersion, 'stale version');
  }
  #copy<T>(row: T): T {
    return structuredClone(row);
  }

  /** Call only from the authenticated publisher's tool closure. */
  post(actor: string, spec: BountySpec) {
    this.#agent(actor);
    requireValue(spec && typeof spec.id === 'string' && spec.id.length > 0, 'bounty id required');
    requireValue(!this.#rows.has(spec.id), 'duplicate bounty id');
    requireValue(['SOLVE', 'CHALLENGE','VERIFY'].includes(spec.kind), 'invalid bounty kind');
    requireValue(typeof spec.description === 'string' && spec.description.trim(), 'description required');
    requireValue(typeof spec.acceptanceSpec === 'string' && spec.acceptanceSpec.trim(), 'acceptance required');
    validateTarget(spec.target);
    requireValue(spec.kind !== 'CHALLENGE' || !this.#paidChallenges.has(targetKey(spec.target)), 'challenge target already rewarded');
    const reward = spec.reward ?? 1;
    requireValue(Number.isSafeInteger(reward) && reward >= 1 && reward <= 3, 'reward must be 1..3');
    this.expireLeases();
    const active = [...this.#rows.values()].filter(row => !terminal.has(row.status));
    requireValue(active.length < 2, 'at most two active bounties');
    requireValue(!active.some(row => row.kind === spec.kind && sameTarget(row.target, spec.target)), 'duplicate active target');
    const row: BountyRow = {
      id: spec.id, issuer: actor, kind: spec.kind,
      description: spec.description, acceptanceSpec: spec.acceptanceSpec,
      target: this.#copy(spec.target), reward, status: 'open', version: 1,
      createdAt: this.#clock(), claimant: null, lease: null, submission: null,
    };
    this.#rows.set(row.id, row);
    return this.#copy(row);
  }

  /** Deterministic arbiter calls claim after choosing among willing bidders. */
  claim(actor: string, id: string, expectedVersion: number, leaseMs = 30_000) {
    this.#agent(actor);
    requireValue(Number.isSafeInteger(leaseMs) && leaseMs > 0, 'positive lease required');
    this.expireLeases();
    const row = this.#row(id);
    this.#version(row, expectedVersion);
    requireValue(row.status === 'open', 'bounty is not open');
    requireValue(row.issuer !== actor, 'self-claim is not a collaborative contribution');
    requireValue(![...this.#rows.values()].some(x =>
      x.claimant === actor && ['claimed', 'submitted'].includes(x.status)), 'agent already has active work');
    row.claimant = actor;
    row.lease = { token: randomUUID(), expiresAt: this.#clock() + leaseMs };
    row.status = 'claimed';
    row.version += 1;
    return this.#copy(row);
  }

  submit(actor: string, id: string, expectedVersion: number, leaseToken: string, submission: Submission) {
    this.#agent(actor);
    this.expireLeases();
    const row = this.#row(id);
    this.#version(row, expectedVersion);
    requireValue(row.status === 'claimed' && row.claimant === actor, 'not the active claimant');
    requireValue(row.lease && row.lease.token === leaseToken, 'stale lease');
    requireValue(submission && typeof submission.evidenceRef === 'string' && submission.evidenceRef.length > 0, 'evidence reference required');
    requireValue(hashPattern.test(submission.evidenceHash), 'evidence SHA-256 required');
    requireValue(typeof submission.reproduction === 'string' && submission.reproduction.trim(), 'reproduction required');
    validateTarget(submission.target);
    requireValue(sameTarget(row.target, submission.target), 'submission target mismatch');
    row.submission = this.#copy(submission);
    row.status = 'submitted';
    row.version += 1;
    return this.#copy(row);
  }

  /**
   * Trusted verifier boundary. Never expose this method as an Agent tool.
   * The ledger checks receipt bindings; an external verifier must actually run
   * reproduction, validate scope and determine the current target revision.
   */
  settle(id: string, expectedVersion: number, receipt: Receipt) {
    requireValue(receipt && typeof receipt.id === 'string' && receipt.id.length > 0, 'receipt id required');
    const signature = JSON.stringify({ id, receipt });
    const previous = this.#receipts.get(receipt.id);
    if (previous) {
      requireValue(previous.signature === signature, 'receipt id reused with different content');
      return this.#copy(previous.result);
    }
    const row = this.#row(id);
    requireValue(row.kind!=='VERIFY','Verification observations have no automatic correctness verdict or reward');
    this.#version(row, expectedVersion);
    requireValue(row.status === 'submitted' && row.submission, 'nothing submitted');
    requireValue(['valid', 'invalid', 'indeterminate'].includes(receipt.verdict), 'invalid verdict');
    requireValue(typeof receipt.verifierVersion === 'string' && receipt.verifierVersion.length > 0, 'verifier version required');
    validateTarget(receipt.currentTarget);
    requireValue(sameTarget(receipt.currentTarget, row.target), 'target changed; reissue bounty');
    requireValue(receipt.evidenceHash === row.submission.evidenceHash, 'receipt evidence mismatch');
    if (receipt.verdict === 'valid') {
      requireValue(receipt.reproduced === true && receipt.withinOriginalSpec === true, 'valid evidence must reproduce within original specification');
      // Same evidence can earn only one reward within this root-task ledger.
      requireValue(!this.#paidEvidence.has(receipt.evidenceHash), 'evidence already rewarded');
      row.status = 'accepted';
      this.#paidEvidence.add(receipt.evidenceHash);
      if (row.kind === 'CHALLENGE') this.#paidChallenges.add(targetKey(row.target));
      this.#credits.set(row.claimant!, (this.#credits.get(row.claimant!) ?? 0) + row.reward);
    } else {
      row.status = receipt.verdict === 'invalid' ? 'rejected' : 'inconclusive';
    }
    row.verification = this.#copy(receipt);
    row.version += 1;
    const result = this.#copy(row);
    this.#receipts.set(receipt.id, { signature, result });
    return this.#copy(result);
  }
  /** Controller has checked delivery provenance, not semantic correctness. Never rewards a claim. */
  completeVerification(id:string,expectedVersion:number,evidenceHash:string){
    const row=this.#row(id);
    if(row.kind==='VERIFY'&&row.status==='delivered'&&row.submission?.evidenceHash===evidenceHash)return this.#copy(row);
    this.#version(row,expectedVersion);
    requireValue(row.kind==='VERIFY'&&row.status==='submitted'&&row.submission?.evidenceHash===evidenceHash,'Invalid verification delivery');
    row.status='delivered';row.version++;return this.#copy(row);
  }

  /** Trusted controller cancels a stale target, verifier timeout or root abort. */
  cancel(id: string, expectedVersion: number, reason: string) {
    requireValue(typeof reason === 'string' && reason.trim(), 'cancel reason required');
    const row = this.#row(id);
    this.#version(row, expectedVersion);
    requireValue(!terminal.has(row.status), 'bounty already terminal');
    row.status = 'cancelled';
    row.cancelReason = reason;
    row.version += 1;
    return this.#copy(row);
  }

  expireLeases() {
    const expired = [];
    for (const row of this.#rows.values()) {
      if (row.status === 'claimed' && row.lease && row.lease.expiresAt <= this.#clock()) {
        row.status = 'open';
        row.claimant = null;
        row.lease = null;
        row.version += 1;
        expired.push(row.id);
      }
    }
    return expired;
  }

  get(id: string) { return this.#copy(this.#row(id)); }
  credits() { return Object.fromEntries(this.#credits); }

  /** Public board view excludes lease tokens and unreleased submissions. */
  board() {
    return [...this.#rows.values()].map(row => ({
      id: row.id, issuer: row.issuer, kind: row.kind, description: row.description,
      acceptanceSpec: row.acceptanceSpec, target: this.#copy(row.target),
      status: row.status, version: row.version, claimant: row.claimant, reward: row.reward,
    }));
  }
}
