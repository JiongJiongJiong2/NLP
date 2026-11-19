import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createAdapter } from '../examples/scenario-mediator-delivery-v6.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { emptyUsage } from '../src/core/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { browserAvailable, captureSoftware, checkSoftwarePage } from '../src/strategies/mediator/browser-acceptance.js';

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
