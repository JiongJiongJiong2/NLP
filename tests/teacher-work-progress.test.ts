import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {novelWorkProgress} from '../src/strategies/jionglehe/teacher-full/work-progress.js';
import type {AgentToolReceipt} from '../src/strategies/jionglehe/teacher-full/runtime.js';
const receipt=(id:string,taskId:string,extra:Partial<AgentToolReceipt>={}):AgentToolReceipt=>({id,taskId,agentId:'dev',stageId:'task-1',orderId:'w1',mode:'work',toolName:'sandbox_exec',arguments:{command:'npm test'},result:{exitCode:1,stdout:'actual failure'},observedAt:id,...extra});
test('new observed failure is progress, IDs and foreign scopes cannot inflate it',()=>{
 const first=receipt('a','old');
 assert.deepEqual(novelWorkProgress([first,receipt('b','now')],'now','dev','task-1','w1'),[]);
 assert.deepEqual(novelWorkProgress([first,receipt('b','now',{result:{exitCode:1,stdout:'different failure'}}),receipt('c','now',{orderId:'other'})],'now','dev','task-1','w1'),['b']);
});
test('unchanged file content is not progress',()=>{
 const content='same'; const sha256=createHash('sha256').update(content).digest('hex');
 const write=receipt('w','now',{toolName:'sandbox_write',arguments:{path:'a',content},privateFilesBefore:[{path:'a',sha256,bytes:4}]});
 assert.deepEqual(novelWorkProgress([write],'now','dev','task-1','w1'),[]);
 assert.deepEqual(novelWorkProgress([{...write,arguments:{path:'a',content:'changed'}}],'now','dev','task-1','w1'),['w']);
});

 test('production result content duplicates details without creating novelty; publications use content identity',()=>{
 const shape=(elapsedMs:number)=>({content:[{type:'text',text:JSON.stringify({exitCode:1,stdout:'fail',elapsedMs})}],details:{exitCode:1,stdout:'fail',elapsedMs}});
 assert.deepEqual(novelWorkProgress([receipt('a','old',{result:shape(1)}),receipt('b','now',{result:shape(8)})],'now','dev','task-1','w1'),[]);
 const pub=(version:number)=>({content:[{type:'text',text:'published '+version}],details:[{path:'app',sha256:'a'.repeat(64),bytes:10,version,publicationId:'pub'+version,publishedAt:String(version)}]});
 assert.deepEqual(novelWorkProgress([receipt('a','old',{toolName:'publish_artifacts',result:pub(1)}),receipt('b','now',{toolName:'publish_artifacts',result:pub(2)})],'now','dev','task-1','w1'),[]);
 });
 test('partial checklist advances count once without invented passing verdicts',()=>{
 const row=(id:string,taskId:string,remaining:string[])=>receipt(id,taskId,{toolName:'acceptance_checklist',arguments:{checks:[{id:'item',status:'failed',evidence:['receipt:real'],message:'observed failure'}]},result:{content:[],details:{invalid:[],remaining}}});
 assert.deepEqual(novelWorkProgress([row('a','old',['x','y']),row('b','now',['y']),row('c','now',['y'])],'now','dev','task-1','w1'),['b']);
 });
