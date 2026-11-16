import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export const V22_AUTHORIZATION_REF = 'user-goal-v2.2: 新增184；开发2x40，配对2x2x6，最终C/D各40；保留v2.1';
export const V22_BUDGET = Object.freeze({ total: 184, dev: 80, paired: 24, final: 80 });
const GOAL_ID = 'jionglehe-v2.2-184';
export type V22Phase = 'dev' | 'paired' | 'final';
export type V22CheckpointId = 'a5-stalled' | 'b1-first-rejection';
export type V22Arm = 'auto-peer' | 'owner-only';
export interface V22Freeze {
  candidateCommit: string;
  configurationSha256: string;
  executionSha256: string;
  scenarioSha256: string;
  materialsSha256: string;
  verifierSha256: string;
  modelConfigurationSha256: string;
  comparisonSha256: string;
}
export interface V22Reservation {
  attemptId: string; phase: V22Phase; maxCalls: number;
  caseId?: 'dev' | 'final-a' | 'final-b' | 'final-c' | 'final-d';
  checkpointId?: V22CheckpointId; arm?: V22Arm; checkpointSha256?: string; freeze?: V22Freeze;
  reservedAt: string; status: 'reserved' | 'settled' | 'unknown';
  modelCalls?: number; usageComplete?: boolean; passed?: boolean; recoveryWitness?: boolean;
  runDirectory?: string; settledAt?: string;
}
export interface V22BudgetState {
  schemaVersion: 1; goalId: typeof GOAL_ID; instanceId: string;
  authorization: { source: typeof V22_AUTHORIZATION_REF; authorizedAt: string };
  caps: typeof V22_BUDGET; attempts: V22Reservation[];
}
type Input = Omit<V22Reservation, 'reservedAt' | 'status' | 'modelCalls' | 'usageComplete' | 'passed' | 'recoveryWitness' | 'runDirectory' | 'settledAt'>;
type Outcome = { modelCalls: number; usageComplete: boolean; passed?: boolean; recoveryWitness?: boolean; runDirectory?: string };
interface Identity { goalId: string; instanceId: string; stateSha256: string }
const hash = (s: string) => createHash('sha256').update(s).digest('hex');
const encoded = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
const keysEqual = (value: object, names: readonly string[]) => Object.keys(value).every(k => names.includes(k));
function number(value: unknown, min: number, max: number): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) throw new Error('Invalid v2.2 call count');
}
function freezeValid(f: V22Freeze | undefined): asserts f is V22Freeze {
  const names = ['candidateCommit', 'configurationSha256', 'executionSha256', 'scenarioSha256', 'materialsSha256', 'verifierSha256', 'modelConfigurationSha256', 'comparisonSha256'];
  if (!f || Object.keys(f).length !== names.length || !keysEqual(f, names) || !/^[a-f0-9]{40}$/.test(f.candidateCommit)
      || names.slice(1).some(k => !/^[a-f0-9]{64}$/.test(f[k as keyof V22Freeze]))) throw new Error('Invalid v2.2 frozen candidate');
}
const charged = (a: V22Reservation) => a.status === 'settled' ? a.modelCalls! : a.maxCalls;
function remaining(s: V22BudgetState, phase: V22Phase) {
  return Math.max(0, Math.min(s.caps.total - s.attempts.reduce((n, a) => n + charged(a), 0),
    s.caps[phase] - s.attempts.filter(a => a.phase === phase).reduce((n, a) => n + charged(a), 0)));
}
function validate(s: V22BudgetState, identity: Identity) {
  if (!s || !keysEqual(s, ['schemaVersion', 'goalId', 'instanceId', 'authorization', 'caps', 'attempts'])
      || s.schemaVersion !== 1 || s.goalId !== GOAL_ID || s.instanceId !== identity.instanceId
      || !s.authorization || Object.keys(s.authorization).length !== 2 || s.authorization.source !== V22_AUTHORIZATION_REF
      || !Number.isFinite(Date.parse(s.authorization.authorizedAt))
      || JSON.stringify(s.caps) !== JSON.stringify(V22_BUDGET) || !Array.isArray(s.attempts)) throw new Error('Wrong or modified v2.2 budget ledger');
  const ids = new Set<string>(); const slots = new Set<string>();
  let frozen: V22Freeze | undefined; const phaseConfigs = new Map<V22Phase, string>(); const checkpoints = new Map<string, string>();
  for (const a of s.attempts) {
    if (!a || !keysEqual(a, ['attemptId', 'phase', 'maxCalls', 'caseId', 'checkpointId', 'arm', 'checkpointSha256', 'freeze', 'reservedAt', 'status', 'modelCalls', 'usageComplete', 'passed', 'recoveryWitness', 'runDirectory', 'settledAt'])
        || typeof a.attemptId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(a.attemptId) || ids.has(a.attemptId)
        || !['dev', 'paired', 'final'].includes(a.phase) || !['reserved', 'settled', 'unknown'].includes(a.status)
        || !Number.isFinite(Date.parse(a.reservedAt))) throw new Error('Invalid or duplicate v2.2 attempt');
    ids.add(a.attemptId); number(a.maxCalls, a.phase === 'paired' ? 6 : 40, a.phase === 'paired' ? 6 : 40);
    if (a.phase === 'dev') {
      if (a.caseId !== 'dev' || a.checkpointId !== undefined || a.arm !== undefined || a.checkpointSha256 !== undefined || a.freeze !== undefined) throw new Error('Invalid development slot');
    } else {
      freezeValid(a.freeze);
      if (frozen && Object.keys(frozen).some(k => k !== 'configurationSha256' && frozen![k as keyof V22Freeze] !== a.freeze![k as keyof V22Freeze])) throw new Error('Execution candidate changed after frozen comparison began');
      frozen ??= a.freeze;
      const conf = phaseConfigs.get(a.phase);
      if (conf && conf !== a.freeze.configurationSha256) throw new Error('Frozen phase configuration changed');
      phaseConfigs.set(a.phase, a.freeze.configurationSha256);
      let slot: string;
      if (a.phase === 'paired') {
        if (!['a5-stalled', 'b1-first-rejection'].includes(a.checkpointId ?? '') || !['auto-peer', 'owner-only'].includes(a.arm ?? '')
            || !/^[a-f0-9]{64}$/.test(a.checkpointSha256 ?? '')
            || a.caseId !== (a.checkpointId === 'a5-stalled' ? 'final-a' : 'final-b')) throw new Error('Invalid paired checkpoint slot');
        const before = checkpoints.get(a.checkpointId!);
        if (before && before !== a.checkpointSha256) throw new Error('Paired arms changed their common checkpoint');
        checkpoints.set(a.checkpointId!, a.checkpointSha256!); slot = `paired:${a.checkpointId}:${a.arm}`;
      } else {
        if (!['final-c', 'final-d'].includes(a.caseId ?? '') || a.checkpointId !== undefined || a.arm !== undefined || a.checkpointSha256 !== undefined) throw new Error('Invalid final C/D slot');
        slot = `final:${a.caseId}`;
      }
      if (slots.has(slot)) throw new Error('Authorized v2.2 slot already consumed'); slots.add(slot);
    }
    if (a.status === 'reserved') {
      if (['modelCalls', 'usageComplete', 'passed', 'recoveryWitness', 'settledAt', 'runDirectory'].some(k => k in a)) throw new Error('Reserved attempt contains settlement metadata');
    } else {
      number(a.modelCalls, 0, a.maxCalls);
      if (a.usageComplete !== (a.status === 'settled') || typeof a.passed !== 'boolean' || !Number.isFinite(Date.parse(a.settledAt!))
          || a.status === 'unknown' && a.passed || a.recoveryWitness !== undefined && (typeof a.recoveryWitness !== 'boolean'
          || a.recoveryWitness && (a.phase !== 'paired' || a.arm !== 'auto-peer' || !a.passed || !a.usageComplete))) throw new Error('Invalid v2.2 settlement');
    }
  }
  if (s.attempts.filter(a => a.phase === 'dev').length > 2 || s.attempts.reduce((n, a) => n + charged(a), 0) > V22_BUDGET.total
      || (['dev', 'paired', 'final'] as const).some(p => s.attempts.filter(a => a.phase === p).reduce((n, a) => n + charged(a), 0) > V22_BUDGET[p])) throw new Error('Authorized v2.2 phase/total limit exceeded');
}
function atomic(file: string, text: string) {
  const temp = `${file}.${randomUUID()}.tmp`; const fd = openSync(temp, 'wx', 0o600);
  try { writeFileSync(fd, text, 'utf8'); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(temp, file);
}

/** Explicit, separate v2.2 authorization; never opens, migrates or resets the v2.1 ledger. */
export class V22LiveBudgetLedger {
  readonly file: string; private readonly marker: string; private readonly lock: string;
  constructor(file: string) {
    this.file = resolve(file);
    if (this.file.replaceAll('\\', '/').toLowerCase().includes('/jionglehe-v21/')) throw new Error('v2.1 budget is read-only for v2.2');
    this.marker = this.file + '.identity'; this.lock = this.file + '.lock';
    this.transaction(() => undefined, false);
  }
  static initialize(file: string, source: string) {
    if (source !== V22_AUTHORIZATION_REF) throw new Error('Explicit matching v2.2 authorization required');
    const absolute = resolve(file);
    if (absolute.replaceAll('\\', '/').toLowerCase().includes('/jionglehe-v21/')) throw new Error('v2.1 budget is read-only for v2.2');
    assertArtifactPathNoLinks(absolute); mkdirSync(dirname(absolute), { recursive: true });
    const lock = absolute + '.lock'; const fd = openSync(lock, 'wx', 0o600);
    try {
      if (existsSync(absolute) || existsSync(absolute + '.identity')) throw new Error('v2.2 budget already exists; reinitialization refused');
      const state: V22BudgetState = { schemaVersion: 1, goalId: GOAL_ID, instanceId: randomUUID(),
        authorization: { source: V22_AUTHORIZATION_REF, authorizedAt: new Date().toISOString() }, caps: V22_BUDGET, attempts: [] };
      const text = encoded(state);
      atomic(absolute + '.identity', encoded({ goalId: GOAL_ID, instanceId: state.instanceId, stateSha256: hash(text) }));
      atomic(absolute, text);
    } finally { closeSync(fd); unlinkSync(lock); }
    return new V22LiveBudgetLedger(absolute);
  }
  private transaction<T>(fn: (state: V22BudgetState) => T, mutate: boolean): T {
    assertArtifactPathNoLinks(this.file); assertArtifactPathNoLinks(this.marker);
    if (!existsSync(this.file) || !existsSync(this.marker)) throw new Error('v2.2 budget missing; explicit initialization required; automatic reset refused');
    const fd = openSync(this.lock, 'wx', 0o600);
    try {
      const text = readFileSync(this.file, 'utf8'); const identity = JSON.parse(readFileSync(this.marker, 'utf8')) as Identity;
      if (!identity || Object.keys(identity).length !== 3 || !keysEqual(identity, ['goalId', 'instanceId', 'stateSha256'])
          || identity.goalId !== GOAL_ID || identity.stateSha256 !== hash(text)) throw new Error('v2.2 ledger does not match durable identity; recovery cannot release reservations automatically');
      const state = JSON.parse(text) as V22BudgetState; validate(state, identity);
      const result = fn(state); validate(state, identity);
      if (mutate) {
        const next = encoded(state);
        // A crash between these writes fails closed: no further API admission or automatic refund.
        atomic(this.file, next); atomic(this.marker, encoded({ ...identity, stateSha256: hash(next) }));
      }
      return structuredClone(result);
    } finally { closeSync(fd); unlinkSync(this.lock); }
  }
  snapshot() { return this.transaction(s => s, false); }
  available(phase: V22Phase) {
    if (!['dev', 'paired', 'final'].includes(phase)) throw new Error('Invalid v2.2 phase');
    return this.transaction(s => remaining(s, phase), false);
  }
  reserve(input: Input) {
    return this.transaction(s => {
      number(input.maxCalls, input.phase === 'paired' ? 6 : 40, input.phase === 'paired' ? 6 : 40);
      if (s.attempts.some(a => a.status === 'reserved' || a.status === 'unknown')) throw new Error('Unsettled/unknown v2.2 usage blocks new API admission');
      if (input.phase === 'dev' && s.attempts.some(a => a.phase !== 'dev')) throw new Error('Development closed after frozen validation began; no extra retry');
      const latestDev = s.attempts.filter(a => a.phase === 'dev').at(-1);
      if (input.phase !== 'dev' && (!latestDev?.passed || !latestDev.usageComplete)) throw new Error('Latest successful real development run required before frozen validation');
      if (input.phase === 'final' && (s.attempts.filter(a => a.phase === 'paired').length !== 4
          || !s.attempts.some(a => a.phase === 'paired' && a.recoveryWitness))) throw new Error('Complete paired matrix and a genuine auto-peer recovery witness required before final');
      if (input.maxCalls > remaining(s, input.phase)) throw new Error('Insufficient authorized v2.2 phase/global budget');
      const a: V22Reservation = { ...structuredClone(input), reservedAt: new Date().toISOString(), status: 'reserved' };
      s.attempts.push(a); return a;
    }, true);
  }
  settle(id: string, outcome: Outcome) {
    return this.transaction(s => {
      const a = s.attempts.find(a => a.attemptId === id);
      if (!a || a.status !== 'reserved') throw new Error('Attempt missing or already settled');
      number(outcome.modelCalls, 0, a.maxCalls);
      if (typeof outcome.usageComplete !== 'boolean') throw new Error('Usage completeness required');
      a.status = outcome.usageComplete ? 'settled' : 'unknown'; a.modelCalls = outcome.modelCalls;
      a.usageComplete = outcome.usageComplete; a.passed = outcome.usageComplete && outcome.passed === true;
      if (outcome.recoveryWitness !== undefined) a.recoveryWitness = outcome.recoveryWitness;
      if (outcome.runDirectory !== undefined) a.runDirectory = outcome.runDirectory;
      a.settledAt = new Date().toISOString(); return a;
    }, true);
  }
}
