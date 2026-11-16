import { readFileSync } from 'node:fs';
import { canonical, digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import type { PerformancePlan } from './plan.js';
import type { JournalPolicy } from './journal.js';
export interface UserAuthorization {
 version:'performance-user-authorization-v1';decision:'approve';planSha256:string;sourceSha256:string;
 receivedAt:string;evidence:{kind:'explicit_user_message';text:string};operatorAttestation:'matches_explicit_user_instruction_not_design_suggestions';
 model:string;baseUrl:string;stages:string[];logicalCalls:number;httpAttempts:number;
 mainExecutionWallMs:number;memoryExecutionWallMs:number;allowOneRevision:boolean;memoryAfterPerformanceStop:boolean;
}
export interface VerifiedAuthorization { authorizationSha256:string;planSha256:string;stages:string[];memoryAfterPerformanceStop:boolean;allowOneRevision:boolean }
const enabledStages=(plan:PerformancePlan)=>Object.entries(plan.limits.stageCalls).filter(([,limit])=>limit>0).map(([stage])=>stage).sort();
/** This verifies scope, not human identity. The operator must preserve an actually received user instruction. */
export function loadAuthorization(path:string,plan:PerformancePlan,planSha256:string):VerifiedAuthorization{
 if(plan.mode!=='live')throw Error('FIXTURE_PLAN_IS_NOT_PAID_AUTHORITY');
 let raw:string,value:UserAuthorization;
 try{raw=readFileSync(path,'utf8');value=JSON.parse(raw);}catch{throw Error('EXPLICIT_NEW_AUTHORIZATION_FILE_REQUIRED');}
 if(value.version!=='performance-user-authorization-v1'||value.decision!=='approve'||value.planSha256!==planSha256||value.sourceSha256!==plan.identity.sourceSha256||
 value.evidence?.kind!=='explicit_user_message'||typeof value.evidence.text!=='string'||!value.evidence.text.trim()||value.evidence.text.length>20000||value.operatorAttestation!=='matches_explicit_user_instruction_not_design_suggestions'||
 !Number.isFinite(Date.parse(value.receivedAt))||value.model!==plan.config.runtime.model||value.baseUrl!==plan.config.runtime.baseUrl||!Array.isArray(value.stages)||new Set(value.stages).size!==value.stages.length||canonical([...value.stages].sort())!==canonical(enabledStages(plan))||
 value.logicalCalls!==plan.limits.logicalCalls||value.httpAttempts!==plan.limits.httpAttempts||value.mainExecutionWallMs!==plan.limits.mainExecutionWallMs||value.memoryExecutionWallMs!==plan.limits.memoryExecutionWallMs||
 value.allowOneRevision!==(plan.stages.DR.length>0)||typeof value.memoryAfterPerformanceStop!=='boolean')throw Error('AUTHORIZATION_SCOPE_MISMATCH');
 return {authorizationSha256:digest(raw),planSha256,stages:value.stages,memoryAfterPerformanceStop:value.memoryAfterPerformanceStop,allowOneRevision:value.allowOneRevision};
}
export function journalPolicy(plan:PerformancePlan,planSha256:string,mode:'fixture'|'live',authorization?:VerifiedAuthorization):JournalPolicy{
 if(mode==='live'&&(!authorization||authorization.planSha256!==planSha256))throw Error('LIVE_AUTHORIZATION_REQUIRED');
 const attempts:JournalPolicy['attempts']={};
 for(const group of plan.stages.G)attempts[group.configurationId]={stage:'G',maxCalls:3,outputTokens:512};
 for(const root of [...plan.stages.D,...plan.stages.DR,...plan.stages.A,...plan.stages.C,...plan.stages.M])attempts[root.attemptId]={stage:root.phase.startsWith('M-')?'M':root.phase,maxCalls:24,outputTokens:4096};
 return {planSha256,mode,logicalLimit:plan.limits.logicalCalls,httpLimit:plan.limits.httpAttempts,stageLimits:plan.limits.stageCalls,attempts,model:plan.config.runtime.model,baseUrl:plan.config.runtime.baseUrl!,
 ...(authorization?{liveAuthorizationSha256:authorization.authorizationSha256}:{})};
}
