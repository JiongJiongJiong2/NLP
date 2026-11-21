import test from 'node:test';
import assert from 'node:assert/strict';
import {currentOrderInspection,scopedPeerReviewInstruction,plausiblePeerExecution} from '../src/strategies/jionglehe/teacher-full/review-scope.js';
import type {AgentToolReceipt} from '../src/strategies/jionglehe/teacher-full/runtime.js';

test('current order review rejects A receipts after B import until B retest',()=>{
  const receipt:AgentToolReceipt={id:'r',taskId:'review-b',stageId:'s',agentId:'qa',orderId:'dev',mode:'review',toolName:'sandbox_exec',arguments:{argv:['node','app.js'],cwd:'.'},result:{details:{exitCode:0,timedOut:false}},observedAt:'now',privateFilesBefore:[{path:'app.js',sha256:'A',bytes:1}]};
  const input={files:[{path:'app.js',sha256:'B',version:2}],imports:[{path:'app.js',targetPath:'app.js',sha256:'B',version:2}],receipts:[{...receipt,id:'import',toolName:'import_artifacts',arguments:{artifacts:[{path:'app.js',version:2}]},result:{details:[{agentId:'qa',path:'app.js',targetPath:'app.js',sha256:'B',version:2}]}},receipt],reviewer:'qa',orderId:'dev',taskIds:['review-b'],executable:true};
  assert.equal(currentOrderInspection(input),false);
  receipt.privateFilesBefore=[{path:'app.js',sha256:'B',bytes:1}];
  assert.equal(currentOrderInspection(input),true);
  assert.equal(currentOrderInspection({...input,taskIds:['another-order']}),false);
  assert.equal(currentOrderInspection({...input,imports:[]}),false);
  const currentImport=input.receipts[0]!;
  assert.equal(currentOrderInspection({...input,receipts:[{...currentImport,result:{details:[{agentId:'qa',path:'app.js',targetPath:'app.js',sha256:'A',version:1}]}},receipt]}),false);
  assert.equal(plausiblePeerExecution({...receipt,arguments:{argv:['ls','-la']}}),false);
  assert.equal(plausiblePeerExecution({...receipt,result:{details:{exitCode:1,timedOut:false}}}),false);
  assert.equal(plausiblePeerExecution({...receipt,toolName:'browser_run',result:{details:{execution:'completed',passed:false,assertions:2}}}),false);
  const browser={...receipt,toolName:'browser_run',result:{details:{execution:'completed',passed:true,assertions:2,serviceId:'own-b'}}};
  const service={...receipt,id:'start',toolName:'sandbox_start_service',result:{details:{id:'own-b'}}};
  assert.equal(currentOrderInspection({...input,receipts:[currentImport,browser]}),false,'an unbound service cannot certify B');
  assert.equal(currentOrderInspection({...input,receipts:[currentImport,{...service,agentId:'dev'},browser]}),false,'creator service cannot certify reviewer version');
  assert.equal(currentOrderInspection({...input,receipts:[currentImport,{...service,privateFilesBefore:[{path:'app.js',sha256:'A',bytes:1}]},browser]}),false,'service started on A cannot certify B');
  assert.equal(currentOrderInspection({...input,receipts:[currentImport,service,browser]}),true);
});
test('news peer scope leaves final testing with its original owner',()=>{
  const prompt=scopedPeerReviewInstruction({id:'article',owner:'writer',reviewer:'editor',goal:'Draft article',acceptance:'Cited draft',dependsOn:[]});
  assert.match(prompt,/ONLY current order article/);
  assert.match(prompt,/original final tester still owns every original final requirement unchanged/);
  assert.match(prompt,/Do not require future orders/);
});
