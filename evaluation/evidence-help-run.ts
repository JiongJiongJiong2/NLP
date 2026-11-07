import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { runExperiment, TraceRecorder, type RunConfig, emptyUsage } from '../src/index.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { ArtifactService } from '../src/services/artifacts.js';
import { ArtifactRuntime } from '../src/runtime/artifact-runtime.js';
import { toolRecoveryDefaults } from '../src/runtime/tool-diagnostics.js';
import { VerificationSession } from '../src/strategies/bounty/verification-session.js';
import { createEvidenceStrategy, type EvidenceMode } from '../src/strategies/bounty/evidence-strategy.js';
import { verificationProfile } from '../src/strategies/bounty/verification-protocol.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
import { loadEvidenceProblem } from './adapters/evidence-help.js';
import { type EvidenceCheckpoint, validateEvidenceCheckpoint } from './evidence-checkpoint.js';
import { sourceIdentity } from './run-suite.js';
import { freezeJson, sha256 } from './io.js';
import { publicEvidenceConfig as publicRepairConfig } from './evidence-help-config.js';
import type { TaskPackage } from './contracts.js';

export async function runEvidenceHelp(options:{config:RunConfig;task:TaskPackage;out:string;mode?:EvidenceMode;checkpoint?:EvidenceCheckpoint;designatedHelper?:string;
 fixture?:PiRuntimeOptions['createMockStream'];beforeModelCall?:()=>void;signal?:AbortSignal;maxNewCalls?:number;wallMs?:number;profile?:typeof verificationProfile;metadata?:unknown}){
 const started=performance.now(),p=loadEvidenceProblem(options.task),mode=options.mode??'normal',s=options.checkpoint,profile=options.profile??verificationProfile;
 if((mode==='normal')!==!s)throw new Error('Only evaluation branches take neutral checkpoints');if(s)validateEvidenceCheckpoint(s,options.task);
 if(options.fixture&&options.config.runtime.provider!=='mock')throw new Error('LIVE_PROVIDER_CANNOT_USE_FIXTURE');
 if(options.designatedHelper&&mode==='normal'&&options.config.runtime.provider!=='mock')throw new Error('DESIGNATED_HELPER_IS_ENGINEERING_OR_PAIRED_ONLY');
 if(profile.outputTokens>options.config.runtime.contextWindow)throw new Error('Output budget exceeds configured context');
 const prefix=s?.priorUsage??emptyUsage(),maxNew=options.maxNewCalls??(s?12:24),calls=Math.min(options.task.limits.logicalCalls,prefix.modelCalls+maxNew);
 if(calls<=prefix.modelCalls)throw new Error('NO_CHECKPOINT_CALL_BALANCE');
 const config={...options.config,maxModelCalls:calls,maxTasks:profile.maxDispatches};
 const trace=new TraceRecorder(`evidence-${p.id}-${randomUUID()}`,options.out,config.runtime.apiKey?[config.runtime.apiKey]:[]),directory=trace.directory;
 const controller=new AbortController(),cancel=()=>controller.abort();options.signal?.addEventListener('abort',cancel,{once:true});if(options.signal?.aborted)cancel();
 const remaining=Math.min(options.wallMs??(s?300000:600000),options.task.limits.wallTimeMs-(s?.elapsedBeforeMs??0));if(remaining<=0)throw new Error('NO_CHECKPOINT_TIME_BALANCE');
 const deadline=started+remaining,timer=setTimeout(cancel,Math.max(1,deadline-performance.now()));
 const files=new WorkspaceStore(join(directory,'workspaces'),config.agents.map(a=>a.id),s?.source??p.seed,p.publicCases,profile.maxTools);
 const service=new ArtifactService(p.id,files,config.agents.map(a=>a.id),trace.emit,undefined,s?.customCaseUsage);
 const session=new VerificationSession(config.agents[0]!.id,config.agents.map(a=>a.id),service,trace.emit,directory,p.rules.map(r=>r.id));let newCalls=0;
 const before=()=>{if(newCalls>=maxNew)throw new Error('NEW_CALL_LIMIT');options.beforeModelCall?.();newCalls++;};
 const runtime=new ArtifactRuntime(config.runtime,service,{createMockStream:options.fixture,beforeModelCall:before,workUnitAuthority:session,completionFor:(a,id)=>session.completionFor(a,id)},toolRecoveryDefaults);
 freezeJson(join(directory,'manifest.json'),{version:1,kind:config.runtime.provider==='mock'?'scripted-engineering-fixture':'development-diagnostic',runId:trace.runId,source:sourceIdentity(),mode,
  profile,config:publicRepairConfig(config),taskId:p.id,initialHash:contentHash(s?.source??p.seed),originalInputHash:contentHash(p.seed),publicKey:service.publicKey,workUnitPublicKey:session.publicKey,
  checkpoint:s??null,seededUsage:prefix,limits:{rootCalls:options.task.limits.logicalCalls,effectiveCombinedCalls:calls,maxNewCalls:maxNew,wallMs:remaining,tools:profile.maxTools,dispatches:profile.maxDispatches},metadata:options.metadata??null,
  prefixBilling:s?'Externally provided partial draft, no paid prefix generation. Seeded resource restrictions are separate from new spend.':'No recovered prefix',completion:'Owner-signed root artifact only; observations are non-root work units'});
 freezeJson(join(directory,'task-package.json'),options.task);let report;
 try{await service.initialize(controller.signal);report=await runExperiment(config,[{id:p.id,prompt:p.prompt,outputKind:'artifact',rootTaskId:p.id}],runtime,trace.emit,{runId:trace.runId,signal:controller.signal,artifacts:service,workUnits:session,
  resources:{deadline,maxTools:profile.maxTools,initialUsage:prefix,initialDispatches:s?.dispatchesBefore,initialTools:s?.toolUnitsBefore},
  strategy:createEvidenceStrategy(service,runtime,session,{mode,question:s?.question,designatedHelper:options.designatedHelper,profile,publicHistory:s?.publicHistory??p.prehistory})});
  trace.writeJson('report.json',report);const result=report.results[0]!,code=result.artifact?files.artifact(result.artifact.ref):files.read(config.agents[0]!.id);
  freezeJson(join(directory,'final-artifact.json'),{code,hash:contentHash(code)});
  freezeJson(join(directory,'output.json'),{version:1,taskId:p.id,mode,status:result.status,rootReceipt:result.artifact??null,syntax:service.state(config.agents[0]!.id).syntax,
   seededUsage:prefix,newUsage:Object.fromEntries(Object.entries(report.usage).map(([k,v])=>[k,v-prefix[k as keyof typeof prefix]])),combinedRootUsage:report.usage,newCalls,
   elapsedMs:performance.now()-started,deliveries:session.deliveries,responses:session.responses,phases:runtime.records,semanticScoring:'deferred'});
 }finally{clearTimeout(timer);options.signal?.removeEventListener('abort',cancel);await files.close();}
 const names:string[]=[];const visit=(base='')=>{for(const e of readdirSync(join(directory,base),{withFileTypes:true})){const n=join(base,e.name);if(e.isDirectory())visit(n);else names.push(n);}};visit();
 freezeJson(join(directory,'completion.json'),{version:1,files:Object.fromEntries(names.map(n=>[n,sha256(readFileSync(join(directory,n)))]))});
 return{directory,runId:trace.runId,report:report!,newCalls};
}
