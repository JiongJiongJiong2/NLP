/** Offline terminalization of a verified stopped worker. Never loads .env or starts a model. */
import{readJournalPrefix}from'./journal-read.js';
import{readFileSync,existsSync,writeFileSync}from'node:fs';import{join,resolve}from'node:path';import{readBoundPlan}from'./identity.js';import{readControlHistory,freezeJson,verifyStageGate}from'./control-store.js';import type{ControllerState}from'./controller.js';import{RequestJournal}from'./journal.js';import{journalPolicy,type VerifiedAuthorization}from'./authorization.js';import{stageAttempts,type StageSpec,type StageReceipt}from'./stage.js';import{digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{selectProbeWidth}from'./probe.js';
export function recoverStoppedStage(planPath:string,directory:string){
 const{plan,sha256}=readBoundPlan(planPath),root=resolve(directory),history=readControlHistory<ControllerState>(root,sha256),state=history.state;
 if(!state.running)return{recovered:false,reason:'no_running_stage'};const id=state.running,stageDirectory=join(root,'execution',id),receiptPath=join(stageDirectory,'stage-receipt.json');
 if(existsSync(receiptPath))return{recovered:false,reason:'sealed_receipt_already_available_resume_analysis'};
 const pidPath=join(stageDirectory,'child-start.json');if(!existsSync(pidPath))throw Error('RECOVERY_CHILD_PID_NOT_RECORDED');const child=JSON.parse(readFileSync(pidPath,'utf8'));
 if(!Number.isSafeInteger(child.pid)||child.pid<1)throw Error('RECOVERY_INVALID_CHILD_PID');
 const exitPath=join(stageDirectory,'child-exit.json'),exit=existsSync(exitPath)?JSON.parse(readFileSync(exitPath,'utf8')):null;
 if(exit&&exit.pid!==child.pid)throw Error('RECOVERY_CHILD_EXIT_IDENTITY');
 if(!exit){try{process.kill(child.pid,0);return{recovered:false,reason:'worker_verified_alive',pid:child.pid};}catch(error){if((error as NodeJS.ErrnoException).code!=='ESRCH')throw Error('RECOVERY_CHILD_STATE_UNVERIFIED');}}
 const spec:StageSpec=JSON.parse(readFileSync(join(stageDirectory,'stage-spec.json'),'utf8'));verifyStageGate(spec,sha256,history.identity.authorizationSha256);if(spec.stage!==id)throw Error('RECOVERY_STAGE_SCOPE');
 const journalDirectory=join(root,'requests');RequestJournal.recoverStoppedWriter(journalDirectory,sha256);
 const authorization:VerifiedAuthorization={planSha256:sha256,authorizationSha256:history.identity.authorizationSha256,stages:[],memoryAfterPerformanceStop:false,allowOneRevision:plan.stages.DR.length>0};
 const journal=new RequestJournal(journalDirectory,journalPolicy(plan,sha256,plan.mode==='fixture'?'fixture':'live',plan.mode==='fixture'?undefined:authorization));
 const reason='interrupted_worker_no_replay';let terminalPath:string;
 try{
  if(id==='G'){
   const evidence=readJournalPrefix(join(journalDirectory,'requests.jsonl'),sha256);
   const rows=plan.stages.G.map(group=>{const path=join(stageDirectory,`${group.configurationId}.json`),attempt=evidence.attempts[group.configurationId];
    if(existsSync(path)&&attempt?.outputSha256){if(digest(readFileSync(path))!==attempt.outputSha256)throw Error('RECOVERY_G_OUTPUT_HASH');return{configurationId:group.configurationId,status:'completed',result:JSON.parse(readFileSync(path,'utf8')),reason};}
    return{configurationId:group.configurationId,status:attempt?'interrupted':'not_run',reason};});
   terminalPath=join(stageDirectory,'probe-terminal.json');if(!existsSync(terminalPath))freezeJson(terminalPath,{version:'performance-probe-batch-v1',kind:plan.mode,rows,selection:selectProbeWidth(rows.flatMap(r=>'result'in r?[r.result]:[])),stopReason:reason,journal:journal.snapshot(),recovery:'Stopped child; original results unchanged; no replay.'});
  }else{
   const rows=stageAttempts(plan,id,spec.selected).map(attempt=>{
    const dir=join(stageDirectory,attempt.attemptId),path=join(dir,'terminal.json');if(existsSync(path)){const row=JSON.parse(readFileSync(path,'utf8'));if(row.attemptId!==attempt.attemptId||row.method!==attempt.method)throw Error('RECOVERY_ROOT_SCOPE');
     if(row.outputPath&&(resolve(row.outputPath)!==join(dir,'output.json')||digest(readFileSync(row.outputPath))!==row.outputSha256||digest(readFileSync(`${row.outputPath}.seal.json`))!==row.sealSha256))throw Error('RECOVERY_ROOT_HASH');return row;
    }
    const started=!!journal.snapshot().attempts[attempt.attemptId];const row:any={...attempt,status:started?'failed':'not_run',reason:started?'interrupted_before_root_terminal_persistence':reason};
    const outputPath=join(dir,'output.json');if(started&&existsSync(outputPath)&&existsSync(`${outputPath}.seal.json`)){row.outputPath=outputPath;row.outputSha256=digest(readFileSync(outputPath));row.sealSha256=digest(readFileSync(`${outputPath}.seal.json`));row.reason='Root output retained for semantic grading; outer persistence completion unverified.';}return row;
   });
   terminalPath=join(stageDirectory,'batch-terminal.json');if(!existsSync(terminalPath))freezeJson(terminalPath,{version:'performance-batch-v1',stage:id.startsWith('M-')?'M':id,kind:plan.mode,startedAt:state.runningStartedAt??child.startedAt,terminalAt:new Date().toISOString(),stopReason:reason,warning:'Offline recovery of a verified stopped worker. No request or root replay. Missing root completion remains failed, unstarted remains not_run.',rows,journal:journal.snapshot()});
  }
  const hash=digest(readFileSync(terminalPath)),sidecar=`${terminalPath}.sha256`;if(existsSync(sidecar)){if(readFileSync(sidecar,'utf8').trim()!==hash)throw Error('RECOVERY_TERMINAL_HASH');}else writeFileSync(sidecar,hash+'\n',{flag:'wx'});
  const elapsed=exit&&Number.isFinite(Date.parse(exit.endedAt))?Math.max(0,Date.parse(exit.endedAt)-Date.parse(state.runningStartedAt??child.startedAt)):state.runningWallAllocationMs??spec.wallTimeMs;
  const receipt:StageReceipt={stage:id,terminalPath,terminalSha256:hash,elapsedMs:elapsed,stopReason:reason,...(exit?{finishedAt:exit.endedAt}:{})};freezeJson(receiptPath,receipt);return{recovered:true,reason,receipt,retainedDebt:journal.snapshot()};
 }finally{journal.close();}
}
