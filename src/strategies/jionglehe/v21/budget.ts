import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import type { ValidationCase } from './contracts.js';

export type LivePhase = 'probe' | 'dev' | 'final';
export interface BudgetCaps { total: number; probe: number; dev: number; final: number; perRun: number; devAttempts: number }
export const LIVE_BUDGET: Readonly<BudgetCaps> = Object.freeze({ total: 256, probe: 4, dev: 124, final: 128, perRun: 64, devAttempts: 2 });
export const FINAL_EXTENSION_AUTHORIZATION_REF = 'user-2026-11-16: 授权调整：最终164，两次各32；总256不变';
export const FINAL_CONTINUATION_AUTHORIZATION_REF = 'user-2026-11-16: 继续最终196，最后两次各32；总256不变';
const EXTENDED_CAPS: Readonly<BudgetCaps> = Object.freeze({ ...LIVE_BUDGET, final: 164 });
const CONTINUED_CAPS: Readonly<BudgetCaps> = Object.freeze({ ...LIVE_BUDGET, final: 196 });
const EXTENSION_LIMITS = Object.freeze({ additionalFinalAttempts: 2, perAttemptMaxCalls: 32 });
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
  schemaVersion: 1; goalId: typeof GOAL_ID; instanceId: string; caps: Readonly<BudgetCaps>; attempts: BudgetReservation[];
  finalExtension?: FinalBudgetExtension;
  finalContinuation?: FinalBudgetContinuation;
}
export interface FinalBudgetExtension {
  schemaVersion: 1;
  kind: 'user-authorized-final-164';
  sourceAuthorization: typeof FINAL_EXTENSION_AUTHORIZATION_REF;
  authorizedAt: string;
  previousCaps: Readonly<BudgetCaps>;
  targetCaps: Readonly<BudgetCaps>;
  limits: typeof EXTENSION_LIMITS;
  previousLedgerJson: string;
  previousLedgerSha256: string;
  previousAttemptsSha256: string;
  previousAttemptCount: number;
}
export type FinalBudgetContinuation = Omit<FinalBudgetExtension, 'kind' | 'sourceAuthorization'> & {
  kind: 'user-authorized-final-196';
  sourceAuthorization: typeof FINAL_CONTINUATION_AUTHORIZATION_REF;
};
type ReservationInput = Pick<BudgetReservation, 'attemptId' | 'phase' | 'caseId' | 'maxCalls' | 'freeze'>;
type Settlement = { modelCalls: number; usageComplete: boolean; passed?: boolean; runDirectory?: string };
interface BudgetIdentity { goalId: string; instanceId: string; finalExtensionSha256?: string; finalContinuationSha256?: string }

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
  return Math.max(0, Math.min(state.caps.total - spent, state.caps[phase] - phaseSpent));
}
const digest = (text: string) => createHash('sha256').update(text, 'utf8').digest('hex');
function atomicJson(file: string, value: unknown): void {
  const temporary = file + '.' + randomUUID() + '.tmp';
  const fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(value, null, 2) + '\n', 'utf8'); fsyncSync(fd); }
  finally { closeSync(fd); }
  renameSync(temporary, file);
}
function equalCaps(actual: Readonly<BudgetCaps>, expected: Readonly<BudgetCaps>): boolean {
  return actual && Object.keys(actual).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => actual[key as keyof BudgetCaps] === value);
}
function validateExtension(state: BudgetState, instanceId: string, continuationValidated = false): void {
  const extension = state.finalExtension;
  const keys = ['schemaVersion', 'kind', 'sourceAuthorization', 'authorizedAt', 'previousCaps', 'targetCaps', 'limits',
    'previousLedgerJson', 'previousLedgerSha256', 'previousAttemptsSha256', 'previousAttemptCount'];
  if (!extension || Object.keys(extension).length !== keys.length || Object.keys(extension).some(key => !keys.includes(key)) ||
      extension.schemaVersion !== 1 || extension.kind !== 'user-authorized-final-164' || extension.sourceAuthorization !== FINAL_EXTENSION_AUTHORIZATION_REF ||
      typeof extension.authorizedAt !== 'string' || !Number.isFinite(Date.parse(extension.authorizedAt)) ||
      !equalCaps(extension.previousCaps, LIVE_BUDGET) || !equalCaps(extension.targetCaps, EXTENDED_CAPS) ||
      !extension.limits || Object.keys(extension.limits).length !== 2 ||
      extension.limits.additionalFinalAttempts !== 2 || extension.limits.perAttemptMaxCalls !== 32 ||
      typeof extension.previousLedgerJson !== 'string' || digest(extension.previousLedgerJson) !== extension.previousLedgerSha256) {
    throw new Error('Invalid or modified final-budget authorization metadata');
  }
  let previous: BudgetState;
  try { previous = JSON.parse(extension.previousLedgerJson) as BudgetState; }
  catch { throw new Error('Invalid pre-migration ledger evidence'); }
  if (!previous || previous.finalExtension !== undefined) throw new Error('Repeated or nested budget migration refused');
  validate(previous, instanceId);
  if (previous.attempts.some(a => a.status === 'reserved') ||
      extension.previousAttemptCount !== previous.attempts.length ||
      digest(JSON.stringify(previous.attempts)) !== extension.previousAttemptsSha256 ||
      digest(JSON.stringify(state.attempts.slice(0, previous.attempts.length))) !== extension.previousAttemptsSha256) {
    throw new Error('Pre-migration attempt history changed');
  }
  const addedFinals = state.attempts.slice(previous.attempts.length).filter(a => a.phase === 'final');
  if (addedFinals.length > (continuationValidated ? 3 : EXTENSION_LIMITS.additionalFinalAttempts) || addedFinals.some(a => a.maxCalls > EXTENSION_LIMITS.perAttemptMaxCalls)) {
    throw new Error(continuationValidated ? 'Authorized continuation allows at most three post-base final attempts of at most32 calls'
      : 'Authorized final extension allows at most two additional attempts of at most32 calls');
  }
}
function validateContinuation(state: BudgetState, instanceId: string): void {
  const continuation = state.finalContinuation;
  const keys = ['schemaVersion', 'kind', 'sourceAuthorization', 'authorizedAt', 'previousCaps', 'targetCaps', 'limits',
    'previousLedgerJson', 'previousLedgerSha256', 'previousAttemptsSha256', 'previousAttemptCount'];
  if (!state.finalExtension || !continuation || Object.keys(continuation).length !== keys.length || Object.keys(continuation).some(key => !keys.includes(key)) ||
      continuation.schemaVersion !== 1 || continuation.kind !== 'user-authorized-final-196' || continuation.sourceAuthorization !== FINAL_CONTINUATION_AUTHORIZATION_REF ||
      typeof continuation.authorizedAt !== 'string' || !Number.isFinite(Date.parse(continuation.authorizedAt)) ||
      !equalCaps(continuation.previousCaps, EXTENDED_CAPS) || !equalCaps(continuation.targetCaps, CONTINUED_CAPS) ||
      !continuation.limits || Object.keys(continuation.limits).length !== 2 ||
      continuation.limits.additionalFinalAttempts !== 2 || continuation.limits.perAttemptMaxCalls !== 32 ||
      typeof continuation.previousLedgerJson !== 'string' || digest(continuation.previousLedgerJson) !== continuation.previousLedgerSha256) {
    throw new Error('Invalid or modified final-continuation authorization metadata');
  }
  let previous: BudgetState;
  try { previous = JSON.parse(continuation.previousLedgerJson) as BudgetState; }
  catch { throw new Error('Invalid pre-continuation ledger evidence'); }
  if (!previous?.finalExtension || previous.finalContinuation !== undefined) throw new Error('Repeated or nested budget continuation refused');
  validate(previous, instanceId);
  const previousPostBase = previous.attempts.slice(previous.finalExtension.previousAttemptCount).filter(a => a.phase === 'final');
  if (previousPostBase.length !== 1 || previous.attempts.some(a => a.status === 'reserved') ||
      JSON.stringify(state.finalExtension) !== JSON.stringify(previous.finalExtension) ||
      continuation.previousAttemptCount !== previous.attempts.length ||
      digest(JSON.stringify(previous.attempts)) !== continuation.previousAttemptsSha256 ||
      digest(JSON.stringify(state.attempts.slice(0, previous.attempts.length))) !== continuation.previousAttemptsSha256) {
    throw new Error('Pre-continuation history or original authorization changed');
  }
  const addedFinals = state.attempts.slice(previous.attempts.length).filter(a => a.phase === 'final');
  if (addedFinals.length > 2 || addedFinals.some(a => a.maxCalls > 32)) throw new Error('Authorized final continuation allows at most two new final attempts of at most32 calls');
}
function sameFreeze(a: FinalFreeze, b: FinalFreeze): boolean {
  return Object.keys(a).every(key => a[key as keyof FinalFreeze] === b[key as keyof FinalFreeze]);
}
function validate(state: BudgetState, instanceId: string): void {
  if (!state || state.schemaVersion !== 1 || state.goalId !== GOAL_ID || state.instanceId !== instanceId ||
      Object.keys(state).some(key => !['schemaVersion', 'goalId', 'instanceId', 'caps', 'attempts', 'finalExtension', 'finalContinuation'].includes(key)) ||
      !equalCaps(state.caps, state.finalContinuation !== undefined ? CONTINUED_CAPS : state.finalExtension === undefined ? LIVE_BUDGET : EXTENDED_CAPS) || !Array.isArray(state.attempts)) {
    throw new Error('Wrong or modified live budget ledger');
  }
  const seen = new Set<string>();
  for (const a of state.attempts) {
    if (!a || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(a.attemptId) || seen.has(a.attemptId) || !['probe', 'dev', 'final'].includes(a.phase) ||
        Object.keys(a).some(key => !['attemptId', 'phase', 'caseId', 'maxCalls', 'freeze', 'reservedAt', 'status', 'modelCalls', 'usageComplete', 'passed', 'runDirectory', 'settledAt'].includes(key)) ||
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
      state.attempts.reduce((sum, a) => sum + charged(a), 0) > state.caps.total ||
      (['probe', 'dev', 'final'] as const).some(phase => state.attempts.filter(a => a.phase === phase).reduce((sum, a) => sum + charged(a), 0) > state.caps[phase])) throw new Error('Ledger exceeds the frozen live budget');
  const groups = new Map<string, FinalFreeze>();
  for (const a of state.attempts.filter(a => a.phase === 'final')) {
    const prior = groups.get(a.freeze!.candidateCommit);
    if (prior && !sameFreeze(prior, a.freeze!)) throw new Error('Final candidate has inconsistent frozen execution inputs');
    groups.set(a.freeze!.candidateCommit, a.freeze!);
  }
  if (state.finalContinuation !== undefined) validateContinuation(state, instanceId);
  if (state.finalExtension !== undefined) validateExtension(state, instanceId, state.finalContinuation !== undefined);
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
  private transaction<T>(act: (state: BudgetState, originalJson: string) => T, initialize = false, authorization?: 'extension' | 'continuation'): T {
    for (const path of [this.file, this.marker, this.lock]) assertArtifactPathNoLinks(path);
    const fd = openSync(this.lock, 'wx', 0o600);
    try {
      let identity: BudgetIdentity;
      if (!existsSync(this.marker)) {
        if (!initialize || existsSync(this.file)) throw new Error('Budget ledger identity missing; automatic reset refused');
        identity = { goalId: GOAL_ID, instanceId: randomUUID() };
        writeFileSync(this.marker, JSON.stringify(identity) + '\n', { flag: 'wx', mode: 0o600 });
        const state: BudgetState = { schemaVersion: 1, goalId: GOAL_ID, instanceId: identity.instanceId, caps: LIVE_BUDGET, attempts: [] };
        this.persist(state);
      } else identity = JSON.parse(readFileSync(this.marker, 'utf8')) as typeof identity;
      if (!identity || identity.goalId !== GOAL_ID || typeof identity.instanceId !== 'string' ||
          Object.keys(identity).some(key => !['goalId', 'instanceId', 'finalExtensionSha256', 'finalContinuationSha256'].includes(key)) ||
          (identity.finalExtensionSha256 !== undefined && !/^[a-f0-9]{64}$/.test(identity.finalExtensionSha256)) ||
          (identity.finalContinuationSha256 !== undefined && !/^[a-f0-9]{64}$/.test(identity.finalContinuationSha256)) ||
          !existsSync(this.file)) throw new Error('Budget ledger missing or belongs to another goal; automatic reset refused');
      const originalJson = readFileSync(this.file, 'utf8');
      const state = JSON.parse(originalJson) as BudgetState;
      validate(state, identity.instanceId);
      const originalExtensionHash = state.finalExtension === undefined ? undefined : digest(JSON.stringify(state.finalExtension));
      if (identity.finalExtensionSha256 !== originalExtensionHash) throw new Error('Budget authorization does not match its durable identity anchor');
      const originalContinuationHash = state.finalContinuation === undefined ? undefined : digest(JSON.stringify(state.finalContinuation));
      if (identity.finalContinuationSha256 !== originalContinuationHash) throw new Error('Budget continuation does not match its durable identity anchor');
      const result = act(state, originalJson);
      validate(state, identity.instanceId);
      const extensionHash = state.finalExtension === undefined ? undefined : digest(JSON.stringify(state.finalExtension));
      const continuationHash = state.finalContinuation === undefined ? undefined : digest(JSON.stringify(state.finalContinuation));
      let updatedIdentity = identity;
      if (extensionHash !== originalExtensionHash) {
        if (authorization !== 'extension' || originalExtensionHash !== undefined || extensionHash === undefined || continuationHash !== undefined) throw new Error('Budget migration requires explicit one-time authorization');
        // Preserve the original identity; the added anchor makes removed/replayed migration metadata fail closed.
        // A crash before ledger persistence leaves a mismatch and refuses further admissions.
        updatedIdentity = { ...identity, finalExtensionSha256: extensionHash };
      }
      if (continuationHash !== originalContinuationHash) {
        if (authorization !== 'continuation' || originalContinuationHash !== undefined || continuationHash === undefined ||
            originalExtensionHash === undefined || extensionHash !== originalExtensionHash) throw new Error('Budget continuation requires explicit one-time authorization');
        updatedIdentity = { ...identity, finalContinuationSha256: continuationHash };
      }
      if (updatedIdentity !== identity) atomicJson(this.marker, updatedIdentity);
      this.persist(state);
      return structuredClone(result);
    } finally { closeSync(fd); unlinkSync(this.lock); }
  }
  private persist(state: BudgetState): void {
    atomicJson(this.file, state);
  }
  snapshot(): BudgetState { return this.transaction(state => state); }
  /** One explicit user-approved extension; it never resets history or the total256 ceiling. */
  authorizeFinalExtension(sourceAuthorization: string): BudgetState {
    return this.transaction((state, originalJson) => {
      if (sourceAuthorization !== FINAL_EXTENSION_AUTHORIZATION_REF) throw new Error('Explicit matching user authorization reference required');
      if (state.finalExtension !== undefined) throw new Error('Final-budget extension was already applied; repeated migration refused');
      if (state.attempts.some(a => a.status === 'reserved')) throw new Error('Settle or conservatively record pending attempts before migrating the budget');
      const extension: FinalBudgetExtension = {
        schemaVersion: 1, kind: 'user-authorized-final-164', sourceAuthorization,
        authorizedAt: new Date().toISOString(), previousCaps: structuredClone(state.caps), targetCaps: EXTENDED_CAPS,
        limits: EXTENSION_LIMITS, previousLedgerJson: originalJson, previousLedgerSha256: digest(originalJson),
        previousAttemptsSha256: digest(JSON.stringify(state.attempts)), previousAttemptCount: state.attempts.length,
      };
      state.finalExtension = extension; state.caps = EXTENDED_CAPS;
      return state;
    }, false, 'extension');
  }
  /** Separate user-approved continuation; the original extension and its anchor remain intact. */
  authorizeFinalContinuation(sourceAuthorization: string): BudgetState {
    return this.transaction((state, originalJson) => {
      if (sourceAuthorization !== FINAL_CONTINUATION_AUTHORIZATION_REF) throw new Error('Explicit matching final-continuation authorization reference required');
      if (!state.finalExtension) throw new Error('Final continuation requires the original explicit extension');
      if (state.finalContinuation !== undefined) throw new Error('Final continuation was already applied; repeated continuation refused');
      if (state.attempts.some(a => a.status === 'reserved')) throw new Error('Settle or conservatively record pending attempts before continuing the budget');
      if (state.attempts.slice(state.finalExtension.previousAttemptCount).filter(a => a.phase === 'final').length !== 1) {
        throw new Error('Final continuation requires exactly one retained post-base final attempt');
      }
      const continuation: FinalBudgetContinuation = {
        schemaVersion: 1, kind: 'user-authorized-final-196', sourceAuthorization,
        authorizedAt: new Date().toISOString(), previousCaps: structuredClone(state.caps), targetCaps: CONTINUED_CAPS,
        limits: EXTENSION_LIMITS, previousLedgerJson: originalJson, previousLedgerSha256: digest(originalJson),
        previousAttemptsSha256: digest(JSON.stringify(state.attempts)), previousAttemptCount: state.attempts.length,
      };
      state.finalContinuation = continuation; state.caps = CONTINUED_CAPS;
      return state;
    }, false, 'continuation');
  }
  available(phase: LivePhase): number {
    if (!['probe', 'dev', 'final'].includes(phase)) throw new Error('Invalid budget phase');
    return this.transaction(state => available(state, phase));
  }
  reserve(input: ReservationInput): BudgetReservation {
    return this.transaction(state => {
      if (state.attempts.some(a => a.attemptId === input.attemptId)) throw new Error('Attempt ID already exists; never overwrite a prior attempt');
      integer(input.maxCalls, 1, LIVE_BUDGET.perRun, 'run call cap');
      if (!['probe', 'dev', 'final'].includes(input.phase)) throw new Error('Invalid budget phase');
      if (state.finalExtension && input.phase === 'final') {
        const boundary = state.finalContinuation?.previousAttemptCount ?? state.finalExtension.previousAttemptCount;
        const additional = state.attempts.slice(boundary).filter(a => a.phase === 'final');
        if (input.maxCalls > 32 || additional.length >= 2) throw new Error(state.finalContinuation
          ? 'Authorized final continuation allows at most two new final attempts of at most32 calls'
          : 'Authorized final extension allows at most two additional attempts of at most32 calls');
      }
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
