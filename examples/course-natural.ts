import type { DebateRule } from '../src/strategies/bounty/evidence-debate/strategy.js';
/** Independent course v2 CLI. Its live scope is NOT the1812 performance experiment. */
import{parseArgs}from'node:util';import{readFileSync,writeFileSync,mkdirSync,existsSync,readdirSync}from'node:fs';import{resolve,join,dirname}from'node:path';import{randomUUID}from'node:crypto';import{loadEnvFile}from'node:process';
import{loadNaturalInput,runNaturalCourse}from'../src/strategies/bounty/course-natural/entry.js';import{courseFixture}from'../src/strategies/bounty/course-natural/fixture.js';import{roleDefinitions}from'../src/strategies/bounty/performance-pipeline/pipeline.js';import{digest,canonical}from'../src/strategies/bounty/text-evidence/contracts.js';import{evidenceConfig,publicEvidenceConfig}from'../evaluation/evidence-help-config.js';import{RequestJournal}from'../evaluation/performance-pipeline/journal.js';import{TraceRecorder}from'../src/trace.js';
const args=parseArgs({allowPositionals:true,options:{input:{type:'string'},out:{type:'string'},plan:{type:'string'},authorization:{type:'string'},mock:{type:'boolean'},'evidence-rule':{type:'string'},'provider-default':{type:'boolean'},'simulated-reply':{type:'string'},organization:{type:'string'},'frozen-memory':{type:'string'},replicate:{type:'string'},'call-window':{type:'string'},collaboration:{type:'boolean'}}});const command=args.positionals[0]??'plan';
function courseCallWindow(value: unknown): number {
  const calls = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof calls !== 'number' || !Number.isSafeInteger(calls) || calls < 24) throw Error('COURSE_INVALID_CALL_WINDOW');
  return calls;
}

const validateRule = (value: unknown): DebateRule => {
 if(value === undefined || value === 'control') return 'control';
 if(value === 'evidence-revision' || value === 'dispute-verification') return value;
 throw Error('COURSE_EVIDENCE_RULE');
};
const validateOrganization = (choice: unknown): 'team' | 'single' => {
 if(choice===undefined||choice==='team')return 'team';
 if(choice==='single')return 'single';
 throw Error('COURSE_ORGANIZATION');
};
const sourceFiles=()=>{const walk=(d:string):string[]=>readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(join(d,e.name)):[join(d,e.name)]);return Object.fromEntries([...walk('src').filter(p=>p.endsWith('.ts')),'examples/course-natural.ts','package.json','package-lock.json','configs/bounty/performance-pipeline.json'].map(p=>[p,digest(readFileSync(p))]));};
const freeze=(p:string,v:unknown)=>writeFileSync(p,JSON.stringify(v,null,2)+'\n',{flag:'wx',mode:0o600});
if(command==='plan'){
 if(!args.values.input||!args.values.out)throw Error('--input and new --out directory required');const inputPath=resolve(args.values.input),loaded=loadNaturalInput(inputPath),config=publicEvidenceConfig(evidenceConfig('configs/bounty/performance-pipeline.json'));if(args.values['provider-default']) config.runtime.outputTokenPolicy='provider-default';if(args.values.mock){config.runtime.provider='mock';config.runtime.model='mock';delete config.runtime.baseUrl;}
 const calls=courseCallWindow(args.values['call-window']??24);
 const directory=resolve(args.values.out);mkdirSync(directory,{recursive:true});const plan={...(args.values.collaboration?{collaboration:true}:{}),version:'course-natural-plan-v2',replicate:args.values.replicate??'0',organization:validateOrganization(args.values.organization),evidenceRule:validateRule(args.values['evidence-rule']),kind:args.values.mock?'fixture':'live-proposal-unapproved',inputPath,frozenMemorySha256:args.values['frozen-memory']?digest(readFileSync(args.values['frozen-memory'])):null,simulatedReplySha256:args.values['simulated-reply']?digest(readFileSync(args.values['simulated-reply'])):null,input:loaded.input,corpus:loaded.corpus.snapshot(),corpusSha256:loaded.corpus.sha256,sourceManifest:loaded.sourceManifest,config,actualAgents:roleDefinitions,executionFiles:sourceFiles(),budget:{logicalCalls:calls,httpAttempts:calls,wallTimeMs:600000,tools:120,dispatches:12,finalReserveCalls:6},authorization:'A separate course-natural-authorization-v2 is required. Performance1812 authorization is not valid for these new tasks.',acceptance:'Structural/provenance/file delivery plus separate independent semantic and code acceptance; no gold exposed to roles.'};const snapshot=join(directory,'source-snapshot');mkdirSync(snapshot);const files={...plan.executionFiles,...Object.fromEntries(loaded.sourceManifest.map(s=>[s.path,s.rawSha256])),[inputPath]:digest(readFileSync(inputPath))};for(const[file,hash]of Object.entries(files)){const dest=join(snapshot,hash);if(!existsSync(dest))writeFileSync(dest,readFileSync(file),{flag:'wx',mode:0o600});}freeze(join(snapshot,'manifest.json'),files);
 const text=JSON.stringify(plan,null,2)+'\n',path=join(directory,'plan.json');writeFileSync(path,text,{flag:'wx'});writeFileSync(`${path}.sha256`,digest(text)+'\n',{flag:'wx'});console.log(JSON.stringify({path,kind:plan.kind,sha256:digest(text),budget:plan.budget}));
}else if(command==='run'){
 if(!args.values.plan||!args.values.out)throw Error('--plan and new --out directory required');const path=resolve(args.values.plan),raw=readFileSync(path),plan=JSON.parse(raw.toString('utf8')),scopeHash=digest(raw);if(plan.version!=='course-natural-plan-v2'||readFileSync(`${path}.sha256`,'utf8').trim()!==scopeHash)throw Error('COURSE_PLAN_IDENTITY');
 for(const[file,hash]of Object.entries(plan.executionFiles??{}))if(digest(readFileSync(file))!==hash)throw Error('COURSE_SOURCE_VERSION_CHANGED');
 const{input,corpus,sourceManifest}=loadNaturalInput(plan.inputPath,plan.corpus.documents[0].retrievedAt);if(canonical(input)!==canonical(plan.input)||canonical(sourceManifest)!==canonical(plan.sourceManifest)||corpus.sha256!==plan.corpusSha256)throw Error('COURSE_INPUT_CHANGED');
 const calls=courseCallWindow(plan.budget.logicalCalls);
 if(plan.budget.httpAttempts!==calls)throw Error('COURSE_INVALID_CALL_WINDOW');
 const fixture=plan.kind==='fixture';let authorizationSha256:string|undefined,config=plan.config;
 if(!fixture){if(!args.values.authorization)throw Error('NEW_COURSE_SCOPE_AUTH_REQUIRED_NO_PERFORMANCE_QUOTA_DIVERSION');const authRaw=readFileSync(args.values.authorization),auth=JSON.parse(authRaw.toString('utf8'));if(auth.version!=='course-natural-authorization-v2'||auth.decision!=='approve'||auth.scopeHash!==scopeHash||auth.logicalCalls!==calls||auth.httpAttempts!==calls||auth.wallTimeMs!==600000||auth.model!==plan.config.runtime.model||auth.baseUrl!==plan.config.runtime.baseUrl||auth.evidence?.kind!=='explicit_user_message'||!auth.evidence.text?.trim())throw Error('COURSE_AUTH_SCOPE_MISMATCH');authorizationSha256=digest(authRaw);if(existsSync('.env'))loadEnvFile('.env');config=evidenceConfig('configs/bounty/performance-pipeline.json',true);if(plan.config.runtime.outputTokenPolicy==='provider-default')config.runtime.outputTokenPolicy='provider-default';if(canonical(publicEvidenceConfig(config))!==canonical(publicEvidenceConfig(plan.config)))throw Error('COURSE_DEPLOYMENT_MISMATCH');}
 else if(config.runtime.provider!=='mock')throw Error('COURSE_FIXTURE_NETWORK_FORBIDDEN');
 const memoryPath=args.values['frozen-memory'];const memoryBytes=memoryPath?readFileSync(memoryPath):undefined;
 if((memoryBytes?digest(memoryBytes):null)!==(plan.frozenMemorySha256??null))throw Error('COURSE_FROZEN_MEMORY_CHANGED');
 const frozenMemory=memoryBytes?JSON.parse(memoryBytes.toString('utf8')):undefined;
 const replyPath=args.values['simulated-reply'];const replyBytes=replyPath?readFileSync(replyPath):undefined;
 if((replyBytes?digest(replyBytes):null)!==(plan.simulatedReplySha256??null))throw Error('COURSE_SIMULATED_REPLY_CHANGED');
 const simulatedReply=replyBytes?JSON.parse(replyBytes.toString('utf8')):undefined;
 if(simulatedReply&&(simulatedReply.kind!=='simulated'||typeof simulatedReply.reply!=='string'||!simulatedReply.reply.trim()))throw Error('COURSE_SIMULATED_REPLY_FORMAT');
 let observedQuestion=false;
 const directory=resolve(args.values.out);mkdirSync(directory,{recursive:true});freeze(join(directory,'started.json'),{scopeHash,inputId:input.id,kind:plan.kind});
 const journalPath=resolve('runs/course-natural-v2/request-ledgers',scopeHash);RequestJournal.recoverStoppedWriter(journalPath,scopeHash);
 const journal=new RequestJournal(journalPath,{planSha256:scopeHash,mode:fixture?'fixture':'live',logicalLimit:calls,httpLimit:calls,stageLimits:{course:calls},attempts:{[input.id]:{stage:'course',maxCalls:calls,outputTokens:config.runtime.outputTokenPolicy==='provider-default'?null:4096}},model:config.runtime.model,baseUrl:config.runtime.baseUrl??'mock',...(authorizationSha256?{liveAuthorizationSha256:authorizationSha256}:{})});
 const controller=new AbortController(),cancel=()=>controller.abort();process.once('SIGINT',cancel);process.once('SIGTERM',cancel);try{journal.openStage('course',scopeHash);journal.beginAttempt(input.id);const trace=new TraceRecorder(randomUUID(),join(directory,'trace'),config.runtime.apiKey?[config.runtime.apiKey]:[]);
 const result=await runNaturalCourse({input,corpus,config,directory,maxModelCalls:calls,organization:validateOrganization(plan.organization),frozenMemory,evidenceRule:validateRule(plan.evidenceRule),collaboration:plan.collaboration===true,emit:trace.emit,signal:controller.signal,requestGate:journal.gate(input.id),...(simulatedReply?{humanReply:async()=>{
 if(observedQuestion)return undefined; observedQuestion=true;return simulatedReply.reply;
 }}:{}),...(fixture?{runtimeOptions:{createMockStream:courseFixture(corpus)}}:{})});freeze(join(directory,'output.json'),{...result,frozenMemorySha256:plan.frozenMemorySha256??null,interactionMode:simulatedReply?'simulated':'none',simulatedQuestionObserved:observedQuestion});journal.endAttempt(input.id,result.structuralDeliveryValid?'submitted':'failed',digest(readFileSync(join(directory,'output.json'))));freeze(join(directory,'journal-summary.json'),journal.snapshot());console.log(JSON.stringify({directory,kind:result.kind,structuralDeliveryValid:result.structuralDeliveryValid,semanticAcceptance:result.semanticAcceptance,calls:result.report.usage.modelCalls,http:result.httpAttempts,error:result.error}));
 }finally{journal.close();process.removeListener('SIGINT',cancel);process.removeListener('SIGTERM',cancel);}
}else throw Error('Use plan or run. Explicit --mock is required for fixture planning.');
