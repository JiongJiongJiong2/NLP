import { locateSourceExcerpt, selectRepairCheck } from '../src/scenarios/mid-test/stage-delivery.js';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAdapter } from '../examples/scenario-mediator-delivery-v6.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { applyAuthorEdits, collectAuthorFile } from '../src/strategies/mediator/author-file.js';
import type { StageContext } from '../src/scenarios/contracts.js';
import { emptyUsage } from '../src/core/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { browserAvailable, captureSoftware, checkSoftwarePage } from '../src/scenarios/mid-test/browser-acceptance.js';

// Synthetic browser fixture for exercising the verifier. Only the test runner reads this file.
function fixture() {
  const inputs = ['user','date','start','end','from','to'].map(id=>'<input data-testid="'+id+'">').join('');
  const buttons = ['check','book','report'].map(id=>'<button data-testid="'+id+'">'+id+'</button>').join('');
  return '<html><body>'+inputs+buttons+'<select data-testid="room"><option>A</option><option>B</option><option>C</option></select>'+
    '<span data-testid="availability">?</span><div id="records"></div><div id="stats"></div>'+
    '<span data-testid="peak-day"></span><span data-testid="peak-hour"></span><svg data-testid="usage-chart" width="80" height="20"><rect width="50" height="10"/></svg><script>'+ `
const el=id=>document.querySelector('[data-testid="'+id+'"]'), val=id=>el(id).value;
let records=JSON.parse(localStorage.getItem('fixture-records')||'[]');
const draft=()=>Object.fromEntries(['user','date','start','end','room'].map(k=>[k,val(k)]));
const busy=x=>records.some(r=>r.room===x.room && r.date===x.date && r.status==='active' && x.start<r.end && r.start<x.end);
function draw(){
 const box=document.getElementById('records');box.replaceChildren();
 for(const r of records){
  const row=document.createElement('div');Object.assign(row.dataset,{owner:r.user,date:r.date,room:r.room,start:r.start,status:r.status});
  row.textContent=r.user+' '+r.status;
  if(r.status==='active'){const btn=document.createElement('button');btn.dataset.testid='cancel';btn.textContent='cancel';
  btn.onclick=()=>{if(r.user===val('user')){r.status='cancelled';save()}};row.append(btn)}
  box.append(row);
 }
}
function save(){localStorage.setItem('fixture-records',JSON.stringify(records));draw()}
el('check').onclick=()=>{el('availability').textContent=busy(draft())?'Busy':'Available'};
el('book').onclick=()=>{const r=draft();if(!busy(r)){records.push({...r,status:'active'});save()}};
el('report').onclick=()=>{
 const filtered=records.filter(r=>r.date>=val('from') && r.date<=val('to'));
 const box=document.getElementById('stats');box.replaceChildren();
 const minutes=s=>Number(s.slice(0,2))*60+Number(s.slice(3));
 for(const room of ['A','B','C']){
  const rr=filtered.filter(r=>r.room===room),active=rr.filter(r=>r.status==='active');
  const cancelled=rr.length-active.length;
  const values=[active.length,active.reduce((n,r)=>n+(minutes(r.end)-minutes(r.start))/60,0),rr.length?100*cancelled/rr.length:0];
  const row=document.createElement('div');row.dataset.summary=room;
  ['active','hours','cancel-rate'].forEach((id,i)=>{const v=document.createElement('span');v.dataset.metric=id;v.textContent=values[i];row.append(v)});
  box.append(row);
 }
 const active=filtered.filter(r=>r.status==='active');
 document.querySelector('svg rect').setAttribute('width',String(10+active.length*12));
 const peak=k=>{const tally={};for(const r of active)tally[r[k]]=(tally[r[k]]||0)+1;return Object.keys(tally).sort((a,b)=>tally[b]-tally[a])[0]||'-'};
 el('peak-day').textContent=peak('date');el('peak-hour').textContent=peak('start');
};
draw();`+'</script></body></html>';
}

test('real browser checks the complete stage, including persistence and upgrade from prior files', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-browser-fixture-')));
  ws.write('entry.html',fixture());
  const previous=captureSoftware(ws,'entry.html');
  const receipt=await checkSoftwarePage(ws,'entry.html','task-2',undefined,previous);
  assert.deepEqual(receipt.checks.filter(c=>c.result!=='passed'),[]);
  assert.equal(receipt.checks.length,11);
  assert.ok(receipt.previousFiles?.['entry.html']);
});

test('fixing input validation cannot hide lost records or incorrect cancellation statistics', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-browser-negative-')));
  ws.write('entry.html',fixture().replace("localStorage.setItem('fixture-records',JSON.stringify(records));","")
    .replace("const cancelled=rr.length-active.length;","const cancelled=records.length-rr.length;")
    .replace("const r=draft();if(!busy(r))","const r=draft();if(r.user.trim() && !busy(r))"));
  const receipt=await checkSoftwarePage(ws,'entry.html','task-2');
  assert.equal(receipt.checks.find(c=>c.name.startsWith('Persist actual'))?.result,'failed');
  assert.ok(receipt.checks.some(c=>c.name.startsWith('Per-room counts') && c.result==='failed'));
});

test('a static chart blocks delivery even if the numeric summaries are correct', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-chart-negative-')));
  ws.write('entry.html',fixture().replace('10+active.length*12','42'));
  const receipt=await checkSoftwarePage(ws,'entry.html','task-2');
  assert.equal(receipt.checks.find(c=>c.name.startsWith('Per-room counts'))?.result,'passed');
  assert.match(receipt.checks.find(c=>c.name.startsWith('Date range excludes'))?.detail ?? '', /Chart image did not change/);
});

test('mediator forwards observed failures and holds a local repair that leaves the dashboard wrong', {skip:!browserAvailable()}, async()=>{
  const {pack,hash}=loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario=pack.scenarios.find(s=>s.id==='software')!;
  const config=parseConfig(readJson('configs/mock.json'));
  config.outputDir=mkdtempSync(join(tmpdir(),'mediator-acceptance-integration-'));
  const repairPrompts: string[]=[];
  const {report}=await runScenario(config,scenario,createAdapter(),{
    packId:pack.id,packVersion:pack.version,packSha256:hash,systemId:'fixture',protocol:'mock-plumbing',informationCutoff:'2026-11-15',
    human:async()=>'fixture', runtimeFactory:tools=>({async execute(agent,task){
      const second=task.id.startsWith('task-2'),repair=task.prompt.startsWith('Repair the actual');
      let answer='Fixture notes.';
      if(task.prompt.startsWith('Build the stage') || repair){
        if(repair) repairPrompts.push(task.prompt.split('Current original request:')[0]!);
        let html=fixture();
        if(!second && !repair) html=html.replace("localStorage.setItem('fixture-records',JSON.stringify(records));",'');
        if(second){
          html=html.replace('10+active.length*12','42');
          if(repair) html=html.replace('if(!busy(r))','if(r.user.trim() && !busy(r))');
        }
        await tools.find(t=>t.name==='write_artifact')!.execute('fixture-write',{path:'entry.html',content:html});
      }
      if(task.prompt.startsWith('Review the actual') || task.prompt.startsWith('Recheck the original')) answer='REVIEWED entry.html\nFixture endorsement.';
      if(task.prompt.startsWith('Mediate the author') || task.prompt.startsWith('Close the stage')) answer='SUBMIT';
      return {taskId:task.id,agentId:agent.id,status:'success',answer,elapsedMs:0,usage:{...emptyUsage(),modelCalls:1}};
    }})
  });
  assert.equal(report.stages[0]!.execution,'completed',report.stages[0]!.error);
  assert.match(repairPrompts[0]!,/Persist actual records across reload/);
  assert.match(repairPrompts[1]!,/Chart image did not change/);
  assert.equal(report.stages[1]!.execution,'failed');
  assert.match(report.stages[1]!.error ?? '',/Chart image did not change/);
});

test('semantic labels, buttons and ordinary HTML tables support both stages and upgrade without test IDs', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-native-ui-')));
  let html=fixture().replaceAll('data-testid="','id="native-')
    .replace("document.querySelector('[id=\"native-'+id+'\"]')","document.getElementById('native-'+id)")
    .replace('id="native-user"', 'id="native-user" aria-label="Your name"')
    .replace('id="native-room"', 'id="native-room" aria-label="Meeting Room"');
  for(const key of ['date','start','end','from','to','peak-day','peak-hour','usage-chart']){
    const label=key.replace('peak-','peak ').replace('usage-','usage ');
    html=html.replace('id="native-'+key+'"','id="native-'+key+'" aria-label="'+label+'"');
  }
  html=html.replace('id="native-availability"', 'id="availability"').replace("el('availability').textContent", "document.getElementById('availability').textContent")
    .replace('<div id="records"></div>', '<table><tbody id="records"></tbody></table>')
    .replace("const row=document.createElement('div');Object.assign(row.dataset,{owner:r.user,date:r.date,room:r.room,start:r.start,status:r.status});", "const row=document.createElement('tr');")
    .replace("row.textContent=r.user+' '+r.status;", "for(const x of [r.user,'Room '+r.room,r.date,r.start,r.status])row.insertCell().textContent=x;")
    .replace("btn.dataset.testid='cancel';","")
    .replace('<div id="stats"></div>','<table><thead><tr><th>Room</th><th>Active Bookings</th><th>Reserved Hours</th><th>Cancellation Rate</th></tr></thead><tbody id="stats"></tbody></table>')
    .replace("const row=document.createElement('div');row.dataset.summary=room;","const row=document.createElement('tr');row.insertCell().textContent='Room '+room;")
    .replace("const v=document.createElement('span');v.dataset.metric=id;v.textContent=values[i];row.append(v)","row.insertCell().textContent=values[i]");
  ws.write('native.html',html);
  const receipt=await checkSoftwarePage(ws,'native.html','task-2',undefined,captureSoftware(ws,'native.html'));
  assert.deepEqual(receipt.checks.filter(c=>c.result!=='passed'),[]);
});

test('an overlap defect does not contaminate the independent owner cancellation probe', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-isolated-cancel-')));
  ws.write('entry.html',fixture().replace('if(!busy(r)){records.push','{records.push'));
  const receipt=await checkSoftwarePage(ws,'entry.html','task-1');
  assert.equal(receipt.checks.find(c=>c.name.startsWith('Reject overlap'))?.result,'failed');
  assert.equal(receipt.checks.find(c=>c.name.startsWith('Owner cancellation'))?.result,'passed');
});

test('developer edits must match one unique original block before they change the file', async()=>{
  const workspace=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-author-edit-')));
  const original='<html><body>same same and unique</body></html>';
  workspace.write('entry.html',original);
  const edits=['same','unique'];
  const ctx={workspace, async execute(){
    assert.equal(workspace.read('entry.html'),original);
    return {status:'success',answer:['BEGIN_OLD',edits.shift(),'END_OLD','BEGIN_NEW','fixed','END_NEW'].join('\n')};
  }} as unknown as StageContext;
  await collectAuthorFile(ctx,'dev','entry.html','Repair this file.',true);
  assert.equal(workspace.read('entry.html'),original.replace('unique','fixed'));
});

test('availability shown in an alert is inspected, including incorrect results', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-dialog-')));
  const html=fixture().replace('<span data-testid="availability">?</span>','')
    .replace("el('availability').textContent=busy(draft())?'Busy':'Available'", "alert(busy(draft())?'Busy':'Available')");
  ws.write('entry.html',html);
  const receipt=await checkSoftwarePage(ws,'entry.html','task-1');
  assert.ok(receipt.checks.every(c=>c.result==='passed'));
  ws.write('entry.html',html.replace("alert(busy(draft())?'Busy':'Available')","alert('Busy')"));
  const rejected=await checkSoftwarePage(ws,'entry.html','task-1');
  assert.match(rejected.checks[0]!.detail,/expected available, observed busy/);
});

test('an author can retry a truncated reply and submit a single plain Markdown document', async () => {
  const workspace = new ArtifactWorkspace(mkdtempSync(join(tmpdir(), 'mediator-markdown-')));
  const article = '# Author submission\n\nFinal source-grounded body.';
  const replies = [
    {status:'failed', error:'Model output token limit reached before completion', answer:'# Partial'},
    {status:'success', answer:article},
  ];
  const ctx = {workspace, async execute(_id: string, prompt: string) {
    if (replies.length === 1) assert.match(prompt,/truncated/);
    return replies.shift();
  }} as unknown as StageContext;
  await collectAuthorFile(ctx,'reporter','report.md','Submit your report');
  assert.equal(workspace.read('report.md'), article);
});

test('collect a single complete developer HTML fence, rejecting ambiguous or fragmentary replies first', async()=>{
  const workspace=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-fenced-html-')));
  const html='<html><body>actual revision</body></html>';
  const fence=(body:string)=>['```html',body,'```'].join('\n');
  for(const invalid of [fence('<div>fragment</div>'),fence(html)+'\n'+fence(html)]) {
    const replies=[invalid, 'Updated file:\n'+fence(html)+'\nOpen it locally.'];
    const ctx={workspace,async execute(){return {status:'success',answer:replies.shift()};}} as unknown as StageContext;
    const name=invalid.startsWith(fence(html))?'ambiguous.html':'fragment.html';
    await collectAuthorFile(ctx,'dev',name,'Deliver');
    assert.equal(replies.length,0);
    assert.equal(workspace.read(name),html);
  }
});

test('QA detects a Cancel action changing a different row of the same owner', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-wrong-row-')));
  const html=fixture().replace("r.status='cancelled';save()","records.find(b=>b.user===r.user && b.status==='active').status='cancelled';save()");
  ws.write('entry.html',html);
  const receipt=await checkSoftwarePage(ws,'entry.html','task-1');
  assert.match(receipt.checks.find(c=>c.name.startsWith('Owner cancellation'))?.detail ?? '',/after clicking Cancel on the same owner/);
});

test('a reservation form may clear its fields after booking and cancellation', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-clear-fields-')));
  const html=fixture().replace("r.status='cancelled';save()", "r.status='cancelled';save();el('date').value=''")
    .replace("records.push({...r,status:'active'});save()", "records.push({...r,status:'active'});save();el('user').value=''")
    .replace("busy(draft())?'Busy':'Available'","!val('date')?'Enter a date':busy(draft())?'Busy':'Available'");
  ws.write('entry.html',html);
  const receipt=await checkSoftwarePage(ws,'entry.html','task-1');
  assert.ok(receipt.checks.every(check=>check.result==='passed'));
});

test('cancellation receipt distinguishes a retained cancelled row from a stale availability decision', {skip:!browserAvailable()}, async()=>{
  const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-cancel-reader-')));
  ws.write('entry.html',fixture().replace("r.status==='active' && x.start<r.end","x.start<r.end"));
  const receipt=await checkSoftwarePage(ws,'entry.html','task-1');
  const failure=receipt.checks.find(check=>check.name.startsWith('Owner cancellation'));
  assert.equal(failure?.result,'failed');
  assert.match(failure?.detail ?? '',/expected available, observed busy/);
  assert.match(failure?.observations?.at(-1) ?? '',/clicked row is visibly cancelled/);
});

test('QA source references preserve original code and ignore only line-edge whitespace',()=>{
  const source='  const x = records.some(r =>\n    r.active);';
  assert.equal(locateSourceExcerpt(source,'const x = records.some(r =>\nr.active);'),source);
  assert.equal(locateSourceExcerpt(source,'const x = records.some(r =>\n!r.active);'),undefined);
  assert.equal(locateSourceExcerpt(source+'\n'+source,'const x = records.some(r =>\nr.active);'),undefined);
});

test('multiple developer edits refer to the original revision and apply atomically',()=>{
  const base='first: aaa; second: bbb';
  assert.equal(applyAuthorEdits(base,[{old:'bbb',new:'!'},{old:'aaa',new:'bbb'}]),'first: bbb; second: !');
  assert.equal(applyAuthorEdits(base,[{old:'first',new:'X'},{old:'missing',new:'Y'}]),undefined);
  assert.equal(applyAuthorEdits(base,[{old:'first',new:'X'},{old:'irst',new:'Y'}]),undefined);
});

test('QA detects enclosing overlap and stale availability after editing the form', {skip:!browserAvailable()}, async()=>{
  for (const bug of ['enclosing','stale']) {
    const ws=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-overlap-')));
    const html=bug==='enclosing'
      ? fixture().replace('x.start<r.end && r.start<x.end','x.start>=r.start && x.start<r.end')
      : fixture().replace('if(!busy(r)){records.push',"if(el('availability').textContent==='Available'){records.push");
    ws.write('entry.html',html);
    const check=(await checkSoftwarePage(ws,'entry.html','task-1')).checks.find(c=>c.name.startsWith('Reject overlap'));
    assert.equal(check?.result,'failed');
    assert.match(check?.observations?.join('\n') ?? '', bug==='enclosing' ? /08:30–10:30/ : /No second Check was clicked.*final action is Book/);
  }
});

test('focused repair rotates across outstanding checks and preserves completed checks',()=>{
  const checks = [
    {name:'blocked',result:'unverified',detail:''},
    {name:'overlap',result:'failed',detail:''},
    {name:'owner',result:'failed',detail:''},
    {name:'reload',result:'passed',detail:''},
  ] as const;
  const tried = new Map<string,number>();
  assert.equal(selectRepairCheck([...checks],tried)?.name,'overlap');
  tried.set('overlap',1);
  assert.equal(selectRepairCheck([...checks],tried)?.name,'owner');
  for (const check of checks) tried.set(check.name,2);
  assert.equal(selectRepairCheck([...checks],tried),undefined);
});

test('developer edit in a single Markdown fence is collected from its exact original block', async()=>{
  const workspace=new ArtifactWorkspace(mkdtempSync(join(tmpdir(),'mediator-fenced-edit-')));
  workspace.write('entry.html','<html><body>draft</body></html>');
  const reply=['My edit:', '```html','BEGIN_OLD','draft','END_OLD','BEGIN_NEW','revised','END_NEW','```','Retest it.'].join('\n');
  const ctx={workspace,execute:async()=>({status:'success',answer:reply})} as unknown as StageContext;
  await collectAuthorFile(ctx,'dev','entry.html','Repair',true);
  assert.equal(workspace.read('entry.html'),'<html><body>revised</body></html>');
});

test('a complete Markdown submission survives an empty trailing file envelope', async () => {
  const workspace = new ArtifactWorkspace(mkdtempSync(join(tmpdir(), 'mediator-empty-marker-')));
  const proposal = '# Proposal\n\nThe allocation is sourced and fully stated.';
  const ctx = {
    workspace,
    async execute() { return {status:'success', answer:proposal+'\n\nBEGIN_FILE\nEND_FILE'}; },
  } as unknown as StageContext;
  await collectAuthorFile(ctx,'research','proposal.md','Submit your proposal');
  assert.equal(workspace.read('proposal.md'),proposal);
});
