import { generateKeyPairSync, randomUUID, sign, verify, createPublicKey } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import type { ArtifactAuthority, ArtifactReceipt, EmitEvent, ResourceAccount } from '../core/contracts.js';
import { checkSyntax, type SyntaxDiagnostic } from './code-executor.js';
import { WorkspaceStore, contentHash } from './workspaces.js';

type Grant = { actor: string; workUnitId: string; scope: 'root' | 'work'; goalId: string; baseHash: string;
  authorize?: () => void; onCommit?: (ref: string, hash: string) => void };
type Version = { code: string; syntax: SyntaxDiagnostic };
const unsigned = (receipt: ArtifactReceipt) => { const { signature: _, ...body } = receipt; return JSON.stringify(Object.fromEntries(Object.entries(body).sort(([a],[b]) => a.localeCompare(b)))); };
export function verifyArtifactSignature(receipt: ArtifactReceipt, publicKey: string): boolean {
  try { return receipt.version === 2 && receipt.syntax === 'valid' && receipt.publicPassed === true
    && receipt.ref === `sha256:${receipt.artifactHash}` && verify(null, Buffer.from(unsigned(receipt)), createPublicKey(publicKey), Buffer.from(receipt.signature, 'base64')); } catch { return false; }
}

/** Generic scoped drafts, version checks, public checking and signed submission. No bounty policy. */
export class ArtifactService implements ArtifactAuthority {
  readonly publicKey: string;
  private readonly keys = generateKeyPairSync('ed25519');
  private readonly versions = new Map<string, Map<string, Version>>();
  private readonly lastComplete = new Map<string, string>();
  private readonly operations = new Map<string, { fingerprint: string; result: unknown }>();
  private readonly grants = new Map<string, Grant>();
  private readonly receipts = new Map<string, ArtifactReceipt>();
  private readonly byWork = new Map<string, ArtifactReceipt>();
  private readonly errors = new Map<string, string>();
  private readonly checks = new Map<string, { hash: string; passed: boolean; checks: boolean[] }>();
  private readonly queues = new Map<string, Promise<unknown>>();
  constructor(readonly rootTaskId: string, readonly files: WorkspaceStore, readonly actors: readonly string[], readonly emit: EmitEvent) {
    this.publicKey = this.keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
    mkdirSync(join(files.directory, 'versions'), { mode: 0o700 }); mkdirSync(join(files.directory, 'receipts'), { mode: 0o700 });
    actors.forEach((actor, index) => { this.versions.set(actor, new Map()); mkdirSync(join(files.directory, 'versions', String(index)), { mode: 0o700 }); });
  }
  async initialize(signal?: AbortSignal) { for (const actor of this.actors) await this.capture(actor, signal); }
  private serial<T>(actor: string, action: () => Promise<T>): Promise<T> {
    const next = (this.queues.get(actor) ?? Promise.resolve()).then(action); this.queues.set(actor, next.catch(() => {})); return next;
  }
  private async capture(actor: string, signal?: AbortSignal) {
    const code = this.files.read(actor), hash = contentHash(code); const versions = this.versions.get(actor);
    if (!versions) throw new Error('Unknown workspace actor');
    let version = versions.get(hash);
    if (!version || ['cancelled', 'timeout'].includes(version.syntax.status)) {
      version = { code, syntax: await checkSyntax(code, signal) };
      if (!versions.has(hash)) writeFileSync(join(this.files.directory, 'versions', String(this.actors.indexOf(actor)), `${hash}.js`), code, { flag: 'wx', mode: 0o400 });
      versions.set(hash, version);
    }
    if (version.syntax.status === 'valid') this.lastComplete.set(actor, hash);
    return { hash, ...version };
  }
  grant(grant: Grant) { if (!this.versions.has(grant.actor) || this.grants.has(grant.workUnitId)) throw new Error('Invalid or reused work-unit grant'); this.grants.set(grant.workUnitId, grant); }
  private binding(actor: string, workUnitId: string) {
    const grant = this.grants.get(workUnitId); if (!grant || grant.actor !== actor) throw new Error('Work-unit capability denied'); grant.authorize?.(); return grant;
  }
  state(actor: string, budget?: ResourceAccount) {
    const code = this.files.read(actor), hash = contentHash(code), syntax = this.versions.get(actor)?.get(hash)?.syntax ?? { status: 'invalid', message: 'Version not yet inspected', line: null, column: null };
    return { rootTaskId: this.rootTaskId, draftHash: hash, syntax, lastCompleteHash: this.lastComplete.get(actor) ?? null,
      lastPublicCheck: this.checks.get(actor) ? { ...this.checks.get(actor), current: this.checks.get(actor)!.hash === hash } : null,
      recentVersions: [...(this.versions.get(actor)?.entries() ?? [])].slice(-6).map(([hash, version]) => ({ hash, syntax: version.syntax.status })),
      lastError: this.errors.get(actor) ?? null, completedSteps: [...this.byWork.values()].filter((r) => r.actor === actor).map((r) => ({ workUnitId: r.workUnitId, artifactHash: r.artifactHash })),
      pending: syntax.status === 'valid' ? 'Check and submit current version, or edit against its hash' : 'Repair draft syntax before check/submit',
      allowedActions: ['edit_file', 'restore_version', 'check_submit', 'get_state'], resources: budget?.snapshot() ?? null };
  }
  async edit(actor: string, params: { baseHash: string; operationId: string; mode: 'replace' | 'append' | 'replace_exact'; text: string; oldText?: string }, signal?: AbortSignal) {
    return this.serial(actor, async () => {
      const key = `${actor}:${params.operationId}`, fingerprint = contentHash(JSON.stringify({ baseHash: params.baseHash, operationId: params.operationId,
        mode: params.mode, text: params.text, oldText: params.oldText ?? null }));
      const prior = this.operations.get(key); if (prior) { if (prior.fingerprint !== fingerprint) throw new Error('Operation ID reused with different payload'); return { replayed: true, result: prior.result, currentHash: contentHash(this.files.read(actor)) }; }
      if (signal?.aborted) throw new Error('Edit cancelled before atomic write');
      const before = this.files.read(actor); if (contentHash(before) !== params.baseHash) throw new Error(`Stale base hash; current=${contentHash(before)}`);
      let after = params.text;
      if (params.mode === 'append') after = before + params.text;
      if (params.mode === 'replace_exact') {
        if (!params.oldText || before.indexOf(params.oldText) < 0 || before.indexOf(params.oldText) !== before.lastIndexOf(params.oldText)) throw new Error('Exact replacement needs one unique nonempty oldText');
        after = before.replace(params.oldText, () => params.text);
      }
      this.files.write(actor, 'candidate.js', after);
      const version = await this.capture(actor, signal);
      const result = { hash: version.hash, changed: before !== after, state: version.syntax.status === 'valid' ? 'syntax_complete_candidate' : 'draft',
        syntax: version.syntax, lastCompleteHash: this.lastComplete.get(actor) ?? null };
      if (version.syntax.status !== 'valid') this.errors.set(actor, version.syntax.message ?? version.syntax.status); else this.errors.delete(actor);
      this.operations.set(key, { fingerprint, result }); this.emit('artifact.edited', { actor, operationId: params.operationId, baseHash: params.baseHash, ...result });
      return result;
    });
  }
  async restore(actor: string, hash: string, baseHash: string, reason: string, signal?: AbortSignal) {
    const version = this.versions.get(actor)?.get(hash); if (!reason.trim() || version?.syntax.status !== 'valid') throw new Error('Restore requires a recorded complete version and explicit reason');
    const result = await this.edit(actor, { baseHash, operationId: `restore-${randomUUID()}`, mode: 'replace', text: version.code }, signal);
    this.emit('artifact.restored', { actor, selectedHash: hash, fromHash: baseHash, reason }); return result;
  }
  async import(actor: string, ref: string, reason: string, signal?: AbortSignal) {
    return this.edit(actor, { baseHash: contentHash(this.files.read(actor)), operationId: `import-${randomUUID()}`, mode: 'replace', text: this.files.artifact(ref) }, signal)
      .then((result) => { this.emit('artifact.imported', { actor, ref, reason }); return result; });
  }
  async submit(actor: string, workUnitId: string, expectedHash: string, signal?: AbortSignal, budget?: ResourceAccount): Promise<{ submitted: boolean; receipt?: ArtifactReceipt; diagnostic?: unknown }> {
    return this.serial(actor, async () => {
      const grant = this.binding(actor, workUnitId);
      if (signal?.aborted) throw new Error('Submit cancelled before checking');
      if (contentHash(this.files.read(actor)) !== expectedHash) throw new Error('Submission hash is stale');
      const previous = this.byWork.get(workUnitId); if (previous && this.verify(previous, { rootTaskId: this.rootTaskId })) return { submitted: true, receipt: previous };
      const version = await this.capture(actor, signal);
      if (version.syntax.status !== 'valid') { this.emit('artifact.submission_rejected', { actor, workUnitId, hash: expectedHash, reason: 'syntax', diagnostic: version.syntax }); return { submitted: false, diagnostic: version.syntax }; }
      const checked = await this.files.check(actor, signal);
      this.checks.set(actor, { hash: checked.artifactHash, passed: checked.passed, checks: checked.checks });
      this.emit('artifact.public_checked', { actor, workUnitId, hash: checked.artifactHash, passed: checked.passed, checks: checked.checks });
      if (!checked.passed) { this.errors.set(actor, `Public checks failed: ${JSON.stringify(checked.checks)}`); this.emit('artifact.submission_rejected', { actor, workUnitId, hash: checked.artifactHash, reason: 'public_checks', checks: checked.checks }); return { submitted: false, diagnostic: { syntax: version.syntax, checks: checked.checks, execution: checked.execution } }; }
      if (signal?.aborted || budget && budget.snapshot().remainingMs <= 0 || contentHash(this.files.read(actor)) !== expectedHash) throw new Error('Submission cancelled, deadline exhausted or version changed during check');
      grant.authorize?.(); const artifact = this.files.export(actor); grant.onCommit?.(artifact.ref, artifact.sha256);
      const body = { version: 2 as const, id: randomUUID(), rootTaskId: this.rootTaskId, workUnitId, actor, scope: grant.scope, goalId: grant.goalId,
        baseHash: grant.baseHash, artifactHash: artifact.sha256, ref: artifact.ref, publicCheckHash: contentHash(JSON.stringify({ hash: checked.artifactHash, checks: checked.checks })),
        syntax: 'valid' as const, publicPassed: true as const, issuedAt: new Date().toISOString() };
      const receipt: ArtifactReceipt = { ...body, signature: sign(null, Buffer.from(unsigned({ ...body, signature: '' })), this.keys.privateKey).toString('base64') };
      writeFileSync(join(this.files.directory, 'receipts', `${receipt.id}.json`), JSON.stringify(receipt), { flag: 'wx', mode: 0o400 });
      this.receipts.set(receipt.id, receipt); this.byWork.set(workUnitId, receipt); this.errors.delete(actor);
      this.emit('artifact.submitted', { receipt }); return { submitted: true, receipt };
    });
  }
  verify(receipt: ArtifactReceipt, expected: { rootTaskId: string; scope?: 'root' | 'work'; actor?: string }) {
    const issued = this.receipts.get(receipt.id), grant = this.grants.get(receipt.workUnitId);
    try { grant?.authorize?.(); return !!issued && !!grant && isDeepStrictEqual(issued, receipt)
      && verifyArtifactSignature(receipt, this.publicKey) && receipt.rootTaskId === expected.rootTaskId
      && (!expected.scope || receipt.scope === expected.scope) && (!expected.actor || receipt.actor === expected.actor)
      && contentHash(this.files.read(receipt.actor)) === receipt.artifactHash; } catch { return false; }
  }
  receiptFor(workUnitId: string) { const receipt = this.byWork.get(workUnitId); return receipt && this.verify(receipt, { rootTaskId: this.rootTaskId }) ? receipt : undefined; }
  noteFailure(actor: string, error: string) { this.errors.set(actor, error); this.emit('artifact.recovery_state', { actor, ...this.state(actor) }); }
  tools(actor: string, workUnitId: string, budget?: ResourceAccount): AgentTool[] {
    this.binding(actor, workUnitId);
    const tool = (name: string, description: string, parameters: any, action: (params: any, signal?: AbortSignal) => unknown): AgentTool => ({ name, label: name, description, parameters,
      execute: async (_id, params, signal) => { if (signal?.aborted) throw new Error('Tool cancelled'); return this.files.track(async () => {
        try { const result = await action(params, signal); const grant = this.binding(actor, workUnitId);
          return { content: [{ type: 'text', text: JSON.stringify({ result, state: { ...this.state(actor, budget), currentGoal: { goalId: grant.goalId, baseHash: grant.baseHash, workUnitId, scope: grant.scope } } }) }], details: {} }; }
        catch (error) { const message = error instanceof Error ? error.message : String(error); this.errors.set(actor, message); this.emit('artifact.tool_error', { actor, workUnitId, tool: name, error: message }); throw error; }
      }); } });
    const hash = Type.String({ pattern: '^[a-f0-9]{64}$' });
    return [
      tool('get_state', 'Read YOUR current code, public examples, recovery state and true remaining resources. Supplied initial source need not be re-read.', Type.Object({}, { additionalProperties: false }), () => ({ code: this.files.read(actor), publicExamples: this.files.publicCases })),
      tool('edit_file', 'Atomically edit candidate.js against baseHash. replace replaces all; append adds a bounded chunk; replace_exact replaces one unique oldText. Reuse operationId only to retry the identical edit. Invalid syntax is retained as a draft, never a submission.', Type.Object({ baseHash: hash, operationId: Type.String({ minLength: 1, maxLength: 120 }), mode: Type.Union(['replace','append','replace_exact'].map((v) => Type.Literal(v))), text: Type.String({ maxLength: 65536 }), oldText: Type.Optional(Type.String({ maxLength: 65536 })) }, { additionalProperties: false }), (params, signal) => this.edit(actor, params, signal)),
      tool('restore_version', 'Explicitly select a prior syntax-complete version, against current baseHash, with reason. This does not submit or assert correctness.', Type.Object({ hash, baseHash: hash, reason: Type.String({ minLength: 1, maxLength: 500 }) }, { additionalProperties: false }), (p, s) => this.restore(actor, p.hash, p.baseHash, p.reason, s)),
      tool('check_submit', 'Check syntax and immutable public examples for expectedHash; publish and submit only if checks pass. The service signs the receipt. SUCCESS ENDS this work unit immediately: no final prose or extra tool call is required. On failure use diagnostics to edit.', Type.Object({ expectedHash: hash }, { additionalProperties: false }), (p, s) => this.submit(actor, workUnitId, p.expectedHash, s, budget)),
    ];
  }
}
