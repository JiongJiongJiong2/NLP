import {test} from 'node:test';
import assert from 'node:assert/strict';
import {decideGap,type GapState} from '../src/strategies/bounty/text-evidence/policy-v2.js';
import { mkdtempSync,rmSync,readFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { EvidenceSessionV2 } from '../src/strategies/bounty/text-evidence/session-v2.js';
import { canonical,digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import { textToolsV2 } from '../src/strategies/bounty/text-evidence/tools-v2.js';
import { loadTextTask } from '../evaluation/adapters/text-evidence.js';
import { runEvidenceAttemptV2,type PrefixEnvelopeV2 } from '../evaluation/need-evidence-run.js';
import { needEvidenceFixture } from '../evaluation/fixtures/need-evidence-scripted.js';
import { parseConfig } from '../src/config.js';
import { verifyAttempt } from '../evaluation/text-evidence-io.js';
import { EvidenceMemoryV2,type HistoryObservationV2 } from '../src/strategies/bounty/text-evidence/memory-v2.js';
const load=()=>loadTextTask('evaluation/fixtures/text-evidence-v1/complement-task.json','evaluation/fixtures/text-evidence-v1/complement-corpus.json');
const temporary=(t:any)=>{const path=mkdtempSync(join(tmpdir(),'need-evidence-'));t.after(()=>rmSync(path,{recursive:true,force:true}));return path;};
const base=():GapState=>({action:'request_peer',targets:['t1'],helpers:['B'],requests:0,
 accesses:[{id:'read1',kind:'read',targetId:'t1'}],
 gap:{targetId:'t1',question:'Which condition completes this implication?',helperId:'B',judgment:'unknown',kind:'missing_premise',accessIds:['read1'],knownPremise:'Mode A is enabled',missingRelation:'Mode A implies reconnect requirement'},
 remaining:{calls:20,ms:600000,tools:96,dispatches:10}});
test('v2 requires an owner request with a bound observable gap and preserves final reserve',()=>{
 assert.equal(decideGap(base()).dispatch,true);
 for(const action of ['finalize','continue_self','stop'] as const){const s=base();s.action=action;assert.equal(decideGap(s).dispatch,false);}
 const s=base();s.gap!.accessIds=['other-private-read'];assert.equal(decideGap(s).reason,'unbound_access');
 const low=base();low.remaining.calls=9;assert.equal(decideGap(low).reason,'preserve_final_reserve');
 const repeat=base();repeat.requests=1;assert.equal(decideGap(repeat).reason,'request_limit');
 const bridge=base();bridge.targets=['t1','t2'];bridge.gap!.targetId='t2';assert.equal(decideGap(bridge).dispatch,true);
});
test('v2 conflict and exhausted-search gates reject unsupported self descriptions',()=>{
 const s=base();s.gap!.kind='source_conflict';assert.equal(decideGap(s).dispatch,false);
 s.accesses=[...s.accesses,{id:'read2',kind:'read',targetId:'t1'}];s.gap!.accessIds.push('read2');assert.equal(decideGap(s).dispatch,true);
 s.gap!.kind='search_exhausted';s.accesses=[{id:'q1',kind:'search',targetId:'t1',query:'alpha'},{id:'q2',kind:'search',targetId:'t1',query:' ALPHA '}];
 s.gap!.accessIds=['q1','q2'];assert.equal(decideGap(s).dispatch,false);
 s.accesses[1]!.query='beta';assert.equal(decideGap(s).dispatch,true);
});
test('v2 checkpoint imports exactly the owner observations, remaps access IDs, and denies tampering/private reads',t=>{
 const {task,corpus}=load(),root=temporary(t),create=(name:string)=>new EvidenceSessionV2(task,corpus,'A',['A','B','C'],()=>{},join(root,name));
 const s=create('prefix');s.register('prefix-unit','A','research');
 const q1=s.searchFor('A','prefix-unit','t2','unknown alpha',0),q2=s.searchFor('A','prefix-unit','t2','unknown beta',0);
 s.readFor('A','prefix-unit','t1',[{docId:'d1',passageId:'p1'}]);
 s.save('A','prefix-unit',{coveredTargetIds:['t1'],seenEvidenceIds:['d1/p1'],pending:['Find a criterion'],draft:'Private owner hypothesis'});
 s.endV2('A','prefix-unit',{action:'request_peer',reason:'Criterion missing',targetId:'t2',question:'Which criterion applies?',desired:'find_support',
  gap:{targetId:'t2',question:'Which criterion applies?',helperId:'B',judgment:'unknown',kind:'search_exhausted',accessIds:[q1.queryId,q2.queryId]}});
 const cp=s.exportCheckpoint('prefix-unit'),a=create('C'),b=create('V');
 const restoredA=a.restoreCheckpoint(cp),restoredB=b.restoreCheckpoint(cp);
 assert.equal(restoredA.gap!.accessIds.length,2);assert.notEqual(restoredA.gap!.accessIds[0],q1.queryId);
 assert.deepEqual(a.audit().accesses.map(x=>x.data),b.audit().accesses.map(x=>x.data));
 assert.notEqual(a.publicKey,s.publicKey);assert.notEqual(b.publicKey,a.publicKey);
 const request=b.neutralRequest('t2','Which criterion applies?','find_support');
 assert.doesNotMatch(JSON.stringify(request),/Private owner hypothesis|Find a criterion/);
 const packet=b.packet('B','helper',request);assert.equal(packet.privateProgress,null);assert.deepEqual(packet.ownRecentAccesses,[]);assert.deepEqual(packet.deliveries,[]);
 assert.deepEqual(textToolsV2(b,'B','blind','helper').map(t=>t.name),['search_corpus','read_passage','decline_evidence','return_evidence']);
 const bad=structuredClone(cp);bad.progress!.draft='tampered';assert.throws(()=>create('bad').restoreCheckpoint(bad),/IDENTITY/);
 const forged=structuredClone(cp);forged.accesses[0]!.actor='B';const {semanticSha256:_,...content}=forged;forged.semanticSha256=digest(canonical(content));
 assert.throws(()=>create('private').restoreCheckpoint(forged),/PRIVATE_ACCESS/);
 assert.throws(()=>a.restoreCheckpoint(cp),/IDENTITY/);
 assert.throws(()=>b.read('B','checkpoint-import',[{docId:'d1',passageId:'p1'}]),/SCOPE/);
 assert.equal(restoredB.action!.action,'request_peer');
 assert.equal(b.packet('A','research').unresolvedGap!.judgment,'unknown');
 assert.equal(b.packet('A','research').unresolvedGap!.question,'Which criterion applies?');
 assert.equal(b.packet('B','helper',request).unresolvedGap,null);
 const incomplete=create('incomplete');incomplete.register('incomplete-owner','A','research');
 incomplete.searchFor('A','incomplete-owner','t1','Aster',0);
 const noYield=incomplete.exportCheckpoint('incomplete-owner');assert.equal(noYield.action,null);
 const recovered=create('recovered');recovered.restoreCheckpoint(noYield);assert.equal(recovered.audit().accesses.length,1);
});
test('v2 actual Pi prefix/suffix uses seeded whole-root budgets and produces sealed roots for all workflow outcomes',async t=>{
 const root=temporary(t),config=parseConfig(JSON.parse(readFileSync('configs/bounty/need-evidence-mock-v2.json','utf8')),{});
 const prefix=await runEvidenceAttemptV2({...load(),config,method:'prefix',directory:join(root,'prefix'),fixture:needEvidenceFixture()});
 const cp=JSON.parse(readFileSync(join(root,'prefix/checkpoint.json'),'utf8')) as PrefixEnvelopeV2;
 assert.equal(cp.usage.modelCalls,3);assert.equal(prefix.output.answer,null);
 const c=await runEvidenceAttemptV2({...load(),config,method:'C',checkpoint:cp,directory:join(root,'C'),fixture:needEvidenceFixture()});
 assert.ok(c.output.answer);assert.ok(c.output.phases.every(p=>p.actor==='A'));
 for(const scenario of ['deliver','decline','negative','wrong','invalid-root']){
  const directory=join(root,scenario),v=await runEvidenceAttemptV2({...load(),config,method:'V',checkpoint:cp,directory,fixture:needEvidenceFixture(scenario)});
  verifyAttempt(directory);assert.equal(v.output.usage.httpAttempts,0);assert.equal(v.output.usage.actualLogicalCalls+cp.usage.modelCalls,v.output.usage.logicalCalls);
  assert.ok(v.output.usage.logicalCalls<=20);assert.equal(v.output.audit.units.filter(([,u]:any)=>u.kind==='final').length,1);
  assert.equal(!!v.output.answer,scenario!=='invalid-root');
  if(scenario==='decline'){assert.equal(v.output.audit.refusals.length,1);assert.equal(v.output.audit.deliveries.length,0);}
  if(scenario==='negative')assert.equal(v.output.audit.deliveries[0]!.status,'no_evidence_found');
  if(scenario==='wrong')assert.equal(v.output.audit.responses[0]!.action,'reject');
  const blind=v.output.packets.find(p=>p.phase==='helper')!;
  const packet=JSON.parse((blind.prompt as string).split('TEXT_EVIDENCE_PACKET\n')[1]!);
  assert.equal(packet.privateProgress,null);assert.deepEqual(packet.ownRecentAccesses,[]);assert.deepEqual(packet.accessBindings,[]);
 }
 const direct=await runEvidenceAttemptV2({...load(),config,method:'W',directory:join(root,'direct'),fixture:needEvidenceFixture('direct')});
 assert.ok(direct.output.answer);assert.equal(direct.output.audit.requests.length,0);
 const self=await runEvidenceAttemptV2({...load(),config,method:'R',checkpoint:cp,directory:join(root,'R'),fixture:needEvidenceFixture()});
 const peer=await runEvidenceAttemptV2({...load(),config,method:'V',checkpoint:cp,directory:join(root,'H'),fixture:needEvidenceFixture()});
 assert.ok(self.output.answer);assert.ok(self.output.phases.every(p=>p.actor==='A'));
 const normalize=(value:any):any=>{
  if(typeof value==='string')return value.replace(/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/g,'<nonce>');
  if(Array.isArray(value))return value.map(normalize);
  if(value&&typeof value==='object')return Object.fromEntries(Object.entries(value).filter(([k])=>k!=='remainingMs').map(([k,v])=>[k,k==='actor'?'<actor>':normalize(v)]));
  return value;
 };
 const projected=(o:any)=>o.packets.map((p:any)=>({phase:p.phase,systemPrompt:p.systemPrompt,tools:p.tools,packet:normalize(JSON.parse(p.prompt.split('TEXT_EVIDENCE_PACKET\n')[1]))}));
 assert.deepEqual(projected(self.output),projected(peer.output));
 assert.equal(self.output.usage.logicalCalls,peer.output.usage.logicalCalls);
});
test('single-actor blind review cannot expose undelivered reads or edit the owner state',t=>{
 const {task,corpus}=load(),s=new EvidenceSessionV2(task,corpus,'A',['A','B'],()=>{},temporary(t));
 s.register('owner','A','research');s.readFor('A','owner','t1',[{docId:'d1',passageId:'p1'}]);
 const request=s.neutralRequest('t2','Which criterion applies?','find_support');s.allowOwnerBlindReview=true;s.register('blind-self','A','helper',request);
 const read=s.readFor('A','blind-self','t2',[{docId:'d2',passageId:'p1'}]);
 assert.throws(()=>s.save('A','blind-self',{coveredTargetIds:['t2'],seenEvidenceIds:[],pending:[],draft:'overwrite'}),/CANNOT_EDIT_OWNER/);
 assert.equal(s.packet('A','research').ownRecentAccesses.length,1);assert.equal(s.accessBindings().length,1);
 const answer={version:'text-evidence-answer-v1',taskId:task.id,corpusSha256:corpus.sha256,targets:task.targets.map((t,i)=>({targetId:t.id,label:'supported',evidenceRefs:[corpus.read({docId:i?'d2':'d1',passageId:'p1'}).reference],explanation:'Read criterion'}))};
 assert.throws(()=>s.validate(answer),/BLIND_PRIVATE_READ_NOT_DELIVERED/);
 const d=JSON.parse(s.deliver('A','blind-self',{requestId:request.requestId,targetHash:request.targetHash,status:'evidence_found',evidence:[{reference:read.passages[0]!.reference,relation:'supports',explanation:'The criterion is stated.'}],queryIds:[read.queryId],summary:'Read criterion'}).answer);
 assert.throws(()=>s.respond('A','blind-self',{deliveryId:d.id,targetHash:d.targetHash,action:'adopt',reason:'Cannot self-write owner response from the blind unit'}),/OWNER_REQUIRED/);
 s.respond('A','owner',{deliveryId:d.id,targetHash:d.targetHash,action:'adopt',reason:'Explicitly accept source after handoff'});assert.deepEqual(s.validate(answer),answer);
});
test('v2 repeated response is idempotent but conflicts, stale versions, cancellation and cross-unit delivery are denied',t=>{
 const {task,corpus}=load(),s=new EvidenceSessionV2(task,corpus,'A',['A','B'],()=>{},temporary(t));
 s.register('owner','A','research');const request=s.neutralRequest('t2','Read the criterion','find_support');s.register('helper','B','helper',request);
 const read=s.readFor('B','helper','t2',[{docId:'d2',passageId:'p1'}]);
 const input={requestId:request.requestId,targetHash:request.targetHash,status:'evidence_found',evidence:[{reference:read.passages[0]!.reference,relation:'supports',explanation:'Read criterion'}],queryIds:[read.queryId],summary:'Read official criterion'};
 s.register('other','B','helper',request);assert.throws(()=>s.deliver('B','other',input),/PRIVATE_ACCESS/);
 const report=JSON.parse(s.deliver('B','helper',input).answer),response={deliveryId:report.id,targetHash:report.targetHash,action:'adopt',reason:'Criterion applies'};
 assert.equal(JSON.parse(s.deliver('B','helper',input).answer).id,report.id);assert.equal(s.audit().deliveries.length,1);
 assert.throws(()=>s.deliver('B','helper',{...input,summary:'conflicting edit'}),/CONFLICTING_DELIVERY/);
 s.respond('A','owner',response);s.respond('A','owner',response);assert.equal(s.audit().responses.length,1);
 assert.throws(()=>s.respond('A','owner',{...response,action:'reject'}),/CONFLICTING/);
 assert.throws(()=>s.respond('A','owner',{...response,targetHash:'0'.repeat(64)}),/CONFLICTING/);
 s.cancel('owner','cancelled');assert.throws(()=>s.respond('A','owner',response),/CANCELLED/);
 s.cancel('other','cancelled');assert.throws(()=>s.decline('B','other','Cannot proceed'),/CANCELLED/);
 s.register('declined','B','helper',request);const own=s.readFor('B','declined','t2',[{docId:'d2',passageId:'p1'}]);
 const refusal=s.decline('B','declined','Unable to commit to a verdict');assert.deepEqual(s.decline('B','declined','Unable to commit to a verdict'),refusal);
 assert.throws(()=>s.decline('B','declined','Changed reason'),/CONFLICTING_DECLINE/);
 assert.throws(()=>s.deliver('B','declined',{...input,queryIds:[own.queryId]}),/DECLINED_UNIT/);
});
test('v2 can return a genuine counterexample despite a support direction and owner can use it',async t=>{
 const loaded=loadTextTask('evaluation/fixtures/text-evidence-v1/conflict-duplicate-task.json','evaluation/fixtures/text-evidence-v1/conflict-duplicate-corpus.json'),
  config=parseConfig(JSON.parse(readFileSync('configs/bounty/need-evidence-mock-v2.json','utf8')),{});
 const {output}=await runEvidenceAttemptV2({...loaded,config,method:'W',directory:temporary(t),fixture:needEvidenceFixture('counterevidence')});
 assert.ok(output.answer);assert.equal(output.audit.deliveries[0]!.evidence[0]!.relation,'contradicts');
 assert.equal(output.audit.responses[0]!.action,'adopt');assert.equal((output.answer as any).targets.find((t:any)=>t.targetId==='t2').label,'refuted');
});
test('v2 memory derives from actual allowlisted query events, crosses tasks privately, changes a query and can retire',async t=>{
 const root=temporary(t),loaded=load(),history:HistoryObservationV2[]=[],historyTask={...loaded.task,id:'isolated-history-01',split:'history' as const};
 const s=new EvidenceSessionV2(historyTask,loaded.corpus,'A',['A','B'],(type,data)=>{
  if(type==='member.bounty.text_evidence.search')history.push({taskId:historyTask.id,eventId:data.queryId as string,actor:data.actor as string,kind:'search',query:data.query as string,total:data.total as number});
 },join(root,'history'));
 s.register('history-owner','A','research');
 const request=s.neutralRequest('t2','Search for criterion','find_support');s.register('history-helper','B','helper',request);
 for(const [actor,unit] of [['A','history-owner'],['B','history-helper']]){
  for(const query of ['absent-code-alpha','absent-code-beta','Boreal sensor specification'])s.searchFor(actor!,unit!,'t2',query,0);
 }
 s.close();const store=new EvidenceMemoryV2(join(root,'memory.json'),history);
 for(const actor of ['A','B'])store.deriveQueryExpansion(actor,historyTask.id,history.filter(e=>e.actor===actor).map(e=>e.eventId));
 assert.equal((await store.search('two evidence searches','A')).length,1);
 assert.equal((await store.search('two evidence searches','C')).length,0);
 await assert.rejects(store.put({id:'forged',scope:'private',ownerAgentId:'A',content:'claim',sourceTaskIds:['history-forged']}),/OBSERVED/);
 assert.throws(()=>store.deriveQueryExpansion('A','history-fabricated',history.filter(e=>e.actor==='A').map(e=>e.eventId)),/NOT_OBSERVED/);
 const next=new EvidenceSessionV2({...loaded.task,id:'separate-transfer-02'},loaded.corpus,'A',['A','B'],()=>{},join(root,'transfer'));
 next.register('next-owner','A','research');
 const cold='absent-code-alpha',retrieved=await store.search('two evidence searches','A');
 const changed=retrieved.length?'Boreal sensor specification':cold;
 const result=next.searchFor('A','next-owner','t2',changed,0);assert.notEqual(changed,cold);assert.ok(result.total>0);
 assert.equal(retrieved[0]!.sourceTaskIds[0],historyTask.id);
 const nextRequest=next.neutralRequest('t2','Find the public criterion.','find_support');next.register('next-helper','B','helper',nextRequest);
 const bMemory=await store.search('two evidence searches','B'),bQuery=bMemory.length?'Boreal sensor specification':cold;
 assert.notEqual(bQuery,cold);assert.ok(next.searchFor('B','next-helper','t2',bQuery,0).total>0);
 const actorBRule=(await store.search('two evidence searches','B'))[0]!;
 store.retire(actorBRule.id,'B');assert.equal((await store.search('two evidence searches','B')).length,0);
 assert.equal((await store.search('two evidence searches','A')).length,1);next.close();
 const feedback:HistoryObservationV2[]=[],lateTask={...historyTask,id:'isolated-history-feedback-03'},late=new EvidenceSessionV2(lateTask,loaded.corpus,'A',['A','B'],(type,data)=>{
  if(type==='member.bounty.text_evidence.search')feedback.push({taskId:lateTask.id,eventId:data.queryId as string,actor:data.actor as string,kind:'search',query:data.query as string,total:data.total as number});
 },join(root,'failed-reuse'));
 late.register('later-helper','A','research');
 for(const query of ['Cyp','Cp'])late.searchFor('A','later-helper','t2',query,0);
 const laterMemory=await store.search('two evidence searches','A');
 const changedLater=laterMemory.length?'Cypress':'Cyp';assert.notEqual(changedLater,'Cyp');
 late.searchFor('A','later-helper','t2',changedLater,0);late.close();
 // Memory was already written and retrieved before the later actual query was changed.
 const reopened=new EvidenceMemoryV2(join(root,'memory.json'),[...history,...feedback]);
 assert.throws(()=>reopened.retireAfterFailedReuse(retrieved[0]!.id,'B',feedback.map(e=>e.eventId)),/NOT_OBSERVED/);
 reopened.retireAfterFailedReuse(retrieved[0]!.id,'A',feedback.map(e=>e.eventId));assert.equal((await reopened.search('two evidence searches','A')).length,0);
 assert.match(readFileSync(join(root,'memory.json.events.jsonl'),'utf8'),/retire-after-observed-zero-hit-reuse/);
 // This asserts an event-to-action engineering loop, not real-model learning or transfer accuracy.
});
