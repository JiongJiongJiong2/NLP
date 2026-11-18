import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID } from './handoff-fixture.js';
import { auditAcceptedQaReceipts, type QaBoardEvent, type QaReviewDecision } from './qa-receipt-audit.js';
import type { AgentToolReceipt } from './runtime.js';
import type { GitDeliveryRequest } from './delivery.js';

export interface AcceptedHandoffArtifact { path: string; bytes: number; sha256: string; owner: 'dev'; version: number; publicationId: string }
export interface AcceptedHandoffCheckpoint {
  priorAttemptId: string; priorAttemptDigest: string; stateRoot: string; stageId: string; orderId: string;
  acceptedArtifacts: AcceptedHandoffArtifact[]; content: string; historicalReceiptIds: string[];
  acceptedTaskId: string; acceptedSequence: number; runDirectory: string;
}
const hash = (v: string | Buffer) => createHash('sha256').update(v).digest('hex');
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function bytes(path: string) { assertArtifactPathNoLinks(path); return readFileSync(path); }
function json<T>(path: string): T { return JSON.parse(bytes(path).toString('utf8')) as T; }
function receiptFiles(root: string) {
  assertArtifactPathNoLinks(root);
  return readdirSync(root).filter(name => /^tool-[a-f0-9-]{36}\.json$/u.test(name)).sort().map(name => {
    const value = json<AgentToolReceipt>(join(root, name));
    if (name !== value.id + '.json') throw new Error('Receipt filename mismatch');
    return value;
  });
}
function exact(file: unknown, expected: AcceptedHandoffArtifact) {
  const value = obj(file);
  return ['path','bytes','sha256','owner','version','publicationId'].every(key => value[key] === obj(expected)[key]);
}
/** Loads existing observations only. No model invocation, tool execution, or checkpoint mutation. */
export function loadAcceptedHandoffCheckpoint(stateRoot: string): AcceptedHandoffCheckpoint {
  stateRoot = resolve(stateRoot);
  const state = json<Record<string, unknown>>(join(stateRoot, 'session-state.json'));
  if (state.kind !== 'bounded-development-handoff-session' || state.protocol !== 'live-human' || state.phase !== 'dev'
    || state.scenarioId !== 'software' || obj(state.pack).id !== HANDOFF_PACK_ID || state.state !== 'settled'
    || typeof state.attemptId !== 'string' || typeof state.directory !== 'string') throw new Error('Not a settled live bounded checkpoint');
  const board = json<{ decisions: QaBoardEvent[] }>(join(stateRoot, 'controller', 'task-1', 'board.json'));
  if (!Array.isArray(board.decisions) || board.decisions.some((e, i) => !Number.isSafeInteger(e.sequence) || (i > 0 && e.sequence <= board.decisions[i-1]!.sequence))) throw new Error('Ambiguous board sequence');
  const receipts = receiptFiles(join(stateRoot, 'evidence')).sort((a,b) => a.observedAt.localeCompare(b.observedAt));
  for (let i=0; i<receipts.length; i++) {
    const r=receipts[i]!;
    if (!Number.isFinite(Date.parse(r.observedAt)) || (i>0 && r.observedAt === receipts[i-1]!.observedAt)) throw new Error('Ambiguous receipt time');
    const turns=board.decisions.filter(e => e.type === 'model.returned' && obj(e.detail).taskId === r.taskId);
    if (turns.length!==1 || obj(turns[0]!.detail).agentId!==r.agentId || obj(turns[0]!.detail).mode!==r.mode) throw new Error('Receipt lacks unique actual agent turn');
    if (i>0) {
      const previous=board.decisions.find(e=> e.type==='model.returned' && obj(e.detail).taskId===receipts[i-1]!.taskId)!;
      if (previous.sequence>turns[0]!.sequence) throw new Error('Receipt order disagrees with board');
    }
  }
  const registry=json<{artifacts: AcceptedHandoffArtifact[]}>(join(stateRoot,'collaboration','registry.json'));
  if (!Array.isArray(registry.artifacts)) throw new Error('Missing registry');
  const latest=new Map<string,AcceptedHandoffArtifact>(); registry.artifacts.forEach(f=>latest.set(f.path,f));
  const decisions=board.decisions.filter(e=>e.type==='review.decision').map(e=>e.detail as QaReviewDecision);
  const audited=auditAcceptedQaReceipts({receipts,decisions,boardEvents:board.decisions,candidatePath:HANDOFF_FIXTURE.path,
    testPath:'qa/range-total.test.mjs',candidateASha256:hash(HANDOFF_FIXTURE.content),currentArtifacts:[...latest.values()]});
  if (audited.status!=='verified') throw new Error('Prior QA chain unverified: '+audited.message);
  const pub=receipts.find(r=>r.id===audited.evidenceIds[4])!;
  const published=obj(pub.result).details as AcceptedHandoffArtifact[];
  const accepted=published.find(f=>f.path===HANDOFF_FIXTURE.path)!;
  if (!exact(latest.get(accepted.path),accepted)) throw new Error('Accepted registry version changed');
  const contentBytes=bytes(join(stateRoot,'collaboration','versions',accepted.sha256+'.txt'));
  if (hash(contentBytes)!==accepted.sha256 || contentBytes.length!==accepted.bytes) throw new Error('Accepted source bytes changed');
  const pass=receipts.find(r=>r.id===audited.evidenceIds[6])!;
  const acceptance=decisions.find(d=>d.verdict==='accept' && d.receiptIds.includes(pass.id))!;
  const acceptedEvent=board.decisions.find(e=>e.type==='work.accepted' && obj(e.detail).orderId===acceptance.orderId)!;
  const acceptedFiles=obj(obj(acceptedEvent.detail).evidence).files;
  if (!Array.isArray(acceptedFiles) || !acceptedFiles.some(f=>exact(f,accepted))) throw new Error('Work acceptance differs from reviewed artifact');
  const deliveryRoot=join(stateRoot,'delivery','requests');
  if (existsSync(deliveryRoot) && readdirSync(deliveryRoot).some(f=>f.endsWith('.json'))) throw new Error('Prior queue is not empty');
  const digest=hash(JSON.stringify({state,board,receipts,registry,source:contentBytes.toString('base64')}));
  return {priorAttemptId:state.attemptId,priorAttemptDigest:digest,stateRoot,stageId:acceptance.stageId,orderId:acceptance.orderId,
    acceptedArtifacts:[accepted],content:new TextDecoder('utf-8',{fatal:true}).decode(contentBytes),historicalReceiptIds:audited.evidenceIds,
    acceptedTaskId:acceptance.taskId,acceptedSequence:acceptedEvent.sequence,runDirectory:resolve(state.directory)};
}

/** Independently links a genuine new native queue request to the immutable accepted checkpoint. */
export function auditRecoveredHandoffDelivery(checkpoint: AcceptedHandoffCheckpoint, recoveryStateRoot: string) {
  try {
    const fresh=loadAcceptedHandoffCheckpoint(checkpoint.stateRoot);
    if (!same(fresh,checkpoint)) throw new Error('Prior checkpoint changed');
    const lineage=json<Record<string,unknown>>(join(recoveryStateRoot,'lineage.json'));
    const state=json<Record<string,unknown>>(join(recoveryStateRoot,'session-state.json'));
    if (lineage.priorAttemptId!==checkpoint.priorAttemptId || lineage.priorAttemptDigest!==checkpoint.priorAttemptDigest
      || lineage.recoveryAttemptId!==state.attemptId || state.attemptId===checkpoint.priorAttemptId) throw new Error('Recovery lineage mismatch');
    const runtime=json<{status:string;usage:{modelCalls:number}}>(join(recoveryStateRoot,'runtime-result.json'));
    if (!Number.isSafeInteger(runtime.usage.modelCalls) || runtime.usage.modelCalls<1) throw new Error('No positive live recovery usage');
    const receipts=receiptFiles(join(recoveryStateRoot,'evidence'));
    const queued=receipts.filter(r=>r.toolName==='request_github_delivery' && !r.error && obj(r.result).isError!==true && r.result!==undefined);
    if (queued.length!==1) throw new Error('Expected exactly one new delivery invocation');
    const r=queued[0]!, result=obj(obj(r.result).details);
    if (checkpoint.historicalReceiptIds.includes(r.id) || !Number.isFinite(Date.parse(r.observedAt))
      || Date.parse(r.observedAt)<=Date.parse(json<AgentToolReceipt>(join(checkpoint.stateRoot,'evidence',checkpoint.historicalReceiptIds[6]+'.json')).observedAt)) throw new Error('Recovery receipt is not subsequent');
    const requestsRoot=join(recoveryStateRoot,'delivery','requests');
    assertArtifactPathNoLinks(requestsRoot);
    if (readdirSync(requestsRoot).filter(f=>f.endsWith('.json')).length!==1) throw new Error('Unexpected recovery queue entries');
    if (r.error || obj(r.result).isError===true || r.agentId!=='dev' || r.mode!=='work' || r.stageId!==checkpoint.stageId
      || r.orderId!==checkpoint.orderId || result.status!=='pending-not-pushed' || typeof result.requestId!=='string'
      || !/^[a-zA-Z0-9_-]+$/u.test(result.requestId)) throw new Error('Invalid native dev delivery receipt');
    const requestPath=join(recoveryStateRoot,'delivery','requests',result.requestId+'.json');
    const requestBytes=bytes(requestPath), request=JSON.parse(requestBytes.toString('utf8')) as GitDeliveryRequest;
    if (hash(requestBytes)!==result.requestSha256 || bytes(requestPath+'.sha256').toString('utf8').trim()!==result.requestSha256
      || request.id!==result.requestId || request.attemptId!==state.attemptId || request.agentId!=='dev' || request.scenarioId!=='software'
      || request.phase!=='dev' || request.status!=='pending-not-pushed' || request.scope.taskId!==r.taskId || request.scope.orderId!==r.orderId
      || request.scope.stageId!==r.stageId || !same(obj(r.arguments).paths,checkpoint.acceptedArtifacts.map(f=>f.path)) || obj(r.arguments).message!==request.message || request.invocationId!==obj(r).toolCallId || !/^[a-f0-9]{40}$/u.test(request.privateCommit)
      || request.privateCommit!==result.privateCommit || request.artifacts.length!==1 || !['path','bytes','sha256'].every(k=>obj(request.artifacts[0])[k]===obj(checkpoint.acceptedArtifacts[0])[k])
      || !Array.isArray(result.artifacts) || result.artifacts.length!==1 || !['path','bytes','sha256'].every(k=>obj((result.artifacts as unknown[])[0])[k]===obj(checkpoint.acceptedArtifacts[0])[k])
      || !r.publishedBefore?.some(f=>exact(f,checkpoint.acceptedArtifacts[0]!))) throw new Error('Native request is not exact accepted B');
    return {verified:true,status:'verified' as const,kind:'recovered-development-handoff-protocol',originalStagePassed:false,taskCorrectness:'unscored',
      runtimeStatus:runtime.status,priorAttemptDigest:checkpoint.priorAttemptDigest,historicalReceiptIds:checkpoint.historicalReceiptIds,recoveryReceiptId:r.id,requestId:request.id};
  } catch(error) { return {verified:false,status:'unverified' as const,kind:'recovered-development-handoff-protocol',originalStagePassed:false,taskCorrectness:'unscored',message:String(error)}; }
}
