import { isDeepStrictEqual } from 'node:util';
import type { Usage } from '../src/core/contracts.js';
import { emptyUsage } from '../src/core/contracts.js';
import type { CustomCaseUsage } from '../src/services/artifacts.js';
import { contentHash } from '../src/services/workspaces.js';
import { loadEvidenceProblem } from './adapters/evidence-help.js';
import type { TaskPackage } from './contracts.js';
import type { RuleQuestion } from '../src/strategies/bounty/verification-protocol.js';

export interface EvidenceCheckpoint {version:'neutral-rule-check-v1';id:string;task:TaskPackage;source:string;sourceHash:string;originalInputHash:string;publicCasesHash:string;
 question:RuleQuestion;publicHistory:unknown;priorUsage:Usage;elapsedBeforeMs:number;dispatchesBefore:number;toolUnitsBefore:number;customCaseUsage:CustomCaseUsage;
 origin:{kind:'author_provided_partial_draft';measuredPrefix:false;realPrefixCalls:0};reset:'fresh authorities and private runtime; provided public continuation state only'}
export function prepareEvidenceCheckpoint(task:TaskPackage):EvidenceCheckpoint{
 const p=loadEvidenceProblem(task);return{version:'neutral-rule-check-v1',id:`checkpoint-${p.id}`,task,source:p.checkpointSource,sourceHash:contentHash(p.checkpointSource),originalInputHash:contentHash(p.seed),publicCasesHash:contentHash(JSON.stringify(p.publicCases)),
  question:p.question,publicHistory:p.prehistory,priorUsage:emptyUsage(),elapsedBeforeMs:0,dispatchesBefore:0,toolUnitsBefore:0,
  customCaseUsage:{requested:0,reserved:0,completed:0,rejectedCalls:0,rejectedCases:0,unknownExecutionBatches:0,elapsedMs:0},
  origin:{kind:'author_provided_partial_draft',measuredPrefix:false,realPrefixCalls:0},reset:'fresh authorities and private runtime; provided public continuation state only'};
}
export function validateEvidenceCheckpoint(s:EvidenceCheckpoint,task:TaskPackage){
 const p=loadEvidenceProblem(task);
 if(s.version!=='neutral-rule-check-v1'||!isDeepStrictEqual(s.task,task)||s.sourceHash!==contentHash(s.source)||s.originalInputHash!==contentHash(p.seed)||s.publicCasesHash!==contentHash(JSON.stringify(p.publicCases))
   ||!isDeepStrictEqual(s.question,p.question)||!isDeepStrictEqual(s.publicHistory,p.prehistory)||!isDeepStrictEqual(s.origin,{kind:'author_provided_partial_draft',measuredPrefix:false,realPrefixCalls:0})||s.reset!=='fresh authorities and private runtime; provided public continuation state only')throw new Error('INVALID_NEUTRAL_CHECKPOINT_BINDINGS');
 for(const key of ['requested','reserved','completed','rejectedCalls','rejectedCases','unknownExecutionBatches','elapsedMs'] as const)if(!Object.hasOwn(s.customCaseUsage??{},key)||!Number.isFinite(s.customCaseUsage[key])||s.customCaseUsage[key]<0||key!=='elapsedMs'&&!Number.isSafeInteger(s.customCaseUsage[key]))throw new Error('INCOMPLETE_CUSTOM_USAGE');
 for(const key of Object.keys(emptyUsage()) as (keyof Usage)[])if(!Number.isSafeInteger(s.priorUsage?.[key])||s.priorUsage[key]<0)throw new Error('INVALID_PREFIX_USAGE');
 if(s.customCaseUsage.completed>s.customCaseUsage.reserved||s.customCaseUsage.reserved>s.customCaseUsage.requested||s.customCaseUsage.rejectedCases>s.customCaseUsage.requested)throw new Error('INCONSISTENT_CUSTOM_USAGE');
 if(s.priorUsage.toolCalls!==s.toolUnitsBefore||!Number.isSafeInteger(s.dispatchesBefore)||s.dispatchesBefore<0||!Number.isFinite(s.elapsedBeforeMs)||s.elapsedBeforeMs<0)throw new Error('INVALID_PREFIX_RESOURCES');
}
