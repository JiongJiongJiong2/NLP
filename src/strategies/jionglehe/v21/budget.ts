import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import type { ValidationCase } from './contracts.js';

export type LivePhase = 'probe' | 'dev' | 'final';
export const LIVE_BUDGET = Object.freeze({ total: 256, probe: 4, dev: 124, final: 128, perRun: 64, devAttempts: 2 });
const GOAL_ID = 'jionglehe-v2.1-2026-11-16';
export interface FinalFreeze {
  candidateCommit: string;
  configurationSha256: string;
  executionSha256: string;
  scenarioSha256: string;
  materialsSha256: string;
  verifierSha256: string;
}
export interface BudgetReservation {
  attemptId: string; phase: LivePhase; caseId?: ValidationCase; maxCalls: number;
  freeze?: FinalFreeze; reservedAt: string; status: 'reserved' | 'settled' | 'unknown';
  modelCalls?: number; usageComplete?: boolean; passed?: boolean; runDirectory?: string; settledAt?: string;
}
export interface BudgetState {
  schemaVersion: 1; goalId: typeof GOAL_ID; instanceId: string; caps: typeof LIVE_BUDGET; attempts: BudgetReservation[];
}
type ReservationInput = Pick<BudgetReservation, 'attemptId' | 'phase' | 'caseId' | 'maxCalls' | 'freeze'>;
type Settlement = { modelCalls: number; usageComplete: boolean; passed?: boolean; runDirectory?: string };

function integer(value: unknown, min: number, max: number, label: string): asserts value is number {
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) throw new Error(`Invalid ${label}`);
}
function freezeValid(value: FinalFreeze | undefined): asserts value is FinalFreeze {
  if (!value || typeof value !== 'object' || !/^[a-f0-9]{40}$/.test(value.candidateCommit)) throw new Error('Final runs require a candidate commit and frozen hashes');
  const keys = ['candidateCommit', 'configurationSha256', 'executionSha256', 'scenarioSha256', 'materialsSha256', 'verifierSha256'];
  if (Object.keys(value).some(key => !keys.includes(key)) || keys.slice(1).some(key => !/^[a-f0-9]{64}$/.test(value[key as keyof FinalFreeze]))) throw new Error('Final freeze requires all execution hashes');
}
function charged(attempt: BudgetReservation): number {
  return attempt.status === 'settled' ? attempt.modelCalls! : attempt.maxCalls;
}
function available(state: BudgetState, phase: LivePhase): number {
  const spent = state.attempts.reduce((sum, a) => sum + charged(a), 0);
  const phaseSpent = state.attempts.filter(a => a.phase === phase).reduce((sum, a) => sum + charged(a), 0);
  return Math.max(0, Math.min(LIVE_BUDGET.total - spent, LIVE_BUDGET[phase] - phaseSpent));
}
function sameFreeze(a: FinalFreeze, b: FinalFreeze): boolean {
  return Object.keys(a).every(key => a[key as keyof FinalFreeze] === b[key as keyof FinalFreeze]);
}
function validate(state: BudgetState, instanceId: string): void {
  if (!state || state.schemaVersion !== 1 || state.goalId !== GOAL_ID || state.instanceId !== instanceId ||
      !state.caps || Object.keys(state.caps).length !== Object.keys(LIVE_BUDGET).length ||
      Object.entries(LIVE_BUDGET).some(([key, value]) => state.caps[key as keyof typeof LIVE_BUDGET] !== value) || !Array.isArray(state.attempts)) {
    throw new Error('Wrong or modified live budget ledger');
  }
  const seen = new Set<string>();
  for (const a of state.attempts) {
    if (!a || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(a.attemptId) || seen.has(a.attemptId) || !['probe', 'dev', 'final'].includes(a.phase) ||
        !['reserved', 'settled', 'unknown'].includes(a.status) || typeof a.reservedAt !== 'string') throw new Error('Invalid budget attempt history');
    seen.add(a.attemptId); integer(a.maxCalls, 1, LIVE_BUDGET.perRun, 'reserved calls');
    if (a.phase === 'probe' && a.caseId !== undefined || a.phase === 'dev' && a.caseId !== 'dev' || a.phase === 'final' && !['final-a', 'final-b'].includes(a.caseId ?? '')) throw new Error('Budget phase and case do not match');
    if (a.phase === 'final') freezeValid(a.freeze);
    else if (a.freeze !== undefined) throw new Error('Only final runs have a final freeze');
    if (a.status === 'settled') {
      integer(a.modelCalls, 0, a.maxCalls, 'settled calls');
      if (a.usageComplete !== true) throw new Error('Only complete usage can release a reservation');
    } else if (a.status === 'unknown') {
      integer(a.modelCalls, 0, a.maxCalls, 'observed incomplete calls');
      if (a.usageComplete !== false || a.passed === true) throw new Error('Unknown usage cannot pass');
    } else if (a.modelCalls !== undefined || a.usageComplete !== undefined || a.passed !== undefined || a.settledAt !== undefined) {
      throw new Error('Pending reservations cannot contain settlement fields');
    }
    if (a.passed !== undefined && typeof a.passed !== 'boolean') throw new Error('Invalid validation outcome');
  }
  if (state.attempts.filter(a => a.phase === 'dev').length > LIVE_BUDGET.devAttempts ||
      state.attempts.reduce((sum, a) => sum + charged(a), 0) > LIVE_BUDGET.total ||
      (['probe', 'dev', 'final'] as const).some(phase => state.attempts.filter(a => a.phase === phase).reduce((sum, a) => sum + charged(a), 0) > LIVE_BUDGET[phase])) throw new Error('Ledger exceeds the frozen live budget');
  const groups = new Map<string, FinalFreeze>();
  for (const a of state.attempts.filter(a => a.phase === 'final')) {
    const prior = groups.get(a.freeze!.candidateCommit);
    if (prior && !sameFreeze(prior, a.freeze!)) throw new Error('Final candidate has inconsistent frozen execution inputs');
    groups.set(a.freeze!.candidateCommit, a.freeze!);
  }
}

/** Durable admission control, not a provider billing meter. Pending/unknown calls stay fully charged. */
export class LiveBudgetLedger {
  readonly file: string;
  private readonly marker: string;
  private readonly lock: string;
  constructor(file: string) {
    this.file = resolve(file); this.marker = this.file + '.identity'; this.lock = this.file + '.lock';
    assertArtifactPathNoLinks(dirname(this.file)); mkdirSync(dirname(this.file), { recursive: true });
    this.transaction(state => state, true);
  }
  private transaction<T>(act: (state: BudgetState) => T, initialize = false): T {
    for (const path of [this.file, this.marker, this.lock]) assertArtifactPathNoLinks(path);
    const fd = openSync(this.lock, 'wx', 0o600);
    try {
      let identity: { goalId: string; instanceId: string };
      if (!existsSync(this.marker)) {
        if (!initialize || existsSync(this.file)) throw new Error('Budget ledger identity missing; automatic reset refused');
        identity = { goalId: GOAL_ID, instanceId: randomUUID() };
        writeFileSync(this.marker, JSON.stringify(identity) + '\n', { flag: 'wx', mode: 0o600 });
        const state: BudgetState = { schemaVersion: 1, goalId: GOAL_ID, instanceId: identity.instanceId, caps: LIVE_BUDGET, attempts: [] };
        this.persist(state);
      } else identity = JSON.parse(readFileSync(this.marker, 'utf8')) as typeof identity;
      if (!identity || identity.goalId !== GOAL_ID || typeof identity.instanceId !== 'string' || !existsSync(this.file)) throw new Error('Budget ledger missing or belongs to another goal; automatic reset refused');
      const state = JSON.parse(readFileSync(this.file, 'utf8')) as BudgetState;
      validate(state, identity.instanceId);
      const result = act(state);
      validate(state, identity.instanceId); this.persist(state);
      return structuredClone(result);
    } finally { closeSync(fd); unlinkSync(this.lock); }
  }
  private persist(state: BudgetState): void {
    const temporary = this.file + '.' + randomUUID() + '.tmp';
    const fd = openSync(temporary, 'wx', 0o600);
    try { writeFileSync(fd, JSON.stringify(state, null, 2) + '\n', 'utf8'); fsyncSync(fd); }
    finally { closeSync(fd); }
    renameSync(temporary, this.file);
  }
  snapshot(): BudgetState { return this.transaction(state => state); }
  available(phase: LivePhase): number {
    if (!['probe', 'dev', 'final'].includes(phase)) throw new Error('Invalid budget phase');
    return this.transaction(state => available(state, phase));
  }
  reserve(input: ReservationInput): BudgetReservation {
    return this.transaction(state => {
      if (state.attempts.some(a => a.attemptId === input.attemptId)) throw new Error('Attempt ID already exists; never overwrite a prior attempt');
      integer(input.maxCalls, 1, LIVE_BUDGET.perRun, 'run call cap');
      if (!['probe', 'dev', 'final'].includes(input.phase)) throw new Error('Invalid budget phase');
      if (input.phase === 'dev' && state.attempts.filter(a => a.phase === 'dev').length >= LIVE_BUDGET.devAttempts) throw new Error('Two real development attempts already reserved');
      if (input.maxCalls > available(state, input.phase)) throw new Error('Insufficient remaining phase/global live budget');
      const reservation: BudgetReservation = { ...structuredClone(input), reservedAt: new Date().toISOString(), status: 'reserved' };
      state.attempts.push(reservation);
      return reservation;
    });
  }
  settle(attemptId: string, outcome: Settlement): BudgetReservation {
    return this.transaction(state => {
      const a = state.attempts.find(attempt => attempt.attemptId === attemptId);
      if (!a || a.status !== 'reserved') throw new Error('Attempt missing or already settled');
      integer(outcome.modelCalls, 0, a.maxCalls, 'actual calls');
      if (typeof outcome.usageComplete !== 'boolean') throw new Error('Usage completeness required');
      a.status = outcome.usageComplete ? 'settled' : 'unknown';
      a.modelCalls = outcome.modelCalls; a.usageComplete = outcome.usageComplete;
      a.passed = outcome.usageComplete && outcome.passed === true;
      if (outcome.runDirectory !== undefined) a.runDirectory = outcome.runDirectory;
      a.settledAt = new Date().toISOString();
      return a;
    });
  }
}
