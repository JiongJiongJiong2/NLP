import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { auditDataV2,goldPathV2 } from '../evaluation/need-evidence-data.js';
import { gradeAnswerV2,type SemanticReviewV2 } from '../evaluation/scorers/need-evidence.js';
import { decideDevelopmentV2,type GradeV2,type ContributionV2 } from '../evaluation/need-evidence-gates.js';
import { providerUsageCompleteV2 } from '../evaluation/need-evidence-usage.js';
test('complete token accounting requires all nonnegative integer provider fields and a consistent total',()=>{
 assert.equal(providerUsageCompleteV2({prompt_tokens:100,completion_tokens:20,total_tokens:120}),true);
 for(const usage of [null,{prompt_tokens:0,completion_tokens:0,total_tokens:0},{prompt_tokens:100,completion_tokens:20},{prompt_tokens:100,completion_tokens:-20,total_tokens:80},{prompt_tokens:100,completion_tokens:20,total_tokens:125}])assert.equal(providerUsageCompleteV2(usage),false);
});

test('v2 new D/E source spans, source families, task contracts and private evidence packages agree',()=>{
 const audit=auditDataV2();assert.equal(audit.rows.length,20);assert.equal(audit.targets,40);assert.equal(audit.passages,60);
 assert.equal(audit.rows.filter(r=>r.split==='D').length,8);assert.equal(audit.rows.filter(r=>r.split==='E').length,12);
 assert.equal(new Set(audit.rows.map(r=>r.family)).size,10);assert.equal(audit.realModelPreRuns,0);
});
test('v2 calibrated grading separates legal extra evidence, missing necessary evidence, labels and explanation review',()=>{
 const gold=JSON.parse(readFileSync(goldPathV2,'utf8')).tasks['ne2-oauth-evidence-02'];
 const ref=(docId:string,passageId:string)=>({docId,passageId,passageSha256:'not used in pure semantic calibration'});
 const answer={targets:[{targetId:'t1',label:'supported',evidenceRefs:[ref('rfc6749','p1'),ref('rfc6749','p2'),ref('rfc6750','p2'),ref('rfc6750','p1')],explanation:'Correct source-based explanation, compatible transport background.'},
  {targetId:'t2',label:'refuted',evidenceRefs:[ref('rfc6750','p1')],explanation:'Only one bearer transport method per request.'}]};
 const review:SemanticReviewV2={id:'calibration',reviewer:'offline calibration fixture, not a human review',blindToMethodAndCost:true,
  targets:['t1','t2'].map(targetId=>({targetId,semanticPass:true,alternativeEvidencePass:false,reason:'Hand-declared calibration case.'}))};
 const grade=()=>gradeAnswerV2('ne2-oauth-evidence-02',answer,gold,review);
 assert.ok(grade().every(t=>t.pass));assert.deepEqual(grade()[0]!.extraReferences,['rfc6750/p1']);
 answer.targets[0]!.evidenceRefs=answer.targets[0]!.evidenceRefs.filter(r=>r.docId!=='rfc6749'||r.passageId!=='p2');
 assert.equal(grade()[0]!.pass,false); // No missing premise is excused by a true background reference.
 answer.targets[0]!.evidenceRefs.push(ref('rfc6749','p2'));review.targets[0]!.semanticPass=false;
 assert.equal(grade()[0]!.pass,false); // A correct label and real quotes do not validate an incorrect explanation.
 review.targets[0]!.semanticPass=true;answer.targets[0]!.label='refuted';assert.equal(grade()[0]!.pass,false);
 assert.ok(gradeAnswerV2('ne2-oauth-evidence-02',answer,gold,undefined).every(t=>!t.pass));
});
test('v2 D gate stops on insufficient opportunities, redundancy, inverse outcomes, and equivalent strongest workflow',()=>{
 const grade=(id:string,family:string,pass:boolean,ms:number):GradeV2=>({taskId:id,family,rootPass:pass,elapsedMs:ms,usage:{logicalCalls:8},targets:[{targetId:'t1',pass}]});
 const points=Array.from({length:4},(_,i)=>({taskId:`p${i}`,family:`f${i%2}`,eligible:true,C:grade(`p${i}`,`f${i%2}`,false,100),V:grade(`p${i}`,`f${i%2}`,true,120)}));
 const contributions:ContributionV2[]=points.slice(0,2).map(p=>({taskId:p.taskId,targetId:'t1',category:'new_necessary_fact',verified:true,sourceChain:['source/p1'],beforeState:'frozen prefix',ownerUse:'root adopted necessary fact',priorVisibilityAudit:'all prefix observations checked',reviewer:'synthetic gate test'}));
 assert.equal(decideDevelopmentV2(points,contributions,true).decision,'STOP_EQUIVALENT_SINGLE_AGENT_WORKFLOW');
 assert.equal(decideDevelopmentV2(points.slice(0,3),contributions,true).decision,'STOP_D');
 assert.equal(decideDevelopmentV2(points,[],true).decision,'STOP_D');
 assert.equal(decideDevelopmentV2(points,contributions,false).decision,'STOP_D');
 points[0]!.C!.rootPass=true;points[0]!.C!.targets[0]!.pass=true;
 assert.equal(decideDevelopmentV2(points,contributions,true).gates.contributions,false);
 const unrun=structuredClone(points) as any;unrun[0].V.usage=null;unrun[0].V.elapsedMs=null;
 assert.equal(decideDevelopmentV2(unrun,contributions,false).gates.complete,false);
});
