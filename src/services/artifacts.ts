import { generateKeyPairSync, randomUUID, sign, verify, createPublicKey } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import type { ArtifactAuthority, ArtifactReceipt, EmitEvent, ResourceAccount } from '../core/contracts.js';
import { checkSyntax, executeCode, type SyntaxDiagnostic } from './code-executor.js';
import { WorkspaceStore, contentHash } from './workspaces.js';
import type { ToolDiagnostic } from '../runtime/tool-diagnostics.js';

type Grant = { actor: string; workUnitId: string; scope: 'root' | 'work'; goalId: string; baseHash: string;
  authorize?: () => void; onCommit?: (ref: string, hash: string) => void };
type Version = { code: string; syntax: SyntaxDiagnostic };
export const artifactCheckDefaults = { version:'artifact-checks-v1', maxCasesPerCall:8, maxCustomCases:64, maxInputBytes:1048576, executionMs:2000 };
export type CheckPolicy = typeof artifactCheckDefaults;
export type CustomCaseUsage = {requested:number;reserved:number;completed:number;rejectedCalls:number;rejectedCases:number;unknownExecutionBatches:number;elapsedMs:number};
type Json = null | boolean | number | string | Json[] | { [key:string]:Json };
export type RunChecksArgs = { expectedHash:string; mode:'public'; shareEvidence?:boolean } | { expectedHash:string;mode:'custom';cases:{input:Json;expected?:Json}[];shareEvidence?:boolean };
const checkHash=Type.String({pattern:'^[a-f0-9]{64}$'});
const json=()=>Type.Recursive(Self=>Type.Union([Type.Null(),Type.Boolean(),Type.Number(),Type.String(),Type.Array(Self),Type.Record(Type.String(),Self)]));
const runChecksSchema=Type.Union([
        Type.Object({expectedHash:checkHash,mode:Type.Literal('public'),shareEvidence:Type.Optional(Type.Boolean())},{additionalProperties:false}),
        Type.Object({expectedHash:checkHash,mode:Type.Literal('custom'),cases:Type.Array(Type.Object({input:json(),expected:Type.Optional(json())},{additionalProperties:false})),shareEvidence:Type.Optional(Type.Boolean())},{additionalProperties:false})]);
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
  private readonly diagnostics = new Map<string, ToolDiagnostic[]>();
  private readonly checkHistory = new Map<string, any[]>();
  private readonly sharedChecks = new Map<string, any[]>();
  private readonly checkRecords = new Map<string,{actor:string;workUnitId:string;result:any}>();
  private readonly caseUsage:CustomCaseUsage = {requested:0,reserved:0,completed:0,rejectedCalls:0,rejectedCases:0,unknownExecutionBatches:0,elapsedMs:0};
  recordToolDiagnostic(actor: string, diagnostic: ToolDiagnostic) {
    const recent = this.diagnostics.get(actor) ?? []; recent.push(structuredClone(diagnostic));
    this.diagnostics.set(actor,recent.slice(-8));
  }
  constructor(readonly rootTaskId: string, readonly files: WorkspaceStore, readonly actors: readonly string[], readonly emit: EmitEvent, readonly checkPolicy:CheckPolicy=artifactCheckDefaults, initialCases?:CustomCaseUsage) {
    if(![checkPolicy.maxCasesPerCall,checkPolicy.maxCustomCases,checkPolicy.maxInputBytes,checkPolicy.executionMs].every(n=>Number.isSafeInteger(n)&&n>0) || checkPolicy.maxCasesPerCall>64)throw new Error('Invalid check limits');
    if(initialCases) for(const key of Object.keys(this.caseUsage) as (keyof CustomCaseUsage)[]) {
      if(!Object.hasOwn(initialCases,key))throw new Error('Incomplete recovered custom case consumption');
      this.caseUsage[key]=initialCases[key];
    }
    if(Object.entries(this.caseUsage).some(([k,v])=>!Number.isFinite(v)||v<0||k!=='elapsedMs'&&!Number.isSafeInteger(v))||this.caseUsage.reserved>checkPolicy.maxCustomCases||this.caseUsage.completed>this.caseUsage.reserved||this.caseUsage.reserved>this.caseUsage.requested)throw new Error('Invalid recovered custom case consumption');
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
      recentToolDiagnostics: this.diagnostics.get(actor) ?? [],
      recentChecks:(this.checkHistory.get(actor)??[]).map(c=>({id:c.id,artifactHash:c.artifactHash,mode:c.mode,status:c.status,passed:c.passed,
        expectationSource:c.expectationSource,caseMatches:c.cases.map((r:any)=>r.matched),elapsedMs:c.elapsedMs,shared:c.shared,current:c.artifactHash===hash})),
      customCases:{...this.caseUsage,remaining:Math.max(0,this.checkPolicy.maxCustomCases-this.caseUsage.reserved),limits:this.checkPolicy},
      allowedActions: ['edit_file', 'restore_version', 'run_checks', 'check_submit', 'get_state'], resources: budget?.snapshot() ?? null };
  }
  async runChecks(actor:string,workUnitId:string,args:RunChecksArgs,signal?:AbortSignal,budget?:ResourceAccount) {
    this.binding(actor,workUnitId);const started=performance.now();const requested=args.mode==='custom'?args.cases.length:0;
    this.caseUsage.requested+=requested;let reserved=false;let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      if(signal?.aborted)throw new Error('CHECK_CANCELLED');
      const code=this.files.read(actor),hash=contentHash(code);
      if(hash!==args.expectedHash)throw new Error('CHECK_STALE_HASH');
      const timeoutMs=Math.floor(Math.min(this.checkPolicy.executionMs,budget?.snapshot().remainingMs??this.checkPolicy.executionMs));
      if(timeoutMs<=0)throw new Error('CHECK_DEADLINE_EXHAUSTED');
      if(args.mode==='custom' && (requested<1 || requested>this.checkPolicy.maxCasesPerCall || this.caseUsage.reserved+requested>this.checkPolicy.maxCustomCases))throw new Error('CUSTOM_CASE_LIMIT');
      if(Buffer.byteLength(JSON.stringify(args.mode==='custom'?args.cases:this.files.publicCases))>this.checkPolicy.maxInputBytes)throw new Error('CHECK_INPUT_TOO_LARGE');
      if(args.mode==='custom'){this.caseUsage.reserved+=requested;reserved=true;}
      const controller=new AbortController();timer=setTimeout(()=>controller.abort(),timeoutMs);
      const checkSignal=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
      const syntax=await checkSyntax(code,checkSignal);
      const cases=args.mode==='custom'?structuredClone(args.cases):structuredClone(this.files.publicCases);
      const execution=syntax.status==='valid'?await executeCode(code,cases.map(c=>c.input),{signal:checkSignal,timeoutMs:Math.max(1,timeoutMs-(performance.now()-started))}):{status:syntax.status,cases:[],elapsedMs:0};
      if(controller.signal.aborted&&!signal?.aborted)execution.status='timeout';
      if(args.mode==='custom') {this.caseUsage.completed+=execution.cases.length;if(['timeout','cancelled'].includes(execution.status))this.caseUsage.unknownExecutionBatches++;}
      const results=cases.map((c,i)=>{const actual=execution.cases[i],provided=Object.hasOwn(c,'expected');
        return {input:c.input,expectationProvided:provided,...(provided?{expected:c.expected}:{}),actual:actual??null,
          matched:provided?actual?.ok===true&&isDeepStrictEqual(actual.value,c.expected):null};});
      const result={id:randomUUID(),artifactHash:hash,mode:args.mode,expectationSource:args.mode==='public'?'immutable_public_spec_examples':'agent_supplied_expectation',
        syntax,status:execution.status,passed:results.every(r=>r.expectationProvided)?execution.status==='completed'&&results.every(r=>r.matched===true):null,
        cases:results,current:contentHash(this.files.read(actor))===hash,elapsedMs:performance.now()-started,shared:args.shareEvidence===true};
      const history=this.checkHistory.get(actor)??[];history.push(result);this.checkHistory.set(actor,history.slice(-6));
      this.checkRecords.set(result.id,{actor,workUnitId,result:structuredClone(result)});
      if(args.shareEvidence){const shared=this.sharedChecks.get(actor)??[];shared.push(result);this.sharedChecks.set(actor,shared.slice(-6));}
      this.emit('artifact.checks_ran',{actor,workUnitId,...result,customCases:{...this.caseUsage}});return result;
    } catch(error) {
      if(args.mode==='custom'&&!reserved){this.caseUsage.rejectedCalls++;this.caseUsage.rejectedCases+=requested;}
      this.emit('artifact.checks_rejected',{actor,workUnitId,artifactHash:args.expectedHash,mode:args.mode,code:error instanceof Error?error.message:String(error),requested,reserved,customCases:{...this.caseUsage}});throw error;
    } finally {clearTimeout(timer);if(args.mode==='custom')this.caseUsage.elapsedMs+=performance.now()-started;}
  }
  /** Read explicitly shared execution facts by exact actor, unit, version and ID. No model-provided actual values. */
  sharedCheckRecord(id:string,expected:{actor:string;workUnitId:string;artifactHash:string},signal?:AbortSignal){
    if(signal?.aborted)throw new Error('CHECK_EVIDENCE_CANCELLED');
    const record=this.checkRecords.get(id);
    if(!record||!record.result.shared||record.actor!==expected.actor||record.workUnitId!==expected.workUnitId||record.result.artifactHash!==expected.artifactHash)throw new Error('CHECK_EVIDENCE_SCOPE_DENIED');
    this.binding(expected.actor,expected.workUnitId);
    return structuredClone({...record.result,actor:record.actor,workUnitId:record.workUnitId,current:contentHash(this.files.read(expected.actor))===record.result.artifactHash});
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
  verifiedDelivery(receipt: ArtifactReceipt, expected: { actor: string; goalId: string; baseHash: string }, signal?: AbortSignal) {
    if (signal?.aborted) throw new Error('INTEGRATION_CANCELLED');
    if (!this.verify(receipt,{rootTaskId:this.rootTaskId,scope:'work',actor:expected.actor})) throw new Error('DELIVERY_RECEIPT_INVALID');
    if (receipt.goalId!==expected.goalId || receipt.baseHash!==expected.baseHash) throw new Error('DELIVERY_TARGET_MISMATCH');
    const source = this.files.artifact(receipt.ref), checked = this.checks.get(receipt.actor);
    const syntax = this.versions.get(receipt.actor)?.get(receipt.artifactHash)?.syntax;
    if (contentHash(source)!==receipt.artifactHash || syntax?.status!=='valid' || !checked?.passed || checked.hash!==receipt.artifactHash
      || contentHash(JSON.stringify({hash:checked.hash,checks:checked.checks}))!==receipt.publicCheckHash) throw new Error('DELIVERY_CHECK_MISMATCH');
    return { actor:receipt.actor, goalId:receipt.goalId, baseHash:receipt.baseHash,
      ref:receipt.ref, hash:receipt.artifactHash, source, receiptId:receipt.id, syntax,
      publicCheck:{artifactHash:checked.hash,passed:true,expectationSource:'immutable_public_spec_examples' as const},
      sharedChecks:(this.sharedChecks.get(receipt.actor)??[]).filter(c=>c.artifactHash===receipt.artifactHash).map(c=>structuredClone(c)) };
  }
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
      tool('run_checks','Inspect expectedHash WITHOUT publishing, submitting or ending this work unit. public uses immutable examples; custom accepts 1-8 inputs, max64 cases across the root. Optional expected is your own assumption, not a correctness oracle; absent expected is observation only. shareEvidence explicitly exposes only this hash-bound check to the owner.',runChecksSchema,(p,s)=>this.runChecks(actor,workUnitId,p,s,budget)),
      tool('get_state', 'Read YOUR current code, public examples, recovery state and true remaining resources. Supplied initial source need not be re-read.', Type.Object({}, { additionalProperties: false }), () => ({ code: this.files.read(actor), publicExamples: this.files.publicCases })),
      tool('edit_file', 'Atomically edit candidate.js against baseHash. replace replaces all; append adds a bounded chunk; replace_exact replaces one unique oldText. Reuse operationId only to retry the identical edit. Invalid syntax is retained as a draft, never a submission.', Type.Object({ baseHash: hash, operationId: Type.String({ minLength: 1, maxLength: 120 }), mode: Type.Union(['replace','append','replace_exact'].map((v) => Type.Literal(v))), text: Type.String({ maxLength: 65536 }), oldText: Type.Optional(Type.String({ maxLength: 65536 })) }, { additionalProperties: false }), (params, signal) => this.edit(actor, params, signal)),
      tool('restore_version', 'Explicitly select a prior syntax-complete version, against current baseHash, with reason. This does not submit or assert correctness.', Type.Object({ hash, baseHash: hash, reason: Type.String({ minLength: 1, maxLength: 500 }) }, { additionalProperties: false }), (p, s) => this.restore(actor, p.hash, p.baseHash, p.reason, s)),
      tool('check_submit', 'Check syntax and immutable public examples for expectedHash; publish and submit only if checks pass. The service signs the receipt. SUCCESS ENDS this work unit immediately: no final prose or extra tool call is required. On failure use diagnostics to edit.', Type.Object({ expectedHash: hash }, { additionalProperties: false }), (p, s) => this.submit(actor, workUnitId, p.expectedHash, s, budget)),
    ];
  }
}
