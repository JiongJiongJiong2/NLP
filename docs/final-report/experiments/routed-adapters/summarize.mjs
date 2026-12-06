import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const raw = resolve(here,'../../../../runs/final-report-routed-adapters-20261207');
const resultPath = join(here,'results.json');
const read = path => JSON.parse(readFileSync(path,'utf8'));
const jsonl = path => readFileSync(path,'utf8').trim().split(/\r?\n/).map(line => JSON.parse(line));
const sha = content => createHash('sha256').update(content).digest('hex');
const fileHash = path => sha(readFileSync(path));
const unique = entries => [...new Set(entries)];
const study = read(join(here,'study.json'));
const freeze = read(join(here,'preregistration.json'));
const verifyOnly = process.argv.includes('--verify');

function exact(bytes, expected) {
  if (bytes === null) return false;
  try { return isDeepStrictEqual(JSON.parse(bytes),expected); } catch { return false; }
}
function verify(report) {
  assert.equal(report.preregistrationSha256,fileHash(join(here,'preregistration.json')));
  assert.equal(freeze.sources['docs/final-report/experiments/routed-adapters/study.json'],fileHash(join(here,'study.json')));
  assert.equal(report.sessions.length,4);
  for (const c of study.cases) {
    const arms = report.sessions.filter(s => s.case === c.id);
    assert.equal(arms.length,2);
    assert.equal(unique(arms.map(a => a.owner)).length,2);
    assert.equal(arms.filter(a => a.routed).length,1);
    for (const arm of arms) {
      assert.equal(arm.routed, arm.owner === freeze.selection[c.id].selected);
      assert.deepEqual(arm.dispatch.filter(e=>e.event==='constructed').map(e=>e.framework),[arm.owner]);
      assert.deepEqual(arm.dispatch.filter(e=>e.event==='stage.entered').map(e=>[e.stage,e.framework]),c.stages.map(s=>[s.id,arm.owner]));
      assert.equal(arm.dispatch.filter(e=>e.event==='selected').length,Number(arm.routed));
      const decisions=arm.dispatch.filter(e=>e.event==='selected');
      for(const {selected,reason,eligible,matches} of decisions) assert.deepEqual({selected,reason,eligible,matches},freeze.selection[c.id]);
      for (const [i,s] of arm.stages.entries()) {
        const target = c.targets[i];
        assert.equal(s.file,target.file);
        assert.equal(s.sha256,s.utf8 === null ? null : sha(s.utf8));
        assert.equal(s.exact,exact(s.utf8,target.exact));
        if(i) assert.equal(s.preserved,Boolean(arm.stages[0].sha256 && arm.stages[0].sha256===s.previousSha256));
        assert.equal(s.artifactPass,s.exact && (i===0 || s.preserved));
        if(s.sha256) assert(s.targetWrites.some(r=>r.sha256===s.sha256),'Target bytes need a matching actual write receipt');
        for(const r of s.baselineReads) assert.equal(r.sameAsFirstSnapshot, r.sha256===arm.stages[0].sha256);
      }
      assert.equal(arm.correct,arm.stages.every(s=>s.artifactPass));
      assert(arm.httpAttempts<=study.settings.maxHttpAttempts);
      assert(arm.usage.modelCalls<=study.settings.maxModelCalls);
      assert.equal(arm.httpAttempts,arm.stages.reduce((n,s)=>n+s.httpAttempts,0));
    }
  }
}
function summarizeArm(c,routed) {
  const key=c.id+'-'+(routed?'selected':'alternate');
  const meta=read(join(raw,key+'-result.json'));
  const dir=join(raw,meta.directory);
  const report=read(join(dir,'session-report.json'));
  const events=jsonl(join(dir,'events.jsonl'));
  const wire=jsonl(join(raw,key+'-http.jsonl'));
  const dispatched=wire.filter(r=>r.state==='dispatched');
  const completed=wire.filter(r=>r.state!=='dispatched');
  assert.deepEqual(dispatched.map(r=>r.n),Array.from({length:meta.wire},(_,i)=>i+1));
  assert.equal(unique(completed.map(r=>r.n)).length,completed.length);
  const dispatch=read(join(raw,key+'-dispatch.json'));
  const baseline=c.targets[0].file;
  let baseHash=null;
  const stages=report.stages.map((s,i)=>{
    const target=c.targets[i];
    const snapshot=join(dir,s.snapshot,'artifacts');
    const targetPath=join(snapshot,target.file);
    const bytes=existsSync(targetPath) ? readFileSync(targetPath,'utf8') : null;
    const digest=bytes===null ? null : fileHash(targetPath);
    if (digest) assert.equal(s.artifacts.find(f=>f.path===target.file)?.sha256,digest);
    if(i===0) baseHash=digest;
    const eventsInStage=events.filter(event=>event.taskId?.startsWith(s.stageId+'-'));
    const receivedTools=new Map();
    const targetWrites=[], baselineReads=[];
    for(const e of eventsInStage) {
      if(e.type==='pi.tool_execution_start') receivedTools.set(e.data.toolCallId,e);
      else if(e.type==='pi.tool_execution_end' && !e.data.isError) {
        const start=receivedTools.get(e.data.toolCallId);
        assert(start);
        const {args,toolName}=start.data;
        const receipt={agent:e.agentId,task:e.taskId,start:start.sequence,end:e.sequence};
        if(toolName==='write_artifact' && args.path===target.file) targetWrites.push({...receipt,sha256:sha(args.content)});
        if(i && toolName==='read_artifact' && args.path===baseline) {
          const observed=JSON.parse(e.data.result.content[0].text).content;
          const digest=sha(observed);
          baselineReads.push({...receipt,sha256:digest,sameAsFirstSnapshot:digest===baseHash});
        }
      }
    }
    const previousPath=join(snapshot,baseline);
    const previousSha256=i && existsSync(previousPath) ? fileHash(previousPath) : null;
    if(i && previousSha256) assert.equal(s.artifacts.find(f=>f.path===baseline)?.sha256,previousSha256);
    const preserved=i ? Boolean(baseHash && previousSha256===baseHash) : null;
    const exactValue=exact(bytes,target.exact);
    const tasks=eventsInStage.filter(e=>e.type==='task.failed');
    const stageWire=dispatched.filter(e=>e.stage===s.stageId);
    const boardPath=join(dir,'jionglehe',s.stageId,'board.json');
    let workBoard=null;
    if(existsSync(boardPath)) {
      const board=read(boardPath);
      workBoard={sha256:fileHash(boardPath),state:board.state,
        planned:board.decisions.find(e=>e.type==='plan.accepted')?.detail?.orders?.length??null,
        accepted:board.accepted.length,
        memoryReferences:board.decisions.filter(e=>e.type==='work.started').flatMap(e=>e.detail.memoryReferences||[]).length,
        repairs:board.decisions.filter(e=>e.type==='protocol.repair').length};
    }
    return {stage:s.stageId,execution:s.execution,error:s.error??null,elapsedMs:s.elapsedMs,usage:s.usage,httpAttempts:stageWire.length,
      file:target.file,utf8:bytes,sha256:digest,exact:exactValue,...(i?{previousSha256,preserved}:{}),
      artifactPass:exactValue && (i===0 || preserved),targetWrites,baselineReads,workBoard,
      failedInvocations:tasks.map(e=>({agent:e.agentId,task:e.taskId,event:e.sequence,error:e.data.error??null})),
      actualRoles:unique(eventsInStage.filter(e=>e.type==='task.started').map(e=>e.agentId))};
  });
  const receipts=Object.fromEntries(['session-config.json','session-report.json','events.jsonl','transcript.json'].map(p=>[p,fileHash(join(dir,p))]));
  for(const p of [key+'-dispatch.json',key+'-http.jsonl',key+'-result.json']) receipts['../'+p]=fileHash(join(raw,p));
  return {case:c.id,routed,owner:meta.framework,runId:basename(dir),startedAt:report.startedAt,elapsedMs:report.elapsedMs,
    execution:report.execution,correct:stages.every(s=>s.artifactPass),usage:report.usage,usageComplete:report.usageComplete,
    httpAttempts:dispatched.length,httpStatusCounts:Object.fromEntries(unique(completed.map(e=>e.status??e.state)).map(k=>[k,completed.filter(e=>(e.status??e.state)===k).length])),
    dispatch,stages,sourceSha256:receipts};
}
if(verifyOnly) {
  verify(read(resultPath));
  console.log('Portable results verified against the frozen task, artifact bytes, route, and receipt claims.');
} else {
  const results={preregistrationSha256:fileHash(join(here,'preregistration.json')),sessions:study.cases.flatMap(c=>[true,false].map(r=>summarizeArm(c,r)))};
  verify(results);
  writeFileSync(resultPath,JSON.stringify(results,null,2)+'\n');
  console.table(results.sessions.map(s=>({case:s.case,framework:s.owner,route:s.routed,execution:s.execution,exact:s.stages.map(st=>Number(st.artifactPass)).join('/'),seconds:(s.elapsedMs/1000).toFixed(1),calls:s.usage.modelCalls,http:s.httpAttempts})));
}
