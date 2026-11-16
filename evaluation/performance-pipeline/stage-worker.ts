/** This module never imports a scorer or opens gold. */
import{readFileSync,writeFileSync,mkdirSync,existsSync}from'node:fs';import{join}from'node:path';import{loadEnvFile}from'node:process';import{randomUUID}from'node:crypto';
import{scriptedPipelineStream,scriptedProbeStream,scriptedInvalidRootStream,scriptedDelayedPipelineStream}from'./fixture.js';
import{verifyStageGate}from'./control-store.js';
import{readBoundPlan,executionIdentity}from'./identity.js';import{loadAuthorization,journalPolicy}from'./authorization.js';import{RequestJournal}from'./journal.js';import{executePublicBatch}from'./batch.js';import{runProbe,selectProbeWidth}from'./probe.js';
import{stageAttempts,type StageSpec,type StageReceipt}from'./stage.js';import{evidenceConfig,publicEvidenceConfig}from'../evidence-help-config.js';import{canonical,digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{TraceRecorder}from'../../src/trace.js';
const save=(path:string,value:unknown)=>writeFileSync(path,JSON.stringify(value,null,2)+'\n',{flag:'wx',mode:0o600});
export async function executeLiveStage(spec:StageSpec,signal?:AbortSignal):Promise<StageReceipt>{
 const started=performance.now();
 if(process.env.NLP_PERFORMANCE_EXECUTION!=='1'||spec.version!=='performance-stage-v1'||!['G','D','DR','A','C','M-history','M-transfer'].includes(spec.stage)||![1,2,3].includes(spec.width)||!Number.isSafeInteger(spec.wallTimeMs)||spec.wallTimeMs<1||!/^[a-f0-9]{64}$/.test(spec.gateEvidenceSha256))throw Error('STAGE_SPEC');
 const{plan,sha256}=readBoundPlan(spec.planPath),fixture=plan.mode==='fixture';
 const authorization=fixture?{authorizationSha256:digest('fixture-no-paid-authorization'),planSha256:sha256,stages:['G','D','DR','A','C','M'],memoryAfterPerformanceStop:true,allowOneRevision:plan.stages.DR.length>0}:loadAuthorization(spec.authorizationPath,plan,sha256);
 verifyStageGate(spec,sha256,authorization.authorizationSha256);
 const maximum=spec.stage.startsWith('M-')?plan.limits.memoryExecutionWallMs:plan.limits.mainExecutionWallMs;if(spec.wallTimeMs>maximum)throw Error('STAGE_WALL_AUTHORIZATION');
 if(spec.revisionPath&&!authorization.allowOneRevision)throw Error('REVISION_NOT_AUTHORIZED');
 const identity=executionIdentity(plan,sha256,spec.revisionPath,{verifyEvidence:false});
 if(spec.stage==='DR'&&(!identity.revision||identity.revision.candidate!==spec.selected))throw Error('DR_RECORDED_REVISION_REQUIRED');
 // Only now may a live process read credentials. Never overwrite a conflicting deployment.
 if(!fixture&&existsSync('.env'))loadEnvFile('.env');const config=fixture?{...plan.config,runtime:{...plan.config.runtime,...(plan.config.runtime.provider==='ust'?{apiKey:'local-sse-fixture-key'}:{})}}:evidenceConfig(plan.configPath,true);
 if(canonical(publicEvidenceConfig(config))!==canonical(plan.config)||!fixture&&!config.runtime.apiKey)throw Error('AUTHORIZED_RUNTIME_CONFIGURATION_MISMATCH');
 let memorySnapshot:Parameters<typeof executePublicBatch>[0]['memorySnapshot'];
 if(spec.stage==='M-transfer'){
  if(!spec.memorySnapshotPath||digest(readFileSync(spec.memorySnapshotPath))!==spec.memorySnapshotSha256)throw Error('MEMORY_FROZEN_SNAPSHOT');
  memorySnapshot=JSON.parse(readFileSync(spec.memorySnapshotPath,'utf8'));
 }
 mkdirSync(spec.directory,{recursive:true});
 RequestJournal.recoverStoppedWriter(spec.journalDirectory,sha256);
 const journal=new RequestJournal(spec.journalDirectory,journalPolicy(plan,sha256,fixture?'fixture':'live',fixture?undefined:authorization));
 try{
  journal.openStage(spec.stage.startsWith('M-')?'M':spec.stage,spec.gateEvidenceSha256);
  const deadline=started+spec.wallTimeMs;let terminalPath:string,stopReason:string|null=null;
  if(spec.stage==='G'){
   const rows:{configurationId:string;status:'completed'|'not_run';result?:Awaited<ReturnType<typeof runProbe>>;reason:string|null}[]=[];
   for(const group of plan.stages.G){
    if(signal?.aborted)stopReason??='cancelled';if(performance.now()>=deadline)stopReason??='stage_deadline';
    if(stopReason){rows.push({configurationId:group.configurationId,status:'not_run',reason:stopReason});continue;}
    for(const[path,hash]of Object.entries(identity.files))if(digest(readFileSync(path))!==hash)throw Error('G_FROZEN_EXECUTION_FILE_CHANGED');
    journal.beginAttempt(group.configurationId);const trace=new TraceRecorder(randomUUID(),join(spec.directory,group.configurationId),[config.runtime.apiKey!]);
    const result=await runProbe({config,block:group.block,width:group.width,emit:trace.emit,signal,deadlineMs:deadline,requestGate:journal.gate(group.configurationId),...(fixture?{runtimeOptions:{createMockStream:scriptedProbeStream}}:{})});
    const path=join(spec.directory,`${group.configurationId}.json`);save(path,result);journal.endAttempt(group.configurationId,result.complete?'submitted':'failed',digest(readFileSync(path)));
    rows.push({configurationId:group.configurationId,status:'completed',result,reason:result.stopReason});stopReason??=result.stopReason;
   }
   const results=rows.flatMap(r=>r.result?[r.result]:[]),selection=selectProbeWidth(results);
   const serial=results.filter(r=>r.width===1);if(serial.length!==4||serial.some(r=>!r.complete||r.usageComplete===false||r.rateLimited||r.stopReason))stopReason??='serial_probe_integrity_unavailable';
   terminalPath=join(spec.directory,'probe-terminal.json');save(terminalPath,{version:'performance-probe-batch-v1',kind:fixture?'fixture':'live',warning:fixture?'Synthetic engineering probe; not school service capacity.':'Measured school service window, not a general capacity guarantee.',rows,selection,stopReason,journal:journal.snapshot()});writeFileSync(`${terminalPath}.sha256`,digest(readFileSync(terminalPath))+'\n',{flag:'wx'});
  }else{
   const result=await executePublicBatch({stage:spec.stage.startsWith('M-')?'M':spec.stage,directory:spec.directory,attempts:stageAttempts(plan,spec.stage,spec.selected),config,width:spec.width,journal,organization:spec.selected,signal,stageDeadlineMs:deadline,fileIdentity:identity.files,
    ...(fixture?{runtimeOptions:{createMockStream:plan.fixtureScenario==='positive'?(actor,task)=>JSON.parse(task.prompt).assignment?.method==='S'?scriptedInvalidRootStream!(actor,task):scriptedPipelineStream!(actor,task):scriptedDelayedPipelineStream}}:{}),
    memoryMode:spec.stage==='M-history'?'history':spec.stage==='M-transfer'?'paired':'empty',memorySnapshot});terminalPath=result.path;stopReason=result.index.stopReason;
  }
  const receipt:StageReceipt={stage:spec.stage,terminalPath,terminalSha256:digest(readFileSync(terminalPath)),elapsedMs:performance.now()-started,finishedAt:new Date().toISOString(),stopReason};
  if(spec.stage==='M-history'){receipt.memorySnapshotPath=join(spec.directory,'memory-snapshot.json');receipt.memorySnapshotSha256=digest(readFileSync(receipt.memorySnapshotPath));}
  save(join(spec.directory,'stage-receipt.json'),receipt);return receipt;
 }finally{journal.close();}
}
