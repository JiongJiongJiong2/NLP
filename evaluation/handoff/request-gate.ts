import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { LogicalRequest, RequestGate } from '../../src/strategies/bounty/performance-pipeline/request-gate.js';
import { documentHash } from '../../src/strategies/bounty/handoff/delivery.js';
export interface HandoffAuthorization {
 scope: 'document-handoff-v1'; planHash: string; logicalLimit: number; httpLimit: number;
 userAuthorizationRecord: string; authorizedAt: string;
}
interface Row { sequence: number; previousHash: string; hash: string; type: 'logical' | 'http'; reservationId: string; unitId: string; actor: string; data: unknown }
/** Single-process append-only scope. Exclusive creation prevents concurrent or reset accounting. */
export class HandoffRequestGate implements RequestGate {
 private rows: Row[] = [];
 private closed = false;
 private carried = { logical: 0, http: 0 };
 private parent?: { journalHash: string; planHash: string; logical: number; http: number };
 constructor(readonly path: string, readonly authorization: HandoffAuthorization, expectedPlanHash: string, resumeSealPath?: string, parent?: { journalHash: string; planHash: string; logical: number; http: number }) {
  if (authorization.scope !== 'document-handoff-v1' || authorization.planHash !== expectedPlanHash ||
    !authorization.userAuthorizationRecord.trim() || !Number.isFinite(Date.parse(authorization.authorizedAt)) ||
    !Number.isSafeInteger(authorization.logicalLimit) || authorization.logicalLimit < 1 || authorization.logicalLimit > 1500 ||
    !Number.isSafeInteger(authorization.httpLimit) || authorization.httpLimit < 1 || authorization.httpLimit > 1500) throw Error('HANDOFF_AUTHORIZATION_INVALID');
  if (parent) {
   if (![parent.logical, parent.http].every(n => Number.isSafeInteger(n) && n >= 0) || parent.logical > authorization.logicalLimit || parent.http > authorization.httpLimit) throw Error('HANDOFF_CARRY_INVALID');
   this.parent = parent; this.carried = { logical: parent.logical, http: parent.http };
  }
  if (existsSync(path)) {
   if (!resumeSealPath) throw Error('HANDOFF_LEDGER_EXISTS_NO_AUTOMATIC_RESTART');
   const seal = JSON.parse(readFileSync(resumeSealPath, 'utf8'));
   const audit = auditHandoffLedger(path);
   const lines = readFileSync(path, 'utf8').trim().split('\n');
   const header = JSON.parse(lines.shift()!);
   if (seal.journalHash !== audit.journalHash || seal.planHash !== expectedPlanHash || JSON.stringify(header.authorization) !== JSON.stringify(authorization)) throw Error('HANDOFF_RESUME_SEAL_INVALID');
   writeFileSync(resumeSealPath + '.consumed', JSON.stringify({ resumedAt: new Date().toISOString() }) + '\n', { flag: 'wx' });
   this.parent = header.parent; this.carried = header.parent ? { logical: header.parent.logical, http: header.parent.http } : { logical: 0, http: 0 };
   this.rows = lines.map(line => JSON.parse(line));
   return;
  }
  if (resumeSealPath) throw Error('HANDOFF_RESUME_LEDGER_MISSING');
  writeFileSync(path, JSON.stringify({ version: 'handoff-ledger-v1', authorization, ...(parent ? { parent } : {}) }) + '\n', { flag: 'wx' });
 }
 seal(outputPath: string) {
  if (this.closed) throw Error('HANDOFF_GATE_CLOSED');
  const record = { version: 'handoff-ledger-seal-v1', planHash: this.authorization.planHash, ...this.snapshot(), sealedAt: new Date().toISOString() };
  writeFileSync(outputPath, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
  this.closed = true; return record;
 }
 private append(type: Row['type'], request: LogicalRequest, reservationId: string, data: unknown) {
  if (this.closed) throw Error('HANDOFF_GATE_CLOSED');
  const body = { sequence: this.rows.length + 1, previousHash: this.rows.at(-1)?.hash ?? documentHash(JSON.stringify(this.parent ? { authorization: this.authorization, parent: this.parent } : this.authorization)),
   type, reservationId, unitId: request.unitId, actor: request.actor, data };
  const row = { ...body, hash: documentHash(JSON.stringify(body)) };
  appendFileSync(this.path, JSON.stringify(row) + '\n'); this.rows.push(row);
 }
 reserveLogical(request: LogicalRequest) {
  if (this.carried.logical + this.rows.filter(r => r.type === 'logical').length >= this.authorization.logicalLimit) throw Error('HANDOFF_LOGICAL_LIMIT');
  const id = randomUUID(); this.append('logical', request, id, request); return id;
 }
 reserveHttp(request: Parameters<RequestGate['reserveHttp']>[0]) {
  const logical = this.rows.find(r => r.type === 'logical' && r.reservationId === request.reservationId);
  if (!logical || logical.unitId !== request.unitId || logical.actor !== request.actor || this.rows.some(r => r.type === 'http' && r.reservationId === request.reservationId)) throw Error('HANDOFF_HTTP_RESERVATION_INVALID');
  if (this.carried.http + this.rows.filter(r => r.type === 'http').length >= this.authorization.httpLimit) throw Error('HANDOFF_HTTP_LIMIT');
  this.append('http', request, request.reservationId, request);
 }
 snapshot() { return { logical: this.carried.logical + this.rows.filter(r => r.type === 'logical').length, http: this.carried.http + this.rows.filter(r => r.type === 'http').length,
  journalHash: documentHash(readFileSync(this.path)), refunds: 0 }; }
}
export function auditHandoffLedger(path: string) {
 const lines = readFileSync(path, 'utf8').trim().split('\n');
 const header = JSON.parse(lines.shift()!);
 if (header.version !== 'handoff-ledger-v1') throw Error('HANDOFF_LEDGER_HEADER');
 let previousHash = documentHash(JSON.stringify(header.parent ? { authorization: header.authorization, parent: header.parent } : header.authorization));
 const logical = new Map<string, Row>(), http = new Set<string>();
 const rows = lines.map(line => JSON.parse(line) as Row);
 for (const [index, row] of rows.entries()) {
  const { hash, ...body } = row;
  if (row.sequence !== index + 1 || row.previousHash !== previousHash || hash !== documentHash(JSON.stringify(body))) throw Error('HANDOFF_LEDGER_CHAIN');
  if (row.type === 'logical') {
   if (logical.has(row.reservationId)) throw Error('HANDOFF_LEDGER_DUPLICATE_LOGICAL');
   logical.set(row.reservationId, row);
  } else if (row.type === 'http') {
   const reservation = logical.get(row.reservationId);
   if (!reservation || reservation.unitId !== row.unitId || reservation.actor !== row.actor || http.has(row.reservationId)) throw Error('HANDOFF_LEDGER_HTTP_BINDING');
   http.add(row.reservationId);
  } else throw Error('HANDOFF_LEDGER_ROW_TYPE');
  previousHash = hash;
 }
 const carried = header.parent ?? { logical: 0, http: 0 };
 if (logical.size + carried.logical > header.authorization.logicalLimit || http.size + carried.http > header.authorization.httpLimit) throw Error('HANDOFF_LEDGER_LIMIT');
 return { logical: logical.size + carried.logical, http: http.size + carried.http, lastHash: previousHash, journalHash: documentHash(readFileSync(path)), refunds: 0 };
}
/** Development-only one-time lineage transition. This never increases authorized limits. */
export function forkHandoffRevision(options: { parentLedger: string; parentSeal: string; outputLedger: string; authorization: HandoffAuthorization; newPlanHash: string; reason: string }) {
 const header = JSON.parse(readFileSync(options.parentLedger, 'utf8').split('\n')[0]!);
 const seal = JSON.parse(readFileSync(options.parentSeal, 'utf8'));
 const audit = auditHandoffLedger(options.parentLedger);
 if (header.parent || !options.reason.trim() || seal.journalHash !== audit.journalHash || seal.planHash !== header.authorization.planHash ||
  options.authorization.scope !== header.authorization.scope || options.authorization.userAuthorizationRecord !== header.authorization.userAuthorizationRecord ||
  options.authorization.logicalLimit !== header.authorization.logicalLimit || options.authorization.httpLimit !== header.authorization.httpLimit ||
  options.newPlanHash === header.authorization.planHash) throw Error('HANDOFF_REVISION_BINDING_OR_LIMIT');
 writeFileSync(options.parentSeal + '.consumed', JSON.stringify({ revisionPlanHash: options.newPlanHash, reason: options.reason }) + '\n', { flag: 'wx' });
 return new HandoffRequestGate(options.outputLedger, options.authorization, options.newPlanHash, undefined,
  { journalHash: audit.journalHash, planHash: header.authorization.planHash, logical: audit.logical, http: audit.http });
}

/** Stage-local revision cap; later confirmation still uses the cumulative parent account. */
export class BoundedRevisionGate implements RequestGate {
 private logical = 0; private http = 0;
 constructor(private readonly parentGate: HandoffRequestGate) {}
 reserveLogical(request: LogicalRequest) {
  if (this.logical >= 144) throw Error('HANDOFF_REVISION_LIMIT');
  const id = this.parentGate.reserveLogical(request); this.logical++; return id;
 }
 reserveHttp(request: Parameters<RequestGate['reserveHttp']>[0]) {
  if (this.http >= 144) throw Error('HANDOFF_REVISION_HTTP_LIMIT');
  this.parentGate.reserveHttp(request); this.http++;
 }
}
