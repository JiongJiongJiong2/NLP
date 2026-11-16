/** Separate public execution process. Live control is deliberately not enabled here yet. */
import{parseArgs}from'node:util';import{readFileSync}from'node:fs';
import{executePublicBatch,type PublicAttempt}from'./performance-pipeline/batch.js';import{RequestJournal,type JournalPolicy}from'./performance-pipeline/journal.js';
import{scriptedPipelineStream}from'./performance-pipeline/fixture.js';import type{RunConfig}from'../src/core/contracts.js';
const args=parseArgs({options:{spec:{type:'string'},live:{type:'boolean'},controlled:{type:'boolean'}}}).values;if(!args.spec)throw Error('--spec required');
if(process.env.NLP_PERFORMANCE_EXECUTION!=='1')throw Error('EXECUTION_PROCESS_FLAG_REQUIRED_BEFORE_IMPORT');
if(args.live||args.controlled){const {executeLiveStage}=await import('./performance-pipeline/stage-worker.js');const controller=new AbortController(),cancel=()=>controller.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);try{console.log(JSON.stringify(await executeLiveStage(JSON.parse(readFileSync(args.spec,'utf8')),controller.signal)));}finally{process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}process.exit(0);}
const spec=JSON.parse(readFileSync(args.spec,'utf8'))as{kind:string;stage:string;directory:string;journalDirectory:string;policy:JournalPolicy;attempts:PublicAttempt[];config:RunConfig;width:1|2|3;organization?:'E3-fixed'|'E3-DAG';wallTimeMs:number;gateEvidenceSha256:string};
if(spec.kind!=='offline-scripted-fixture'||spec.policy.mode!=='fixture'||spec.config.runtime.provider!=='mock'||![1,2,3].includes(spec.width)||!Number.isSafeInteger(spec.wallTimeMs)||spec.wallTimeMs<1||spec.wallTimeMs>600000)throw Error('WORKER_FIXTURE_ONLY_BOUNDARY');
const journal=new RequestJournal(spec.journalDirectory,spec.policy);
try{journal.openStage(spec.stage,spec.gateEvidenceSha256);const result=await executePublicBatch({...spec,journal,stageDeadlineMs:performance.now()+spec.wallTimeMs,runtimeOptions:{createMockStream:scriptedPipelineStream}});console.log(JSON.stringify({path:result.path,kind:result.index.kind,schoolRequests:0}));}finally{journal.close();}
