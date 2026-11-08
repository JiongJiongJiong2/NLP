import { randomUUID } from 'node:crypto';
import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
/** Scripted actions, not model reasoning. No scorer or private annotation imports. */
function reply(model:any,text:string,tools:{name:string;arguments:any}[]=[]){
 const stream=createAssistantMessageEventStream(),message:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
 content:tools.length?tools.map(t=>({type:'toolCall',id:randomUUID(),...t})):[{type:'text',text}],stopReason:tools.length?'toolUse':'stop',
 usage:{input:0,output:0,totalTokens:0,cacheRead:0,cacheWrite:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
 stream.push({type:'done',reason:message.stopReason,message});stream.end();return stream;
}
export function textEvidenceFixture(scenario:string):NonNullable<PiRuntimeOptions['createMockStream']>{
 return(_agent,task)=>{
  const packet=JSON.parse(task.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]!),kind=packet.kind;let step=0;
  return(model,context)=>{
   const tool=(name:string,args:any)=>reply(model,'',[{name,arguments:args}]);
   const results=context.messages.filter((m:any)=>m.role==='toolResult').map((m:any)=>{try{return JSON.parse(m.content.find((p:any)=>p.type==='text').text);}catch{return{};}});
   const ref=(docId:string)=>({docId,passageId:'p1'});
   const logs=results.filter((r:any)=>r.queryId).map((r:any)=>r.queryId);
   const reads=results.flatMap((r:any)=>r.passages??[]);
   if(kind==='decision')return reply(model,JSON.stringify({accept:scenario!=='decline',reason:scenario==='decline'?'Decline the assigned search.':'Accept this specific evidence gap.'}));
   if(kind==='helper'){
    if(scenario==='no-delivery')return reply(model,'Stop without formal evidence delivery.');
    if(scenario==='malformed')return tool('return_evidence',{requestId:packet.request.requestId});
    if(step++===0)return tool('search_corpus',{query:scenario==='no-evidence'?'unrecorded-missing-qualification':'Boreal sensor specification'});
    if(step===2&&scenario!=='no-evidence')return tool('read_passage',{references:[ref(scenario==='wrong-interpretation'?'d3':'d2')]});
    return tool('return_evidence',{requestId:packet.request.requestId,targetHash:packet.request.targetHash,status:scenario==='no-evidence'?'no_evidence_found':'evidence_found',
     evidence:reads.map((r:any)=>({reference:r.reference,relation:scenario==='conflict-duplicate'?'contradicts':'supports',explanation:scenario==='wrong-interpretation'?'Red colour proves calibration accuracy.':'The specification states the calibration accuracy.'})),queryIds:logs,
     summary:scenario==='no-evidence'?'No relevant result in this recorded query scope.':scenario==='wrong-interpretation'?'The red sensor must meet the accuracy target.':'Found the requested accuracy specification.'});
   }
   if(kind==='research'){
    const initial=!packet.privateProgress;
    if(step++===0)return tool('search_corpus',{query:initial?(packet.memory?.length?'Aster sensor official specification':'Aster sensor specification'):'Boreal sensor specification'});
    if(step===2)return tool('read_passage',{references:[ref(initial?'d1':'d2')]});
    const actions:any[]=[];
    for(const d of packet.deliveries)if(!packet.responses.some((r:any)=>r.deliveryId===d.id))actions.push({name:'respond_to_evidence',arguments:{deliveryId:d.id,targetHash:d.targetHash,action:scenario==='wrong-interpretation'?'reject':d.status==='evidence_found'?'adopt':'unresolved',reason:scenario==='wrong-interpretation'?'Colour is unrelated to calibration accuracy.':'Consider the formal report within its stated scope.'}});
    actions.push({name:'save_progress',arguments:{coveredTargetIds:initial?['t1']:['t1','t2'],seenEvidenceIds:reads.map((r:any)=>`${r.reference.docId}/${r.reference.passageId}`),pending:initial?['Need Boreal accuracy evidence.']:[],draft:initial?'Aster meets its requirement. Boreal remains open.':'Rechecked the public specifications.'}});
    actions.push({name:'end_research',arguments:initial?{action:packet.method==='A'?'request_peer':'continue_self',targetId:'t2',question:'Does Boreal meet the stated calibration accuracy?',desired:'find_support',reason:'Aster read; Boreal evidence is missing.'}:{action:'finalize',reason:'Proceed to the real root final.'}});
    return reply(model,'',actions);
   }
   if(kind==='final'){
    if(scenario==='invalid-root')return reply(model,'Draft without valid JSON');
    if(step++===0){
     const tools:any[]=[];
     for(const d of packet.deliveries)if(!packet.responses.some((r:any)=>r.deliveryId===d.id))tools.push({name:'respond_to_evidence',arguments:{deliveryId:d.id,targetHash:d.targetHash,action:scenario==='wrong-interpretation'?'reject':d.status==='evidence_found'?'adopt':'unresolved',reason:scenario==='wrong-interpretation'?'Colour is not evidence of calibration.':'Account for the report within the frozen corpus.'}});
     tools.push({name:'read_passage',arguments:{references:[ref('d1'),ref('d2')]}});return reply(model,'',tools);
    }
    const own=[...packet.ownRecentAccesses.flatMap((r:any)=>r.data.passages??[]),...reads],find=(d:string)=>own.find((r:any)=>r.reference.docId===d).reference;
    const answer={version:'text-evidence-answer-v1',taskId:packet.task.id,corpusSha256:packet.task.corpusSha256,targets:[
     {targetId:'t1',label:'supported',evidenceRefs:[find('d1')],explanation:'Aster accuracy meets the public threshold.'},
     {targetId:'t2',label:scenario==='no-evidence'?'insufficient':scenario==='conflict-duplicate'?'refuted':'supported',evidenceRefs:scenario==='no-evidence'?[]:[find('d2')],
      explanation:scenario==='no-evidence'?'The frozen documents omit the required qualification.':scenario==='conflict-duplicate'?'The controlling official specification exceeds the allowed error.':'The official accuracy meets the stated limit.'}]};
    if(step===2)return tool('validate_answer',answer);
    return reply(model,JSON.stringify(answer));
   }
   return reply(model,'Unknown fixture phase');
  };
 };
}
