import { createAssistantMessageEventStream } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
import { contentHash } from '../../src/services/workspaces.js';

/** Deliberately scripted engineering actions; never selected by a live provider. No independent grader import. */
const copyBad='if (value === null || !Object.prototype.hasOwnProperty.call(d, x.from)) return {ok: false};';
const copyGood='if (!Object.prototype.hasOwnProperty.call(d, x.from)) return {ok: false};';
export const scriptedRuleCases:Record<string,{input:any;expected:any;oldText?:string;newText?:string}>={
 'ehelp-copy-01':{input:{document:{a:null},from:'a',to:'b'},expected:{ok:true,document:{a:null,b:null}},oldText:copyBad,newText:copyGood},
 'ehelp-range-01':{input:{value:5,lower:1,upper:5},expected:true,oldText:'x.value < x.upper',newText:'x.value <= x.upper'},
 'ehelp-dedupe-01':{input:['A','a','B'],expected:['A','B'],oldText:'m.set(s.toLowerCase(), s)',newText:'if (!m.has(s.toLowerCase())) m.set(s.toLowerCase(), s)'},
 'ehelp-parse-01':{input:'a:b:c',expected:{key:'a',value:'b:c'},oldText:"const p = s.split(':'); return {key: p[0], value: p[1]};",newText:"const i = s.indexOf(':'); return {key: s.slice(0,i), value: s.slice(i+1)};"},
 'ehelp-prefix-01':{input:{text:'prepreX',prefix:'pre'},expected:'preX'},
 'ehelp-clamp-01':{input:{value:-0.2,lower:-5,upper:5},expected:-1},
};
const packet=(prompt:string,key:string)=>JSON.parse(prompt.split(key)[1]!.split('\n')[0]!);
function reply(model:any,text:string,tool?:{name:string;arguments:any}){const stream=createAssistantMessageEventStream();const msg:any={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),content:tool?[{type:'toolCall',id:`tool-${Math.random()}`,...tool}]:[{type:'text',text}],stopReason:tool?'toolUse':'stop',usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};stream.push({type:'done',reason:msg.stopReason,message:msg});stream.end();return stream;}
export function evidenceFixture(scenario:'bug'|'clean'|'wrong-expected'|'decline'|'no-delivery'|'no-help'='bug'):NonNullable<PiRuntimeOptions['createMockStream']>{
 return(_agent,task)=>{
  let step=0;const spec=scriptedRuleCases[task.rootTaskId??task.id]!;
  const work=task.prompt.includes('OWNER_WORK_PACKET: ')?packet(task.prompt,'OWNER_WORK_PACKET: '):null;
  const inspect=task.prompt.includes('INSPECTION_PACKET: ')?packet(task.prompt,'INSPECTION_PACKET: '):null;
  return(model,ctx)=>{
   if(task.prompt.includes('VERIFY_BID_PACKET: '))return reply(model,JSON.stringify(scenario==='decline'?{action:'decline',reason:'No distinguishing check to contribute'}:{action:'bid',reason:'Can inspect the single public rule',plan:'Run one shared case and report actual execution'}));
   if(task.prompt.includes('ROUTE_PACKET: ')){const p=packet(task.prompt,'ROUTE_PACKET: ');return reply(model,JSON.stringify({expectedHash:p.draftHash,action:'finish',reason:'Try owner submission'}));}
   if(inspect){
    if(scenario==='no-delivery')return reply(model,'No authenticated observation returned.');
    if(step++===0)return reply(model,'',{name:'run_checks',arguments:{mode:'custom',expectedHash:inspect.targetHash,shareEvidence:true,cases:[{input:spec.input,expected:scenario==='wrong-expected'?{wrong:'agent hypothesis'}:spec.expected}]}});
    const result=ctx.messages.filter((m:any)=>m.role==='toolResult').at(-1) as any;
    const check=JSON.parse(result.content.find((x:any)=>x.type==='text').text).result;
    return reply(model,'',{name:'return_observation',arguments:{contractId:inspect.contractId,expectedHash:inspect.targetHash,status:check.passed===false?'suspected_counterexample':'not_reproduced',checkIds:[check.id],ruleId:inspect.question.ruleId,ruleBasis:'Interpret the explicitly named public rule; this expected value is my hypothesis.',summary:check.passed===false?'Observed output differs from my expected result.':'This supplied input did not reproduce a problem.'}});
   }
   if(work){
    const initial=work.source.includes('/* source existence guard */');
    if(initial){
     if(step++===0)return reply(model,'',{name:'edit_file',arguments:{baseHash:work.draftHash,operationId:`guard-${task.id}`,mode:'replace_exact',oldText:'/* source existence guard */',text:['clean','wrong-expected','no-help'].includes(scenario)?copyGood:copyBad}});
     const source=work.source.replace('/* source existence guard */',['clean','wrong-expected','no-help'].includes(scenario)?copyGood:copyBad),hash=contentHash(source);
     if(step===2)return reply(model,'',{name:'run_checks',arguments:{expectedHash:hash,mode:'public'}});
     if(scenario==='no-help')return reply(model,'',{name:'check_submit',arguments:{expectedHash:hash}});
     return reply(model,'',{name:'yield_work',arguments:{expectedHash:hash,intent:'request_check',question:{question:'My copy implementation passes public cases. Is a present null source wrongly treated as absent?',ruleId:'R-null',progress:'Implemented the own-key guard and checked positive and absent cases.',tried:['Public positive-value and absent-key cases']}}});
    }
    const delivery=work.reports.at(-1),needsPatch=!!spec.oldText&&work.source.includes(spec.oldText)&&scenario!=='wrong-expected';
    const code=needsPatch?work.source.replace(spec.oldText,spec.newText):work.source;
    const actions:{name:string;arguments:any}[]=[];
    if(delivery)actions.push({name:'respond_to_observation',arguments:{deliveryId:delivery.id,expectedHash:work.draftHash,action:needsPatch?'adopt':'retain',reason:needsPatch?'The source-bound actual result contradicts the named public rule; apply one local correction.':'The actual result matches the public rule, or the supplied expected value is not supported. Preserve my draft.'}});
    else actions.push({name:'run_checks',arguments:{mode:'custom',expectedHash:work.draftHash,shareEvidence:true,cases:[{input:spec.input,expected:spec.expected}]}});
    if(needsPatch)actions.push({name:'edit_file',arguments:{baseHash:work.draftHash,operationId:`local-${task.id}`,mode:'replace_exact',oldText:spec.oldText,text:spec.newText}});
    actions.push({name:'run_checks',arguments:{mode:'custom',expectedHash:contentHash(code),shareEvidence:true,cases:[{input:spec.input,expected:spec.expected}]}});
    actions.push({name:'run_checks',arguments:{mode:'public',expectedHash:contentHash(code)}});
    actions.push({name:'check_submit',arguments:{expectedHash:contentHash(code)}});
    return reply(model,'',actions[step++]??actions.at(-1));
   }
   return reply(model,'Unrecognized explicit engineering fixture unit');
  };
 };
}
