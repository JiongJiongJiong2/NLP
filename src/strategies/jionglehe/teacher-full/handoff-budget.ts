import { createHash, randomUUID } from 'node:crypto';
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import type { TeacherFullAttempt, TeacherFullBudgetLedger } from './budget.js';
export const HANDOFF_DEVELOPMENT_AUTHORIZATION_REF = 'user-authorization: standalone QA handoff development allowance; additional 64 calls; preserve teacher-full 1024';
export const HANDOFF_DEVELOPMENT_BUDGET = 64;
export const HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF = 'user-authorization: one-time additional 48 DeepSeek calls after settled 64; fresh standalone QA handoff development only; never Mid_Test';
export const HANDOFF_VNEXT_48_AUTHORIZATION_REF = 'user-authorization: fresh full bounded QA vnext; separate additional 48 DeepSeek calls; preserve prior 12 and Mid_Test 170';
export const HANDOFF_WORK_CONTRACTS_64_AUTHORIZATION_REF = 'user-authorization: fresh full work-contracts release; separate fixed 64 DeepSeek calls; preserve prior allowances';
export const HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF = 'user-authorization: work-contracts one-time supplementary 48 after first fresh settled 48; combine prior remaining 16 for one final fresh full run capped at 64; cumulative 112; no recovery or further run';
export const HANDOFF_QA_PUBLICATION_TRIAL_AUTHORIZATION_REF = 'user-authorization: one fresh full QA publication trial; separate maximum 64 DeepSeek calls; one attempt only even if fewer calls used; no recovery retry or additional grant; preserve prior ledgers';
export const HANDOFF_QA_PUBLICATION_RETEST_AUTHORIZATION_REF = 'user-authorization: recharged one NEW independent full QA publication retest of d3cf9d3; maximum 64 DeepSeek calls; one attempt only; no recovery retry or additional grant; preserve publication trial 55/64 and original teacher 170';
export const HANDOFF_REPAIR_VALIDATION_SOURCE = 'user-authorization: maximum three future distinct repaired versions; one fresh attempt each capped at 64; stop after passed; independent prior ledgers';
export const HANDOFF_ONE_SHOT_PROFILES = {
  'qa-publication-trial': { source: HANDOFF_QA_PUBLICATION_TRIAL_AUTHORIZATION_REF },
  'qa-publication-retest': { source: HANDOFF_QA_PUBLICATION_RETEST_AUTHORIZATION_REF },
  'lead-review-trial': { source: 'purpose-profile: one independent final QA peer review trial; maximum 64 DeepSeek logical calls; one reservation; spending requires user authority' },
} as const;
export type HandoffOneShotSelection = keyof typeof HANDOFF_ONE_SHOT_PROFILES;
export function handoffOneShotProfile(selection: HandoffOneShotSelection) {
  return { mode: selection, goalId: `jionglehe-handoff-${selection}-64`, source: HANDOFF_ONE_SHOT_PROFILES[selection].source, initialLimit: 64 as const,
    statePath: `.cache/jionglehe-handoff-${selection}-64`, filename: `handoff-${selection}-64.json` };
}
function oneShotProfile(file: string) {
  return (Object.keys(HANDOFF_ONE_SHOT_PROFILES) as HandoffOneShotSelection[]).map(handoffOneShotProfile).find(p => p.filename === basename(file));
}
const goalId = 'jionglehe-handoff-development-64';
interface RecoveryAttempt extends TeacherFullAttempt { recoverySourceAttemptId?: string; deliveryQueued?: boolean; candidateVersion?: string; verificationPending?: boolean; sessionPassed?: boolean }
interface State { schemaVersion: 1; goalId: string; instanceId: string; authorization: { source: string }; totalLimit: 48 | 64 | 112 | 192; additionalGrant?: { source: string; calls: 48; grantedAt: string; priorCharged: 64 }; workContractsGrant?: { source: string; calls: 48; grantedAt: string; priorCharged: 48; priorRemaining: 16; firstAttemptId: string; finalAttemptLimit: 64 }; attempts: RecoveryAttempt[] }
function profile(file: string) {
  if (basename(file)==='handoff-repair-validation-192.json') return {mode:'repair-validation',goalId:'jionglehe-handoff-repair-validation-192',source:HANDOFF_REPAIR_VALIDATION_SOURCE,initialLimit:192 as const};
  const oneShot = oneShotProfile(file);
  if (oneShot) return oneShot;
  if (basename(file) === 'handoff-work-contracts-64.json') return { mode: 'work-contracts', goalId: 'jionglehe-handoff-work-contracts-64', source: HANDOFF_WORK_CONTRACTS_64_AUTHORIZATION_REF, initialLimit: 64 as const };
  if (basename(file) === 'handoff-vnext-48.json') return { mode: 'vnext', goalId: 'jionglehe-handoff-vnext-48', source: HANDOFF_VNEXT_48_AUTHORIZATION_REF, initialLimit: 48 as const };
  return { mode: 'development', goalId, source: HANDOFF_DEVELOPMENT_AUTHORIZATION_REF, initialLimit: 64 as const };
}
const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const encode = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const charge = (a: TeacherFullAttempt) => a.status === 'settled' ? a.modelCalls! : a.maxCalls;
function target(file: string) {
  const path = resolve(file);
  if (!oneShotProfile(path) && !['handoff-repair-validation-192.json', 'handoff-qa-publication-retest-64.json', 'handoff-qa-publication-trial-64.json', 'handoff-development-64.json', 'handoff-vnext-48.json', 'handoff-work-contracts-64.json'].includes(basename(path))) throw new Error('Independent allowance requires handoff-development-64.json');
  assertArtifactPathNoLinks(path); assertArtifactPathNoLinks(path+'.identity'); assertArtifactPathNoLinks(path+'.lock');
  return path;
}
function atomic(file: string, text: string) {
  const temporary = file+'.'+randomUUID()+'.tmp'; const fd = openSync(temporary,'wx',0o600);
  try { writeFileSync(fd,text); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(temporary,file); } finally { if(existsSync(temporary)) unlinkSync(temporary); }
}
export class HandoffDevelopmentBudgetLedger {
  readonly file: string;
  private get publicationTrial() { return Boolean(oneShotProfile(this.file)); }
  private get workContracts() { return basename(this.file) === 'handoff-work-contracts-64.json'; }
  private get vnext() { return basename(this.file) === 'handoff-vnext-48.json'; }
  private get repairValidation() { return basename(this.file)==='handoff-repair-validation-192.json'; }
  constructor(file: string, private readonly candidateVersion?: string) { this.file=target(file); this.snapshot(); }
  static initialize(file: string, source: string) {
    const settings = profile(file);
    if(source!==settings.source) throw new Error('Explicit independent allowance authorization required');
    const ledgerGoalId = settings.goalId;
    const path=target(file); mkdirSync(dirname(path),{recursive:true}); const fd=openSync(path+'.lock','wx',0o600);
    try {
      if(existsSync(path)||existsSync(path+'.identity'))throw new Error('Allowance exists; reset refused');
      const state: State={schemaVersion:1,goalId:ledgerGoalId,instanceId:randomUUID(),authorization:{source},totalLimit:settings.initialLimit,attempts:[]};
      const text=encode(state); atomic(path+'.identity',encode({goalId:ledgerGoalId,instanceId:state.instanceId,stateSha256:hash(text)})); atomic(path,text);
    } finally {closeSync(fd);unlinkSync(path+'.lock');}
    return new HandoffDevelopmentBudgetLedger(path);
  }
  private transaction<T>(fn:(s:State)=>T,mutate=false):T {
    const settings = profile(this.file);
    const ledgerGoalId = settings.goalId;
    target(this.file); const fd=openSync(this.file+'.lock','wx',0o600);
    try {
      const text=readFileSync(this.file,'utf8'); const identity=JSON.parse(readFileSync(this.file+'.identity','utf8'));
      const s=JSON.parse(text) as State;
      const validLimit = s.totalLimit === settings.initialLimit || !this.vnext && !this.publicationTrial && !this.repairValidation && s.totalLimit === 112;
      if(identity.stateSha256!==hash(text)||identity.goalId!==ledgerGoalId||identity.instanceId!==s.instanceId||s.goalId!==ledgerGoalId||s.schemaVersion!==1||!validLimit||s.authorization.source!==settings.source||!Array.isArray(s.attempts))throw new Error('Independent allowance identity mismatch; no refund');
      if (this.workContracts && s.totalLimit === 112) {
        const grant = s.workContractsGrant, first = s.attempts[0];
        if (s.additionalGrant || !grant || grant.source !== HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF || grant.calls !== 48
          || grant.priorCharged !== 48 || grant.priorRemaining !== 16 || grant.finalAttemptLimit !== 64 || !Number.isFinite(Date.parse(grant.grantedAt))
          || !first || first.attemptId !== grant.firstAttemptId || first.status !== 'settled' || first.usageComplete !== true || first.modelCalls !== 48
          || first.recoverySourceAttemptId || s.attempts.length > 2 || s.attempts.some(a => a.recoverySourceAttemptId || a.maxCalls > 64)) throw new Error('Invalid work-contracts additional allowance audit');
      } else {
        if (s.workContractsGrant !== undefined) throw new Error('Invalid work-contracts additional allowance audit');
        if (s.totalLimit === 112) {
          const grant = s.additionalGrant;
          if (!grant || grant.source !== HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF || grant.calls !== 48 || grant.priorCharged !== 64 || !Number.isFinite(Date.parse(grant.grantedAt))) throw new Error('Invalid additional allowance audit');
        } else if (s.additionalGrant !== undefined) throw new Error('Invalid additional allowance audit');
      }
      if (this.publicationTrial && (s.attempts.length > 1 || s.attempts.some(a => a.recoverySourceAttemptId || a.maxCalls > 64))) throw new Error('Invalid single QA publication trial profile');
      if(this.repairValidation && (s.attempts.length>3 || s.attempts.some(a=>a.recoverySourceAttemptId || a.maxCalls>64 || !/^[a-f0-9]{64}$/.test(a.candidateVersion ?? '')) || new Set(s.attempts.map(a=>a.candidateVersion)).size!==s.attempts.length || s.attempts.some((a,i)=>i<s.attempts.length-1 && (a.status!=='settled'||a.passed)))) throw new Error('Invalid bounded repair-validation history');
      const result=fn(s);
      if(s.attempts.reduce((n,a)=>n+charge(a),0)>s.totalLimit)throw new Error('Independent allowance exhausted');
      if(mutate){const next=encode(s);atomic(this.file,next);atomic(this.file+'.identity',encode({...identity,stateSha256:hash(next)}));}
      return structuredClone(result);
    }finally{closeSync(fd);unlinkSync(this.file+'.lock');}
  }
  /** Explicit, idempotent one-time grant; the original authorization and attempts remain intact. */
  authorizeAdditional48(source: string) {
    if(this.repairValidation) throw new Error('Repair validation has no additional grant');
    if (this.publicationTrial) throw new Error('QA publication trial has no additional grant');
    if (this.vnext) throw new Error('Vnext allowance has no additional grant');
    if (this.workContracts) {
      if (source !== HANDOFF_WORK_CONTRACTS_ADDITIONAL_48_AUTHORIZATION_REF) throw new Error('Explicit work-contracts supplementary 48-call authorization required');
      return this.transaction(s => {
        if (s.workContractsGrant) return s.workContractsGrant;
        const first = s.attempts[0];
        if (s.totalLimit !== 64 || s.attempts.length !== 1 || !first || first.status !== 'settled' || first.usageComplete !== true
          || first.modelCalls !== 48 || first.recoverySourceAttemptId) throw new Error('Work-contracts supplementary grant requires exactly one fresh settled 48-call attempt and 16 remaining');
        s.workContractsGrant = { source, calls: 48, grantedAt: new Date().toISOString(), priorCharged: 48, priorRemaining: 16, firstAttemptId: first.attemptId, finalAttemptLimit: 64 };
        s.totalLimit = 112;
        return s.workContractsGrant;
      }, true);
    }
    if (source !== HANDOFF_ADDITIONAL_48_AUTHORIZATION_REF) throw new Error('Explicit additional 48-call authorization required');
    return this.transaction(s => {
      if (s.additionalGrant) return s.additionalGrant;
      if (s.totalLimit !== 64 || s.attempts.some(a => a.status !== 'settled') || s.attempts.reduce((n,a) => n + charge(a), 0) !== 64) throw new Error('Additional grant requires all original 64 calls settled');
      s.additionalGrant = {source, calls:48, grantedAt:new Date().toISOString(), priorCharged:64};
      s.totalLimit = 112;
      return s.additionalGrant;
    }, true);
  }
  snapshot(){return this.transaction(s=>s);}
  remaining(){return this.transaction(s=>s.totalLimit-s.attempts.reduce((n,a)=>n+charge(a),0));}
  available(phase: string){if(phase!=='dev')throw new Error('Only handoff development authorized');return this.remaining();}
  reserve(input: Parameters<TeacherFullBudgetLedger['reserve']>[0] & {recoverySourceAttemptId?:string}):TeacherFullAttempt {
    return this.transaction(s=>{
      if(this.repairValidation && (s.attempts.length>=3 || s.attempts.some(a=>a.passed || a.verificationPending) || input.recoverySourceAttemptId || !/^[a-f0-9]{64}$/.test(this.candidateVersion ?? '') || s.attempts.some(a=>a.candidateVersion===this.candidateVersion))) throw new Error('Repair validation requires a new candidate, at most three attempts, and stops after success');
      if (this.publicationTrial && (s.attempts.length || input.recoverySourceAttemptId)) throw new Error('QA publication trial permits only one fresh full attempt');
      if(input.phase!=='dev'||input.scenarioId!=='software'||input.suiteId||input.freeze||!Number.isSafeInteger(input.maxCalls)||input.maxCalls<1||input.maxCalls>64||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(input.attemptId))throw new Error('Invalid independent handoff reservation');
      if(s.attempts.some(a=>a.attemptId===input.attemptId||a.status!=='settled'))throw new Error('Duplicate or unresolved attempt blocks admission');
      if (this.workContracts && input.recoverySourceAttemptId) throw new Error('Work-contracts allowance requires fresh full scenario');
      if (this.workContracts && s.workContractsGrant && s.attempts.length >= 2) throw new Error('Work-contracts supplementary allowance permits only one final fresh run');
      if (input.recoverySourceAttemptId) {
        const source = s.attempts.find(a=>a.attemptId===input.recoverySourceAttemptId);
        if (!source || source.status!=='settled' || !source.usageComplete || !source.runDirectory) throw new Error('Recovery source must be settled in this ledger');
        if (s.attempts.some(a=>a.recoverySourceAttemptId===input.recoverySourceAttemptId && (a.status!=='settled' || a.deliveryQueued!==false))) throw new Error('Prior recovery queued delivery or has unresolved delivery outcome');
      }
      const attempt:RecoveryAttempt={...input,...(this.repairValidation?{candidateVersion:this.candidateVersion}:{}),status:'reserved',reservedAt:new Date().toISOString()};s.attempts.push(attempt);return attempt;
    },true);
  }
  /** Finalize only this profile from saved four-role verification, after session state is written. */
  finalizeRepairVerification(id:string, verification:{boundedVerification:{overall:string}}) {
    if(!this.repairValidation) throw new Error('Only repair validation supports this gate');
    return this.transaction(s=>{
      const a=s.attempts.find(a=>a.attemptId===id);
      if(!a || a.status!=='settled') throw new Error('Settled repair attempt required');
      if(!a.verificationPending) return a;
      a.passed=a.sessionPassed===true && verification.boundedVerification.overall==='verified';
      a.verificationPending=false;
      return a;
    },true);
  }
  settle(id:string,outcome:Parameters<TeacherFullBudgetLedger['settle']>[1] & {deliveryQueued?:boolean}):TeacherFullAttempt {
    return this.transaction(s=>{
      const a=s.attempts.find(a=>a.attemptId===id);
      if(!a||a.status!=='reserved'||!Number.isSafeInteger(outcome.modelCalls)||outcome.modelCalls<0||outcome.modelCalls>a.maxCalls||typeof outcome.usageComplete!=='boolean')throw new Error('Invalid independent settlement');
      Object.assign(a,outcome,{status:outcome.usageComplete?'settled':'unknown',passed:outcome.usageComplete&&outcome.passed===true,settledAt:new Date().toISOString()});
      if(this.repairValidation) { a.sessionPassed=a.passed; a.passed=false; a.verificationPending=a.sessionPassed===true; }
      return a;
    },true);
  }
}
