import { MemoInputSchema, MemoFinalSchema, prepareMemo, validateMemo } from './memo.js';
import { generateKeyPairSync, sign, verify, randomUUID } from 'node:crypto';
import type { WorkUnitReceipt } from '../../../core/contracts.js';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { CorpusStore } from '../text-evidence/corpus.js';
import { canonical, digest, parse, ReferenceSchema } from '../text-evidence/contracts.js';
import { PacketSchema, FinalSchema, type Actor, type EvidenceTask, type Packet, type PacketInput } from './contracts.js';
import type { ResourceAccount, EmitEvent } from '../../../core/contracts.js';
/** Private reads remain scoped to actor + unit; only published immutable packets cross roles. */
export class PipelineSession {
  readonly packets = new Map<string, Packet>();
  allowedActors: Actor[] = ['owner', 'researcher', 'verifier'];
  private readonly keys = generateKeyPairSync('ed25519');
  private readonly completions = new Map<string, { receipt: WorkUnitReceipt; answer: string }>();
  readonly delegations: { id: string; sourceUnit: string; requester: Actor; recipient: Actor; targetIds: string[]; instruction: string; status: 'pending' | 'assigned' | 'declined' | 'delivered' | 'failed'; reason?: string }[] = [];
  private mint<T>(actor: Actor, unit: string, kind: string, payload: T) {
    if (unit === this.task.id || this.completions.has(unit)) throw Error('INVALID_WORK_COMPLETION');
    const answer = JSON.stringify(payload);
    const body = { version: 1 as const, id: randomUUID(), rootTaskId: this.task.id, workUnitId: unit, actor, kind, payloadHash: digest(answer), issuedAt: new Date().toISOString() };
    const receipt = { ...body, signature: sign(null, Buffer.from(canonical(body)), this.keys.privateKey).toString('base64') };
    this.completions.set(unit, { receipt, answer });
    return payload;
  }
  completionFor(actor: string, unit: string) { const result = this.completions.get(unit); return result?.receipt.actor === actor ? structuredClone(result) : undefined; }
  verifyWorkUnit(receipt: WorkUnitReceipt, expected: { rootTaskId: string; workUnitId: string; actor: string }) {
    const stored = this.completions.get(expected.workUnitId);
    if (!stored || canonical(stored.receipt) !== canonical(receipt) || receipt.rootTaskId !== expected.rootTaskId || receipt.actor !== expected.actor || receipt.payloadHash !== digest(stored.answer)) return false;
    const { signature, ...body } = receipt;
    return verify(null, Buffer.from(canonical(body)), this.keys.publicKey, Buffer.from(signature, 'base64'));
  }
  delegate(actor: Actor, unit: string, recipient: Actor, targetIds: string[], instruction: string, assignedTargets: readonly string[]) {
    if (unit === this.task.id || this.completions.has(unit) || this.delegations.length || recipient === actor || !this.allowedActors.includes(recipient) || !targetIds.length || targetIds.some(t => !assignedTargets.includes(t))) throw Error('DELEGATION_LIMIT_CYCLE_OR_SCOPE');
    const request = { id: `${this.task.id}.delegation`, sourceUnit: unit, requester: actor, recipient, targetIds, instruction, status: 'pending' as const };
    this.delegations.push(request);
    this.emit('member.bounty.performance.delegation_requested', request, { taskId: unit, agentId: actor });
    return this.mint(actor, unit, 'performance-dependency-request', request);
  }
  settleDelegation(id: string, delivered: boolean) {
    const request = this.delegations.find(d => d.id === id);
    if (!request) throw Error('UNKNOWN_DELEGATION');
    if (request.status === 'assigned') request.status = delivered ? 'delivered' : 'failed';
    return structuredClone(request);
  }
  private readonly online = new Map<string, { sourceSha256: string; url: string; text: string }>();
  registerOnline(actor: Actor, unit: string, row: { reference: { docId: string; passageId: string; passageSha256: string }; sourceSha256: string; url: string; text: string }) {
    if (!this.allowedActors.includes(actor) || this.completions.has(unit) || digest(row.text) !== row.reference.passageSha256 || !/^https:\/\/www\.rfc-editor\.org\/rfc\/rfc[0-9]+\.txt$/.test(row.url)) throw Error('ONLINE_REFERENCE_SCOPE');
    const key = this.readKey(row.reference), scope = this.key(actor, unit);
    this.online.set(key, { sourceSha256: row.sourceSha256, url: row.url, text: row.text });
    if (!this.reads.has(scope)) this.reads.set(scope, new Set()); this.reads.get(scope)!.add(key);
    this.emit('member.bounty.performance.online_read', { reference: row.reference, sourceSha256: row.sourceSha256, url: row.url }, { taskId: unit, agentId: actor });
  }
  private readonly queries = new Map<string, number>();
  private readonly reads = new Map<string, Set<string>>();
  constructor(readonly task: EvidenceTask, readonly corpus: CorpusStore, readonly emit: EmitEvent) {}
  private key(actor: Actor, unit: string) { return `${actor}/${unit}`; }
  private readKey(ref: { docId: string; passageId: string; passageSha256: string }) { return canonical(ref); }
  validateClaims(actor: Actor, unit: string, claims: Omit<PacketInput['claims'][number], 'explanation'>[], imports: readonly Packet[] = []) {
    const seen = new Set(this.reads.get(this.key(actor, unit)) ?? []);
    for (const p of imports) {
      if (this.packets.get(p.unitId)?.hash !== p.hash) throw Error('UNPUBLISHED_PACKET');
      for (const claim of p.claims) for (const ref of claim.citations) seen.add(this.readKey(ref));
    }
    const ids = new Set<string>();
    for (const claim of claims) {
      if (!this.task.targets.some(t => t.id === claim.targetId) || ids.has(claim.targetId)) throw Error('CLAIM_TARGET');
      ids.add(claim.targetId);
      const fields = this.task.targets.find(t => t.id === claim.targetId)!.requiredFields ?? [];
      if (fields.some(key => !claim.findings || !Object.hasOwn(claim.findings, key) || typeof claim.findings[key] !== 'string' || !claim.findings[key]?.trim())) throw Error('MISSING_REQUIRED_FINDING');
      for (const ref of claim.citations) {
        if (!this.online.has(this.readKey(ref))) this.corpus.read(ref);
        if (!seen.has(this.readKey(ref))) throw Error('CITATION_NOT_READ_OR_IMPORTED');
      }
    }
  }
  publish(actor: Actor, unit: string, input: unknown, targets: readonly string[], imports: readonly Packet[]) {
    if (unit === this.task.id || this.completions.has(unit) || this.packets.has(unit)) throw Error('PACKET_ALREADY_PUBLISHED');
    const value = parse(PacketSchema, input);
    this.validateClaims(actor, unit, value.claims, imports);
    if(value.claims.some(c=>c.verdict!=='insufficient'&&!c.citations.length))throw Error('PACKET_MISSING_EVIDENCE');
    if(value.claims.some(c=>c.verdict==='insufficient'&&!c.citations.length)&&!this.reads.get(this.key(actor,unit))?.size&&!this.queries.get(this.key(actor,unit))&&!imports.length)throw Error('PACKET_NO_INVESTIGATION');
    if (targets.some(t => !value.claims.some(c => c.targetId === t))) throw Error('PACKET_COVERAGE');
    const body = { ...value, rootId: this.task.id, unitId: unit, actor, revision: 0 };
    const packet = { ...body, hash: digest(canonical(body)) };
    this.packets.set(unit, structuredClone(packet));
    this.emit('member.bounty.performance.packet_published', { ...packet, semanticVerdict: 'not_evaluated' }, { taskId: unit, agentId: actor });
    return this.mint(actor, unit, 'performance-evidence-packet', packet);
  }
  tools(actor: Actor, unit: string, targets: readonly string[], imports: readonly Packet[], final: boolean, account: ResourceAccount, delegationId?: string): AgentTool[] {
    const make = (name: string, parameters: any, description: string, fn: (p: any) => unknown): AgentTool => ({ name, label: name, parameters, description,
      execute: async (_id, input, signal) => {
        signal?.throwIfAborted();
        const value = await fn(parse(parameters, input));
        signal?.throwIfAborted();
        return { content: [{ type: 'text', text: JSON.stringify(value) }], details: {} };
      } });
    const ref = Type.Pick(ReferenceSchema, ['docId', 'passageId']);
    return [
      make('search_many', Type.Object({ queries: Type.Array(Type.Union([Type.String({ minLength: 1, maxLength: 400 }), Type.Object({query:Type.String({minLength:1,maxLength:400}),offset:Type.Optional(Type.Integer({minimum:0,maximum:10000}))},{additionalProperties:false})]), { minItems: 1, maxItems: 6 }) }, { additionalProperties: false }),
        'Batch independent full-corpus searches. A query may be a string or {query,offset}; follow nextOffset for more results. Each item costs one tool unit. Returns per-item ok/value or error; snippets do not authorize citations.',
        async p => {
          if(account.snapshot().remainingTools<p.queries.length-1)throw Error('BATCH_TOOL_ALLOCATION');
          for(let i=1;i<p.queries.length;i++)account.consumeTool();
          return Promise.all(p.queries.map(async(q:string|{query:string;offset?:number})=>{try{const value=this.corpus.search(typeof q==='string'?q:q.query,typeof q==='string'?0:q.offset??0);const key=this.key(actor,unit);this.queries.set(key,(this.queries.get(key)??0)+1);return{ok:true,value};}catch(error){return{ok:false,error:(error as Error).message};}}));
        }),
      make('read_many', Type.Object({ references: Type.Array(ref, { minItems: 1, maxItems: 6 }) }, { additionalProperties: false }),
        'Batch full public passage reads. Each item costs one tool unit and independently returns ok/value or error. Successful returned passages record actor/unit citation access; one bad reference does not discard other results.', async p => {
          if(account.snapshot().remainingTools<p.references.length-1)throw Error('BATCH_TOOL_ALLOCATION');
          for(let i=1;i<p.references.length;i++)account.consumeTool();
          return Promise.all(p.references.map(async(r:any)=>{try{
            const row=this.corpus.read(r),key=this.key(actor,unit);
            if(!this.reads.has(key))this.reads.set(key,new Set());this.reads.get(key)!.add(this.readKey(row.reference));
            this.emit('member.bounty.performance.read',{reference:row.reference,sourceId:row.sourceId},{taskId:unit,agentId:actor});
            return{ok:true,value:row};
          }catch(error){return{ok:false,error:(error as Error).message};}}));
        }),
      ...(!final ? [make('delegate_task', Type.Object({ recipient: Type.Union(this.allowedActors.map(a => Type.Literal(a))), targetIds: Type.Array(Type.String({ minLength: 1 }), { minItems: 1, maxItems: 8, uniqueItems: true }), instruction: Type.String({ minLength: 1, maxLength: 2000 }) }, { additionalProperties: false }),
        'Yield this unit with ONE concrete dependency request to another registered role. Releases the execution slot; scheduler runs recipient then resumes you. No synchronous waits, fourth actor or recursive delegation.', p => this.delegate(actor, unit, p.recipient, p.targetIds, p.instruction, targets)),
      ...(delegationId ? [make('decline_assignment', Type.Object({ reason: Type.String({ minLength: 1, maxLength: 1000 }) }, { additionalProperties: false }), 'Decline this delegated assignment with a concrete reason; ends the unit without pretending evidence was delivered.', p => {
        const request = this.delegations.find(d => d.id === delegationId && d.recipient === actor && d.status === 'assigned');
        if (!request) throw Error('DELEGATION_REPLY_SCOPE');
        request.status = 'declined'; request.reason = p.reason;
        return this.mint(actor, unit, 'performance-delegation-declined', { id: request.id, reason: p.reason });
      })] : [])] : []),
      ...(final && this.task.deliveryFormat === 'structured-memo-v1' ? [make('prepare_final', MemoInputSchema,
        'Validate public structure/provenance and return canonical final JSON including Markdown. No hidden truth or fact correction. Submit that EXACT JSON as your actual final root text, no fences; do not add free prose.', p => {
          const value = prepareMemo(this.task,p); this.validateClaims(actor, unit, value.claims, imports); return value;
        })] : []),
      ...(final ? [make('check_final', this.task.deliveryFormat === 'structured-memo-v1' ? MemoFinalSchema : FinalSchema, 'Check structure, full target coverage and citation provenance only; gives no semantic/gold feedback.', p => {
        if (this.task.deliveryFormat === 'structured-memo-v1') validateMemo(this.task,p);
        if (p.taskId !== this.task.id) throw Error('FINAL_ROOT_ID');
        this.validateClaims(actor, unit, p.claims, imports);
        if (targets.some(t => !p.claims.some((c: any) => c.targetId === t))) throw Error('FINAL_COVERAGE');
        return { valid: true, semanticVerdict: 'not_evaluated' };
      })] : [make('publish_packet', PacketSchema, 'Publish your full assigned deliverable once, with full-read citations and honest unresolved items. Structure is not semantic correctness.', p => this.publish(actor, unit, p, targets, imports))]),
    ];
  }
}
