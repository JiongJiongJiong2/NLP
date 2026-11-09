import { randomUUID } from 'node:crypto';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
/** Synthetic branch plumbing only; never a model performance result. */
export function needEvidenceFixture(scenario='deliver',delayMs=0):NonNullable<PiRuntimeOptions['createMockStream']>{
 return (_agent,task)=>{
  const p=JSON.parse(task.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]!);let step=0;
  return async (model,context)=>{
   if(delayMs)await new Promise(resolve=>setTimeout(resolve,delayMs));
   const reply=(text:string,tools:{name:string;arguments:any}[]=[])=>{
    const stream=createAssistantMessageEventStream(),message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
     content:tools.length?tools.map(t=>({type:'toolCall',id:randomUUID(),...t})):[{type:'text',text}],stopReason:tools.length?'toolUse':'stop',
     usage:{input:0,output:0,totalTokens:0,cacheRead:0,cacheWrite:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
    stream.push({type:'done',reason:message.stopReason,message});stream.end();return stream;
   };
   const tool=(name:string,args:any)=>reply('',[{name,arguments:args}]);
   const results=context.messages.filter((m:any)=>m.role==='toolResult').flatMap((m:any)=>{try{return[JSON.parse(m.content.find((x:any)=>x.type==='text').text)];}catch{return[];}});
   const reads=results.flatMap((x:any)=>x.passages??[]),logs=results.filter((x:any)=>x.queryId).map((x:any)=>x.queryId);
   const refs=[{docId:'d1',passageId:'p1'},{docId:'d2',passageId:'p1'}];
   const initial=!p.privateProgress;
   if(p.kind==='research'){
    if(scenario==='no-decision')return reply('No structured decision was formed.');
    if(scenario==='reinterpret-known'&&initial){
     if(step++===0)return tool('read_passage',{targetId:'t2',references:refs});
     return reply('',[{name:'save_progress',arguments:{coveredTargetIds:['t1'],seenEvidenceIds:['d1/p1','d2/p1'],pending:['Resolve whether the known criterion satisfies t2.'],draft:'Typed t2 judgment remains unknown; no prior wrong answer is asserted.'}},
      {name:'end_research',arguments:{action:'request_peer',reason:'Need an independent interpretation of the read criterion.',targetId:'t2',question:'Does the official Boreal criterion meet the public threshold?',desired:'find_support',gap:{targetId:'t2',question:'Does the official Boreal criterion meet the public threshold?',helperId:'B',judgment:'unknown',kind:'missing_premise',knownPremise:'The official calibration criterion is read.',missingRelation:'Whether the stated criterion meets the public threshold.',accessIds:logs}}}]);
    }
    if(scenario==='continue-first'&&initial)return reply('',[{name:'save_progress',arguments:{coveredTargetIds:[],seenEvidenceIds:[],pending:['Continue ordinary research.'],draft:'No peer request yet.'}},{name:'end_research',arguments:{action:'continue_self',reason:'Continue within the same observation allowance.'}}]);
    if(initial&&scenario!=='direct'){
     if(step++<2)return tool('search_corpus',{targetId:'t2',query:step===1?'missing-criterion-alpha':'missing-criterion-beta'});
     return reply('',[{name:'save_progress',arguments:{coveredTargetIds:[],seenEvidenceIds:[],pending:['Need the calibration criterion.'],draft:'Current t2 judgment unknown.'}},
      {name:'end_research',arguments:{action:'request_peer',reason:'Two different attempts have not located the criterion.',targetId:'t2',question:'What calibration criterion applies to Boreal?',desired:'find_support',
       gap:{targetId:'t2',question:'What calibration criterion applies to Boreal?',helperId:'B',judgment:'unknown',kind:'search_exhausted',accessIds:logs}}}]);
    }
    if(step++===0)return tool('read_passage',{targetId:'t1',references:refs});
    return reply('',[{name:'save_progress',arguments:{coveredTargetIds:['t1','t2'],seenEvidenceIds:[],pending:[],draft:'Read both public specifications.'}},
     {name:'end_research',arguments:{action:'finalize',reason:'Finish directly using the evidence.'}}]);
   }
   if(p.kind==='helper'){
    if(scenario==='no-delivery')return reply('No formal report submitted.');
    if(scenario==='malformed')return tool('return_evidence',{requestId:p.request.requestId});
    if(scenario==='decline')return tool('decline_evidence',{reason:'Unable to resolve this request within the available expertise.'});
    if(step++===0)return tool('search_corpus',{targetId:'t2',query:scenario==='negative'?'no-such-criterion':'Boreal sensor specification'});
    if(step===2&&scenario!=='negative')return tool('read_passage',{targetId:'t2',references:[{docId:scenario==='wrong'?'d3':'d2',passageId:'p1'}]});
    return tool('return_evidence',{requestId:p.request.requestId,targetHash:p.request.targetHash,status:scenario==='negative'?'no_evidence_found':'evidence_found',
     evidence:reads.map((x:any)=>({reference:x.reference,relation:scenario==='counterevidence'?'contradicts':'supports',explanation:scenario==='wrong'?'Red colour proves calibration.':scenario==='counterevidence'?'The official error exceeds the permitted maximum.':scenario==='reinterpret-known'?'The official error is within the at-most threshold in the public question; resolve the uncertain comparison as supported.':'The passage states the criterion.'})),queryIds:logs,summary:'Synthetic report; semantic quality not certified.'});
   }
   if(scenario==='invalid-root')return reply('Unstructured draft');
   if(step++===0){
    const responses=p.deliveries.filter((d:any)=>!p.responses.some((r:any)=>r.deliveryId===d.id)).map((d:any)=>({name:'respond_to_evidence',arguments:{deliveryId:d.id,targetHash:d.targetHash,
     action:scenario==='wrong'?'reject':d.status==='evidence_found'?'adopt':'unresolved',reason:scenario==='wrong'?'Colour does not prove calibration.':'Evaluate this report in scope.'}}));
    return reply('',[...responses,{name:'read_passage',arguments:{targetId:'t1',references:refs}}]);
   }
   const answer={version:'text-evidence-answer-v1',taskId:p.task.id,corpusSha256:p.task.corpusSha256,targets:refs.map((r,i)=>({targetId:`t${i+1}`,label:scenario==='both-wrong'||scenario==='partial-wrong'&&i===0||scenario==='counterevidence'&&i===1?'refuted':'supported',
    evidenceRefs:[reads.find((x:any)=>x.reference.docId===r.docId).reference],explanation:scenario==='counterevidence'&&i===1?'The controlling official error exceeds the allowed maximum.':'The public specification meets the requested threshold.'}))};
   if(step===2){const {version:_,...input}=answer;return tool('validate_answer',input);}
   return reply(JSON.stringify(answer));
  };
 };
}
