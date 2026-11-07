import { randomUUID } from 'node:crypto';
import type { CollaborationStrategy, ResourceAccount, TaskResult } from '../../core/contracts.js';
import { emptyUsage } from '../../core/contracts.js';
import { contentHash } from '../../services/workspaces.js';
import { ArtifactService } from '../../services/artifacts.js';
import { ArtifactRuntime } from '../../runtime/artifact-runtime.js';
import { VerificationSession } from './verification-session.js';
import { RouteSchema, verificationProfile as defaults, verificationVersion, type RuleQuestion } from './verification-protocol.js';
import { BidDecisionSchema, parseDecision } from './v2-protocol.js';

export type EvidenceMode='normal'|'evaluation-self'|'evaluation-peer';
export function verificationGate(budget:ResourceAccount,peers:number,profile=defaults){
 const r=budget.snapshot(),needed={calls:peers+profile.inspectionCalls+profile.ownerReserveCalls,dispatches:peers+2,tools:10,ms:peers*profile.decisionMs+profile.inspectionMs+profile.ownerReserveMs};
 return{allowed:r.remainingCalls>=needed.calls&&r.remainingDispatches>=needed.dispatches&&r.remainingTools>=needed.tools&&r.remainingMs>=needed.ms,
  reasons:[...(r.remainingCalls<needed.calls?['calls']:[]),...(r.remainingDispatches<needed.dispatches?['dispatches']:[]),...(r.remainingTools<needed.tools?['tools']:[]),...(r.remainingMs<needed.ms?['time']:[])],needed,remaining:r};
}
export function createEvidenceStrategy(service:ArtifactService,runtime:ArtifactRuntime,session:VerificationSession,options:{mode?:EvidenceMode;question?:RuleQuestion;designatedHelper?:string;profile?:typeof defaults;publicHistory?:unknown}={}):CollaborationStrategy{
 const profile=options.profile??defaults,mode=options.mode??'normal';
 if(mode!=='normal'&&!options.question)throw new Error('Evaluation branches require an explicit neutral checkpoint question');
 return{id:`bounty.${verificationVersion}.${mode}`,async run(c){
  const root=c.tasks[0]!,owner=c.agents[0]!.id,budget=c.budget!,baseHash=contentHash(service.files.read(owner));let rounds=0,requests=0,lastOutcome:unknown=null;
  const failure=(reason:string):TaskResult=>({taskId:root.id,agentId:owner,status:'failed',answer:'',error:reason,elapsedMs:0,usage:emptyUsage()});
  const state=()=>({draftHash:contentHash(service.files.read(owner)),source:service.files.read(owner),publicExamples:service.files.publicCases,
   reports:session.evidenceForOwner(),publicHistory:options.publicHistory??null,lastOutcome,rounds,requests,resources:budget.snapshot(),mode});
  const work=async()=>{
   const id=`owner-work-${randomUUID()}`;service.grant({actor:owner,workUnitId:id,scope:'root',goalId:root.id,baseHash});
   runtime.planned.set(id,{kind:'work',calls:Math.min(profile.workCalls,budget.snapshot().remainingCalls),wallMs:profile.workMs,outputTokens:profile.outputTokens,
    systemPrompt:'Continue YOUR existing draft. You own edits and final submission. Check specific public rules; other agents expectations are hypotheses. You may yield with one concrete uncertainty, inspect yourself, request a peer, or submit when ready. Do not restart the task without need.',
    createTools:(a,t,ctx)=>[...service.tools(a.id,t.id,ctx.budget).map(tool=>tool.name!=='check_submit'?tool:{...tool,execute:async(...args:Parameters<typeof tool.execute>)=>{session.requireOwnerResponses();return tool.execute(...args);}}),...session.ownerTools(a.id,t.id)]});
   return c.execute({...root,id,rootTaskId:root.id,outputKind:'text',prompt:`${root.prompt}\nOWNER_WORK_PACKET: ${JSON.stringify(state())}\nUse respond_to_observation for explicit adopt/reject/retain/uncertain when evidence is present, then edit locally or preserve your draft. Recheck after edits, and use check_submit for YOUR root. yield_work returns this work round without a root receipt. The root does not end on a peer observation.`},c.agents[0]!);
  };
  const inspect=async(q:RuleQuestion,peer:boolean)=>{
   const bidders=peer&&!options.designatedHelper?c.agents.slice(1):[];
   const gate=verificationGate(budget,bidders.length,profile);c.emit('member.bounty.verification.scheduling',{choice:peer?'peer':'self',gate,sourceHash:contentHash(service.files.read(owner)),question:q});
   if(!gate.allowed){lastOutcome={kind:'resource_denied',...gate};return;}
   const id=`inspect-${randomUUID()}`;let actor=owner,contractId:string;
   if(peer){
    requests++;budget.consumeTool();const contract=session.post(q,contentHash(service.files.read(owner)));contractId=contract.id;
    const willing:string[]=[];
    for(const bidder of bidders){
     const bidId=`verify-bid-${randomUUID()}`;runtime.planned.set(bidId,{kind:'decision',calls:1,wallMs:profile.decisionMs,outputTokens:profile.outputTokens,systemPrompt:'Decide only whether to inspect the named public rule. Do not solve or rewrite the program. Voluntary bid or decline, strict JSON.'});
     const result=await c.execute({...root,id:bidId,rootTaskId:root.id,outputKind:'text',prompt:`Schema: ${JSON.stringify(BidDecisionSchema)}\nVERIFY_BID_PACKET: ${JSON.stringify({contract,question:q,source:service.files.read(owner),publicExamples:service.files.publicCases,resources:budget.snapshot()})}`},bidder);
     try{const bid=parseDecision(BidDecisionSchema,result.answer);c.emit('member.bounty.verification.bid',{actor:bidder.id,contractId,...bid});if(bid.action==='bid')willing.push(bidder.id);}catch{c.emit('member.bounty.verification.bid_failed',{actor:bidder.id,contractId,error:result.error??'invalid_bid'});}
    }
    actor=options.designatedHelper??willing[0]??'';
    if(!actor){const row=session.ledger.get(contractId);session.ledger.cancel(contractId,row.version,'No willing verifier');lastOutcome={kind:'no_willing_helper',contractId};c.emit('member.bounty.verification.no_helper',lastOutcome as any);return;}
    if(!c.agents.some(a=>a.id===actor)||actor===owner)throw new Error('Invalid designated helper');
    budget.consumeTool();await session.assign(contractId,actor,id,q,profile.inspectionMs+5000,c.signal);
   }else{budget.consumeTool();contractId=session.assignSelf(id,q,profile.inspectionMs+5000);}
   const targetHash=contentHash(service.files.read(actor));
   runtime.planned.set(id,{kind:'inspection',calls:profile.inspectionCalls,wallMs:profile.inspectionMs,outputTokens:profile.outputTokens,
    systemPrompt:'Verify ONLY the named rule on the supplied immutable version. You are a read-only inspector, not a replacement implementer. Design a distinguishing input, use run_checks with shareEvidence=true, and return_observation once. Expected values are your interpretation of the public spec. A non-reproduction or insufficient-information report is allowed. Do not audit the whole program.',
    createTools:(a,t,ctx)=>session.inspectionTools(a.id,t.id,ctx.budget!)});
   const result=await c.execute({...root,id,rootTaskId:root.id,outputKind:'text',prompt:`${root.prompt}\nINSPECTION_PACKET: ${JSON.stringify({version:verificationVersion,contractId,actor,targetHash,question:q,publicHistory:options.publicHistory??null,source:service.files.read(actor),publicExamples:service.files.publicCases,resources:budget.snapshot(),inspectionMode:peer?'peer':'self'})}`},c.agents.find(a=>a.id===actor)!);
   if(result.workUnit?.kind!=='observation'){session.cancel(id,result.error??'No authenticated observation was returned');lastOutcome={kind:'no_delivery',contractId,error:result.error??'response_without_observation'};}
   else lastOutcome={kind:'delivered',contractId,receiptId:result.workUnit.id};
   c.emit('member.bounty.verification.owner_resumes',{ownerHash:contentHash(service.files.read(owner)),lastOutcome,evidence:session.evidenceForOwner(),resources:budget.snapshot(),rootCompleted:false});
  };
  try{
   if(mode!=='normal')await inspect(options.question!,mode==='evaluation-peer');
   while(!c.signal?.aborted&&budget.snapshot().remainingCalls>0&&budget.snapshot().remainingDispatches>0&&rounds++<profile.maxRounds){
    const result=await work();
    if(result.artifact)return[c.completeArtifact!(root.id,result.artifact)];
    const yielded=session.yieldFor(result.taskId);
    if(yielded){
     c.emit('member.bounty.verification.owner_choice',{source:'work_tool',action:yielded.intent,sourceHash:yielded.expectedHash,question:yielded.question,resources:budget.snapshot()});
     if(yielded.intent==='stop')return[failure('Owner stopped')];
     if(yielded.intent==='continue')continue;
     if(yielded.intent==='request_check'&&requests>=profile.maxRequests){lastOutcome={kind:'request_limit'};continue;}
     await inspect(yielded.question,yielded.intent==='request_check');continue;
    }
    if(budget.snapshot().remainingCalls===0)break;
    const id=`owner-route-${randomUUID()}`;runtime.planned.set(id,{kind:'decision',calls:1,wallMs:profile.decisionMs,outputTokens:profile.outputTokens,
     systemPrompt:'Choose only the next action from the current draft and remaining resources. A specific rule question is required for self_check/request_check. Return schema JSON.'});
    const decision=await c.execute({...root,id,rootTaskId:root.id,outputKind:'text',prompt:`${root.prompt}\nSchema: ${JSON.stringify(RouteSchema)}\nROUTE_PACKET: ${JSON.stringify(state())}`},c.agents[0]!);
    let choice;try{choice=parseDecision(RouteSchema,decision.answer);if(choice.expectedHash!==contentHash(service.files.read(owner)))throw new Error('stale');}catch{lastOutcome={kind:'route_protocol_failure',error:decision.error};continue;}
    c.emit('member.bounty.verification.owner_choice',{source:'route',...choice,resources:budget.snapshot()});
    if(choice.action==='stop')return[failure('Owner stopped')];
    if(choice.action==='finish'){try{session.requireOwnerResponses();}catch{lastOutcome={kind:'owner_response_required'};continue;}const unit=`owner-finish-${randomUUID()}`;service.grant({actor:owner,workUnitId:unit,scope:'root',goalId:root.id,baseHash});budget.consumeTool();const committed=await service.submit(owner,unit,choice.expectedHash,c.signal,budget);if(committed.receipt)return[c.completeArtifact!(root.id,committed.receipt)];}
    if(['self_check','request_check'].includes(choice.action)&&choice.question){if(choice.action==='request_check'&&requests>=profile.maxRequests){lastOutcome={kind:'request_limit'};continue;}await inspect(choice.question,choice.action==='request_check');}
   }
   return[failure(c.signal?.aborted?'Root cancelled':'Root resources or work-round limit exhausted')];
  }finally{session.close();}
 }};
}
