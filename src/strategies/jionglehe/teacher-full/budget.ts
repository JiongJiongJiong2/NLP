import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';

export const TEACHER_FULL_AUTHORIZATION_REF = 'user-goal-teacher-full: 新增1024；完整原版Mid_Test三场景六任务；保留旧账本';
export const TEACHER_FULL_BUDGET = 1024;
export const RECOVERY_SUITE_AUTHORIZATION_REF = 'user-authorized-recovery-suite-384-one-shot';
export const RECOVERY_SUITE_GOAL_ID = 'jionglehe-teacher-full-recovery-suite-384';
export const RECOVERY_SUITE_STATE = '.cache/jionglehe-teacher-full-recovery-suite-384';
export const TARGETED_SUITE_AUTHORIZATION_REF = 'user-authorized-targeted-suite-384-one-shot';
export const TARGETED_SUITE_GOAL_ID = 'jionglehe-teacher-full-targeted-suite-384';
export const TARGETED_SUITE_STATE = '.cache/jionglehe-teacher-full-targeted-suite-384';
export const ORDER_HANDOFF_SUITE_AUTHORIZATION_REF = 'user-authorized-order-handoff-suite-384-one-shot';
export const ORDER_HANDOFF_SUITE_GOAL_ID = 'jionglehe-teacher-full-order-handoff-suite-384';
export const ORDER_HANDOFF_SUITE_STATE = '.cache/jionglehe-teacher-full-order-handoff-suite-384';
type BudgetProfile = boolean | 'targeted' | 'order-handoff';
export type TeacherScenario = 'software' | 'newsroom' | 'fund';
export type TeacherPhase = 'probe' | 'dev' | 'final';
export type FinalScenarioCalls = Record<TeacherScenario, number>;
export interface TeacherFullFreeze {
  candidateCommit: string;
  executionSha256: string;
  configurationSha256: string;
  taskPackSha256: string;
  modelConfigurationSha256: string;
  acceptanceSha256: string;
  [key: string]: string;
}
export interface TeacherFullAttempt {
  attemptId: string;
  phase: TeacherPhase;
  scenarioId?: TeacherScenario;
  maxCalls: number;
  suiteId?: string;
  freeze?: TeacherFullFreeze;
  status: 'reserved' | 'settled' | 'unknown';
  reservedAt: string;
  modelCalls?: number;
  usageComplete?: boolean;
  passed?: boolean;
  runDirectory?: string;
  settledAt?: string;
}
interface FinalSuite {
  suiteId: string;
  freeze: TeacherFullFreeze;
  scenarioCalls: FinalScenarioCalls;
  state: 'active' | 'closed';
  startedAt: string;
  closedAt?: string;
  closeReason?: string;
}
export interface TeacherFullBudgetState {
  schemaVersion: 1;
  goalId: string;
  instanceId: string;
  authorization: { source: string; at: string };
  totalLimit: number;
  finalScenarioCalls: FinalScenarioCalls;
  reservationChanges: { previous: FinalScenarioCalls; next: FinalScenarioCalls; reason: string; at: string }[];
  suites: FinalSuite[];
  attempts: TeacherFullAttempt[];
}
type Reservation = Pick<TeacherFullAttempt, 'attemptId' | 'phase' | 'scenarioId' | 'maxCalls' | 'suiteId' | 'freeze'>;
interface Settlement { modelCalls: number; usageComplete: boolean; passed?: boolean; runDirectory?: string }
interface Identity { goalId: string; instanceId: string; stateSha256: string }
const goalId = 'jionglehe-teacher-full-1024' as const;
const defaults: FinalScenarioCalls = { software: 128, newsroom: 128, fund: 128 };
const scenarios: TeacherScenario[] = ['software', 'newsroom', 'fund'];
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const encode = (v: unknown) => JSON.stringify(v, null, 2) + '\n';
function canonical(value: unknown): unknown {
  if(Array.isArray(value))return value.map(canonical);
  if(value && typeof value==='object')return Object.fromEntries(Object.entries(value).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,canonical(item)]));
  return value;
}
const equal = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const now = () => new Date().toISOString();
const identifier = (s: unknown): s is string => typeof s === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(s);
const date = (s: unknown) => typeof s === 'string' && Number.isFinite(Date.parse(s));
function integer(n: unknown, min: number, max: number): asserts n is number {
  if (!Number.isSafeInteger(n) || (n as number) < min || (n as number) > max) throw new Error('Invalid teacher-full call count');
}
function callsValid(calls: FinalScenarioCalls) {
  if (!calls || Object.keys(calls).length !== 3 || Object.keys(calls).some(k => !scenarios.includes(k as TeacherScenario))) throw new Error('Final reservation needs all three scenarios');
  scenarios.forEach(s => integer(calls[s], 1, TEACHER_FULL_BUDGET));
  if (sum(calls) > TEACHER_FULL_BUDGET) throw new Error('Final reservation exceeds total authorization');
}
const sum = (calls: FinalScenarioCalls) => scenarios.reduce((n, s) => n + calls[s], 0);
function freezeValid(freeze: TeacherFullFreeze | undefined): asserts freeze is TeacherFullFreeze {
  const required = ['executionSha256', 'configurationSha256', 'taskPackSha256', 'modelConfigurationSha256', 'acceptanceSha256'];
  if (!freeze || !/^[a-f0-9]{40}$/.test(freeze.candidateCommit) || required.some(k => !(k in freeze))
      || Object.entries(freeze).some(([k,v]) => k !== 'candidateCommit' && !/^[a-f0-9]{64}$/.test(v))) throw new Error('Complete immutable final-suite freeze required');
}
const charge = (attempt: TeacherFullAttempt) => attempt.status === 'settled' ? attempt.modelCalls! : attempt.maxCalls;
const remaining = (state: TeacherFullBudgetState) => state.totalLimit - state.attempts.reduce((n,a) => n + charge(a), 0);
function scenarioRemaining(state: TeacherFullBudgetState, suite: FinalSuite, scenario: TeacherScenario) {
  return suite.scenarioCalls[scenario] - state.attempts.filter(a => a.suiteId === suite.suiteId && a.scenarioId === scenario).reduce((n,a) => n + charge(a), 0);
}
function activeReservation(state: TeacherFullBudgetState) {
  return state.suites.filter(s => s.state === 'active').reduce((n,s) => n + scenarios.reduce((m,id) => m + scenarioRemaining(state,s,id), 0), 0);
}
function validate(state: TeacherFullBudgetState, identity: Identity, recovery: BudgetProfile = false) {
  const expectedGoal = recovery === 'order-handoff' ? ORDER_HANDOFF_SUITE_GOAL_ID : recovery === 'targeted' ? TARGETED_SUITE_GOAL_ID : recovery ? RECOVERY_SUITE_GOAL_ID : goalId;
  const expectedLimit = recovery ? 384 : TEACHER_FULL_BUDGET;
  const expectedAuthorization = recovery === 'order-handoff' ? ORDER_HANDOFF_SUITE_AUTHORIZATION_REF : recovery === 'targeted' ? TARGETED_SUITE_AUTHORIZATION_REF : recovery ? RECOVERY_SUITE_AUTHORIZATION_REF : TEACHER_FULL_AUTHORIZATION_REF;
  if (!state || state.schemaVersion !== 1 || state.goalId !== expectedGoal || state.instanceId !== identity.instanceId
      || state.totalLimit !== expectedLimit || state.authorization?.source !== expectedAuthorization
      || !date(state.authorization?.at) || !Array.isArray(state.attempts) || !Array.isArray(state.suites)
      || !Array.isArray(state.reservationChanges)) throw new Error('Wrong or modified teacher-full budget');
  if (recovery) {
    if (state.reservationChanges.length || !equal(state.finalScenarioCalls, defaults)) {
      throw new Error('Recovery final reservations are fixed at 128 calls per scenario');
    }
    if (state.suites.length > 1 || state.suites.some(suite => !equal(suite.scenarioCalls, defaults))) {
      throw new Error('Recovery authorization permits exactly one fixed final suite');
    }
    if (state.attempts.some(attempt => attempt.phase !== 'final' || attempt.maxCalls !== 128)) {
      throw new Error('Recovery attempts must be final with a 128-call cap');
    }
    if (scenarios.some(id => state.attempts.filter(attempt => attempt.scenarioId === id).length > 1)) {
      throw new Error('Recovery authorization permits one attempt per scenario, including failures');
    }
  }
  callsValid(state.finalScenarioCalls);
  let previous = defaults;
  for (const change of state.reservationChanges) {
    callsValid(change.previous); callsValid(change.next);
    if (!equal(change.previous, previous) || !change.reason?.trim() || !date(change.at)) throw new Error('Final reservation history changed');
    previous = change.next;
  }
  if (!equal(previous, state.finalScenarioCalls)) throw new Error('Final reservation settings do not match audit history');
  const suiteIds = new Set<string>();
  for (const suite of state.suites) {
    if (!identifier(suite.suiteId) || suiteIds.has(suite.suiteId) || !date(suite.startedAt)
        || !['active','closed'].includes(suite.state)) throw new Error('Invalid final suite');
    suiteIds.add(suite.suiteId); callsValid(suite.scenarioCalls); freezeValid(suite.freeze);
    if (suite.state === 'closed' ? !date(suite.closedAt) || !suite.closeReason?.trim() : suite.closedAt !== undefined || suite.closeReason !== undefined) throw new Error('Invalid suite closure');
  }
  const attemptIds = new Set<string>();
  for (const attempt of state.attempts) {
    if (!identifier(attempt.attemptId) || attemptIds.has(attempt.attemptId) || !['dev','probe','final'].includes(attempt.phase)
        || !['reserved','settled','unknown'].includes(attempt.status) || !date(attempt.reservedAt)) throw new Error('Invalid or duplicate teacher-full attempt');
    attemptIds.add(attempt.attemptId); integer(attempt.maxCalls, 1, TEACHER_FULL_BUDGET);
    if (attempt.scenarioId !== undefined && !scenarios.includes(attempt.scenarioId)) throw new Error('Unknown teacher scenario');
    if (attempt.phase === 'final') {
      const suite = state.suites.find(s => s.suiteId === attempt.suiteId);
      if (!suite || !attempt.scenarioId || !equal(attempt.freeze, suite.freeze)) throw new Error('Final attempt changed its suite freeze');
    } else if (attempt.suiteId !== undefined || attempt.freeze !== undefined) throw new Error('Development does not belong to a frozen suite');
    if (attempt.status === 'reserved') {
      if (attempt.modelCalls !== undefined || attempt.usageComplete !== undefined || attempt.passed !== undefined || attempt.settledAt !== undefined) throw new Error('Reserved attempt has settlement metadata');
    } else {
      integer(attempt.modelCalls, 0, attempt.maxCalls);
      if (attempt.usageComplete !== (attempt.status === 'settled') || typeof attempt.passed !== 'boolean'
          || attempt.status === 'unknown' && attempt.passed || !date(attempt.settledAt)) throw new Error('Invalid usage settlement');
    }
  }
  if (remaining(state) < 0 || activeReservation(state) > remaining(state)
      || state.suites.some(s => scenarios.some(id => scenarioRemaining(state,s,id) < 0))) throw new Error('Teacher-full authorization exceeded');
}
function atomic(file: string, text: string) {
  const temporary = file + '.' + randomUUID() + '.tmp';
  const fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd,text,'utf8'); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(temporary,file); } finally { if (existsSync(temporary)) unlinkSync(temporary); }
}
function target(file: string) {
  const absolute = resolve(file);
  if (/\/jionglehe-v(?:21|22)\//i.test(absolute.replaceAll('\\','/'))) throw new Error('Prior ledgers are read-only for teacher-full');
  assertArtifactPathNoLinks(absolute); return absolute;
}
const lockWaitCell = new Int32Array(new SharedArrayBuffer(Int32Array.BYTES_PER_ELEMENT));
function acquireLock(file: string) {
  const deadline = performance.now() + 2000;
  for (;;) {
    try { return openSync(file, 'wx', 0o600); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const left = deadline - performance.now();
      if (left <= 0) throw new Error('Teacher-full budget lock remained busy after bounded retry; no lock was removed', { cause: error });
      // Transactions are synchronous; another process/thread can finish while this caller waits.
      Atomics.wait(lockWaitCell, 0, 0, Math.min(25, left));
    }
  }
}
/** One authorized goal budget. All failed attempts and each suite's costs stay in the same history. */
export class TeacherFullBudgetLedger {
  readonly file: string;
  constructor(file: string, readonly recovery: BudgetProfile = false) { this.file = target(file); this.transaction(() => undefined, false); }
  static initialize(file: string, source: string, recovery: BudgetProfile = false) {
    const authorization = recovery === 'order-handoff' ? ORDER_HANDOFF_SUITE_AUTHORIZATION_REF : recovery === 'targeted' ? TARGETED_SUITE_AUTHORIZATION_REF : recovery ? RECOVERY_SUITE_AUTHORIZATION_REF : TEACHER_FULL_AUTHORIZATION_REF;
    const selectedGoal = recovery === 'order-handoff' ? ORDER_HANDOFF_SUITE_GOAL_ID : recovery === 'targeted' ? TARGETED_SUITE_GOAL_ID : recovery ? RECOVERY_SUITE_GOAL_ID : goalId;
    if (source !== authorization) throw new Error('Explicit teacher-full authorization required');
    const absolute = target(file); mkdirSync(dirname(absolute), {recursive:true});
    const fd = acquireLock(absolute+'.lock');
    try {
      if (existsSync(absolute) || existsSync(absolute+'.identity')) throw new Error('Teacher-full ledger already exists; reset refused');
      const state: TeacherFullBudgetState = {schemaVersion:1,goalId:selectedGoal,instanceId:randomUUID(),
        authorization:{source:authorization,at:now()},totalLimit:recovery ? 384 : 1024,
        finalScenarioCalls:{...defaults},reservationChanges:[],suites:[],attempts:[]};
      const text = encode(state);
      atomic(absolute+'.identity',encode({goalId:selectedGoal,instanceId:state.instanceId,stateSha256:sha(text)}));
      atomic(absolute,text);
    } finally { closeSync(fd); unlinkSync(absolute+'.lock'); }
    return new TeacherFullBudgetLedger(absolute, recovery);
  }
  private transaction<T>(fn: (state:TeacherFullBudgetState)=>T, mutate:boolean):T {
    const marker=this.file+'.identity';
    assertArtifactPathNoLinks(marker);
    if (!existsSync(this.file) || !existsSync(marker)) throw new Error('Teacher-full ledger missing; explicit initialization required');
    const fd=acquireLock(this.file+'.lock');
    try {
      const text=readFileSync(this.file,'utf8'); const identity=JSON.parse(readFileSync(marker,'utf8')) as Identity;
      if (identity.goalId!==(this.recovery === 'order-handoff' ? ORDER_HANDOFF_SUITE_GOAL_ID : this.recovery === 'targeted' ? TARGETED_SUITE_GOAL_ID : this.recovery ? RECOVERY_SUITE_GOAL_ID : goalId) || identity.stateSha256!==sha(text)) throw new Error('Teacher-full budget identity mismatch; no automatic refund');
      const state=JSON.parse(text) as TeacherFullBudgetState; validate(state,identity,this.recovery);
      const result=fn(state); validate(state,identity,this.recovery);
      if(mutate){const next=encode(state);atomic(this.file,next);atomic(marker,encode({...identity,stateSha256:sha(next)}));}
      return structuredClone(result);
    } finally {closeSync(fd);unlinkSync(this.file+'.lock');}
  }
  private settled(state:TeacherFullBudgetState) {
    if(state.attempts.some(a=>a.status!=='settled')) throw new Error('Pending or unknown usage blocks further budget admission');
  }
  private admit(state:TeacherFullBudgetState,input:Reservation) {
    if(state.attempts.some(attempt=>attempt.status==='unknown')) throw new Error('Pending or unknown usage blocks further budget admission');
    const pending=state.attempts.filter(attempt=>attempt.status==='reserved');
    if(pending.length && (input.phase==='probe'||!input.scenarioId
      ||pending.some(attempt=>attempt.phase==='probe'||!attempt.scenarioId||attempt.scenarioId===input.scenarioId))) {
      throw new Error('Pending probe, unspecified scenario or duplicate scenario blocks overlapping budget admission');
    }
  }
  snapshot(){return this.transaction(state=>state,false);}
  remaining(){return this.transaction(remaining,false);}
  /** Development and probes always leave one currently configured full final suite. */
  available(phase:TeacherPhase){
    if(!['dev','probe','final'].includes(phase))throw new Error('Unknown budget phase');
    return this.transaction(state=>Math.max(0,remaining(state)-(phase==='final'?activeReservation(state):Math.max(sum(state.finalScenarioCalls),activeReservation(state)))),false);
  }
  configureFinalReservation(scenarioCalls:FinalScenarioCalls, reason:string){
    callsValid(scenarioCalls);
    if(!reason?.trim()||reason.length>2000)throw new Error('A bounded reservation-change reason is required');
    return this.transaction(state=>{
      this.settled(state);
      if(state.suites.some(s=>s.state==='active'))throw new Error('Close active suites before changing the final reservation');
      if(sum(scenarioCalls)>remaining(state))throw new Error('Insufficient remaining authorization for a complete final suite');
      state.reservationChanges.push({previous:{...state.finalScenarioCalls},next:{...scenarioCalls},reason,at:now()});
      state.finalScenarioCalls={...scenarioCalls};return state.finalScenarioCalls;
    },true);
  }
  beginFinalSuite(input:{suiteId:string;freeze:TeacherFullFreeze}){
    if(!identifier(input.suiteId))throw new Error('A unique safe suiteId is required');freezeValid(input.freeze);
    return this.transaction(state=>{
      this.settled(state);
      if(state.suites.some(s=>s.suiteId===input.suiteId))throw new Error('Final suite already exists');
      if(sum(state.finalScenarioCalls)>remaining(state)-activeReservation(state))throw new Error('Cannot reserve a complete final suite');
      const suite:FinalSuite={suiteId:input.suiteId,freeze:structuredClone(input.freeze),scenarioCalls:{...state.finalScenarioCalls},state:'active',startedAt:now()};
      state.suites.push(suite);return suite;
    },true);
  }
  suiteAvailable(suiteId:string,scenarioId:TeacherScenario){
    return this.transaction(state=>{
      const suite=state.suites.find(s=>s.suiteId===suiteId);
      if(!suite||suite.state!=='active'||!scenarios.includes(scenarioId))throw new Error('Unknown active suite/scenario');
      return scenarioRemaining(state,suite,scenarioId);
    },false);
  }
  closeFinalSuite(suiteId:string,reason:string){
    if(!reason?.trim()||reason.length>2000)throw new Error('Suite closure reason required');
    return this.transaction(state=>{
      this.settled(state);const suite=state.suites.find(s=>s.suiteId===suiteId);
      if(!suite||suite.state!=='active')throw new Error('Active final suite missing');
      suite.state='closed';suite.closeReason=reason;suite.closedAt=now();return suite;
    },true);
  }
  reserve(input:Reservation){
    return this.transaction(state=>{
      if(!identifier(input.attemptId)||state.attempts.some(attempt=>attempt.attemptId===input.attemptId))throw new Error('A unique safe attemptId is required');
      if(!['dev','probe','final'].includes(input.phase))throw new Error('Unknown budget phase');
      if(input.scenarioId!==undefined&&!scenarios.includes(input.scenarioId))throw new Error('Unknown teacher scenario');
      this.admit(state,input);integer(input.maxCalls,1,TEACHER_FULL_BUDGET);
      if(input.phase==='final'){
        const suite=state.suites.find(s=>s.suiteId===input.suiteId);
        if(!suite||suite.state!=='active'||!input.scenarioId||!equal(input.freeze,suite.freeze))throw new Error('Final run requires its active immutable suite freeze');
        if(input.maxCalls>scenarioRemaining(state,suite,input.scenarioId))throw new Error('Final scenario reservation exhausted');
      }else if(input.maxCalls>remaining(state)-Math.max(sum(state.finalScenarioCalls),activeReservation(state)))throw new Error('Development must preserve complete final-suite resources');
      const attempt:TeacherFullAttempt={...structuredClone(input),reservedAt:now(),status:'reserved'};
      state.attempts.push(attempt);return attempt;
    },true);
  }
  settle(attemptId:string,outcome:Settlement){
    return this.transaction(state=>{
      const attempt=state.attempts.find(a=>a.attemptId===attemptId);
      if(!attempt||attempt.status!=='reserved')throw new Error('Attempt missing or already settled');
      integer(outcome.modelCalls,0,attempt.maxCalls);
      if(typeof outcome.usageComplete!=='boolean')throw new Error('Usage completeness required');
      attempt.status=outcome.usageComplete?'settled':'unknown';attempt.modelCalls=outcome.modelCalls;
      attempt.usageComplete=outcome.usageComplete;attempt.passed=outcome.usageComplete&&outcome.passed===true;
      attempt.settledAt=now();if(outcome.runDirectory!==undefined)attempt.runDirectory=outcome.runDirectory;return attempt;
    },true);
  }
}
