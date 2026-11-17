import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { HumanInbox } from '../src/strategies/jionglehe/teacher-full/human.js';

function fixture(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),'teacher-full-human-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
test('cancelled human wait keeps the exact pending request and resumes after a real reply',async t=>{
  const root=fixture(t);const controller=new AbortController();
  const first=new HumanInbox(root,{pollIntervalMs:10,onPending:()=>controller.abort(new Error('Operator suspended'))});
  const question={requestId:'goal-risk',question:'What is your investment horizon?',stageId:'task-1',agentId:'marketing',context:{scenario:'fund'}};
  await assert.rejects(first.request(question,controller.signal),/abort/i);
  assert.equal(first.pending().length,1);
  assert.equal(first.pending()[0]!.question,question.question);
  const resumed=new HumanInbox(root,{pollIntervalMs:10});
  resumed.answer('goal-risk','Five years, moderate risk.');
  const reply=await resumed.request(question);
  assert.equal(reply.answer,'Five years, moderate risk.');
  assert.equal(reply.source,'human');
  assert.equal(resumed.pending().length,0);
  const events=readFileSync(join(root,'wait-events.jsonl'),'utf8').trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(events.map(event=>event.event),['started','cancelled','started','answered']);
  assert.ok(events.every(event=>event.elapsedMs>=0));
});
test('active inbox accepts an external reply file and records waiting separately',async t=>{
  const root=fixture(t);
  const inbox=new HumanInbox(root,{pollIntervalMs:10,onPending:request=>{
    setTimeout(()=>writeFileSync(join(root,'replies',request.requestId+'.json'),JSON.stringify({
      requestId:request.requestId,answer:'Use English for the campus newsletter.',source:'human',answeredAt:new Date().toISOString()
    })),25);
  }});
  const reply=await inbox.request({requestId:'news-language',question:'Which language should the newsletter use?',stageId:'task-1'});
  assert.ok(reply.waitMs>=20);
  assert.equal(reply.answer,'Use English for the campus newsletter.');
  assert.equal(inbox.pending().length,0);
});
test('reply acknowledgement waits for the host answer-write lock without losing the answer',async t=>{
  const root=fixture(t);
  const inbox=new HumanInbox(root,{pollIntervalMs:10,onPending:request=>{
    const lock=join(root,'requests',request.requestId+'.lock');
    writeFileSync(lock,'host answer update');
    writeFileSync(join(root,'replies',request.requestId+'.json'),JSON.stringify({
      requestId:request.requestId,answer:'Use the existing record statistics.',source:'human',answeredAt:new Date().toISOString()
    }));
    setTimeout(()=>unlinkSync(lock),50);
  }});
  const reply=await inbox.request({requestId:'locked-answer',question:'Which records should the dashboard use?'});
  assert.equal(reply.answer,'Use the existing record statistics.');
  assert.ok(reply.waitMs>=40);
  assert.equal(inbox.pending().length,0);
});
test('inbox never fabricates a reply and invalid replies keep the request pending',async t=>{
  const root=fixture(t);
  const inbox=new HumanInbox(root,{pollIntervalMs:10,onPending:request=>{
    writeFileSync(join(root,'replies',request.requestId+'.json'),JSON.stringify({requestId:'wrong-id',source:'human',answer:'made up',answeredAt:new Date().toISOString()}));
  }});
  await assert.rejects(inbox.request({requestId:'room-rule',question:'What room capacity rules apply?'}),/Invalid human reply/);
  assert.equal(inbox.pending().length,1);
});
test('request identity, answer immutability and safe filenames survive restart',async t=>{
  const root=fixture(t);const control=new AbortController();
  const inbox=new HumanInbox(root,{pollIntervalMs:10,onPending:()=>control.abort()});
  const question={requestId:'scope',question:'Which semiconductor segment should we emphasize?'};
  await assert.rejects(inbox.request(question,control.signal));
  assert.throws(()=>inbox.answer('../escape','answer'),/safe filename/);
  await assert.rejects(inbox.request({...question,question:'Different request'}),/reused/);
  inbox.answer('scope','Choose the research scope yourselves.');
  assert.equal(inbox.answer('scope','Choose the research scope yourselves.').answer,'Choose the research scope yourselves.');
  assert.throws(()=>inbox.answer('scope','Different answer'),/already answered/);
  writeFileSync(join(root,'replies','scope.json'),JSON.stringify({requestId:'scope',source:'human',answer:'Changed later',answeredAt:new Date().toISOString()}));
  await assert.rejects(new HumanInbox(root).request(question),/answer changed/);
});
test('pre-aborted request creates no pending question and responder returns real text',async t=>{
  const root=fixture(t);const inbox=new HumanInbox(root,{pollIntervalMs:10});
  await assert.rejects(inbox.request({question:'Never dispatched'},AbortSignal.abort()));
  assert.equal(inbox.pending().length,0);
  const replying=new HumanInbox(root,{pollIntervalMs:10,onPending:record=>inbox.answer(record.requestId,'One hour booking slots, please.')});
  const text=await replying.asResponder({scenario:'software'})({stageId:'task-1',text:'What is the booking granularity?'});
  assert.equal(text,'One hour booking slots, please.');
  assert.equal(replying.pending().length,0);
});
