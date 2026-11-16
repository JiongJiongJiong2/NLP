/** Public stage specification: contains no rubric or expected task answer. */
import type { PerformancePlan } from './plan.js';
import type { PublicAttempt } from './batch.js';
import type { Method } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
export type Selected = 'E3-fixed'|'E3-DAG';
export type Stage = 'G'|'D'|'DR'|'A'|'C'|'M-history'|'M-transfer';
export interface StageSpec {version:'performance-stage-v1';controlIdentityPath:string;gatePath:string;stage:Stage;planPath:string;authorizationPath:string;directory:string;journalDirectory:string;
 width:1|2|3;selected?:Selected;wallTimeMs:number;gateEvidenceSha256:string;revisionPath?:string;memorySnapshotPath?:string;memorySnapshotSha256?:string;}
export function stageAttempts(plan:PerformancePlan,stage:Exclude<Stage,'G'>,selected?:Selected):PublicAttempt[]{
 const rows=stage.startsWith('M-')?plan.stages.M.filter(r=>r.phase===stage):plan.stages[stage as'D'|'DR'|'A'|'C'];
 return rows.map(r=>{
  if(r.method==='selected'&&!selected)throw Error('STAGE_SELECTION_REQUIRED');
  return{attemptId:r.attemptId,taskId:r.taskId,taskPath:r.taskPath,corpusPath:r.corpusPath,method:(r.method==='selected'?selected:r.method)as Method,
   ...('memoryCondition'in r?{memoryCondition:r.memoryCondition as'history'|'warm'|'cold'}:{})};
 });
}
export interface StageReceipt {stage:Stage;terminalPath:string;terminalSha256:string;elapsedMs:number;finishedAt?:string;stopReason:string|null;memorySnapshotPath?:string;memorySnapshotSha256?:string;}
