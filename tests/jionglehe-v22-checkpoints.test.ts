import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import type { TraceEvent } from '../src/core/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { reconstructPrefix } from '../src/strategies/jionglehe/v22/checkpoints.js';
import { verifyArtifacts } from '../src/strategies/jionglehe/v21/verification/index.js';

const hash=(s:string)=>createHash('sha256').update(s).digest('hex');
test('C/D append independent recipes while all three historical case objects remain identical',()=>{
  const cases=JSON.parse(readFileSync('benchmarks/jionglehe-v21/acceptance-cases.json','utf8'));
  for(const [name,expected] of Object.entries({dev:'05711728fb9577e6614eae946fc44492ad972d8d30dedb11e1e1c9254cdf1861','final-a':'9789d948a057e907fdb3b5c6b7f1aa0d2fda6c7f4e7596fb1727cd14dd1b86ff','final-b':'5a24e13f79aa0fad5ed1cdccd60a3f0e53ef9a10d93bfd9aad233dd90620565e'}))assert.equal(hash(JSON.stringify(cases[name])),expected);
  for(const name of ['final-c','final-d']){
    const recipe=cases[name];const minute=(s:string)=>Number(s.slice(0,2))*60+Number(s.slice(3));const left=minute(recipe.from),right=minute(recipe.to);
    const actual:Record<string,number[]>={A:[0,0,0],B:[0,0,0],totals:[0,0,0]};
    for(const [room,start,end,status]of recipe.rows){const a=minute(start),z=minute(end);if(a>=right||z<=left)continue;const m=actual[room]!;if(status==='active'){m[0]!++;m[1]!+=Math.min(z,right)-Math.max(a,left);}else m[2]!++;}
    for(let i=0;i<3;i++)actual.totals![i]=actual.A![i]!+actual.B![i]!;
    assert.deepEqual(actual,recipe.expected);
  }
});

test('fresh C/D fixtures pass actual isolated semantic and canonical documentation checks',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'v22-cases-'));t.after(()=>rmSync(directory,{recursive:true,force:true}));
  const workspace=new ArtifactWorkspace(join(directory,'workspace'));
  for(const [path,reference]of [['booking-v1.mjs','booking-reference.mjs'],['booking-usage.md','booking-usage-reference.md'],['usage-v2.mjs','usage-reference.mjs'],['usage.md','usage-reference.md']])workspace.write(path!,readFileSync(join('examples/jionglehe-v21-offline-fixtures',reference!),'utf8'));
  const baseline=workspace.list().filter(file=>file.path.startsWith('booking'));
  for(const caseId of ['final-c','final-d']as const){const result=await verifyArtifacts({workspace:workspace.root,stageId:'task-2',caseId,scope:'stage',expectedStageOne:baseline,outputDirectory:join(directory,caseId)});assert.equal(result.passed,true,JSON.stringify(result.checks.filter(c=>!c.passed)));}
});

test('checkpoint prefix replays only successful writes up to its exact task boundary',()=>{
  let sequence=0;const events:TraceEvent[]=[];
  const event=(type:string,data:Record<string,unknown>,taskId='task-1-9',agentId='release')=>events.push({schemaVersion:1,runId:'offline',sequence:++sequence,timestamp:new Date(0).toISOString(),type,data,taskId,agentId});
  const write=(id:string,content:string,failed=false,task='task-1-9')=>{event('pi.tool_execution_start',{toolName:'write_artifact',toolCallId:id,args:{path:'booking-usage.md',content}},task);event('pi.tool_execution_end',{toolName:'write_artifact',toolCallId:id,isError:failed},task);};
  write('one','unchanged-bad');event('task.completed',{});
  write('denied','not-written',true,'task-1-10');write('two','unchanged-bad',false,'task-1-10');event('task.completed',{},'task-1-10');
  write('future','future-corrected',false,'task-1-11');event('task.completed',{},'task-1-11');
  const result=reconstructPrefix(events,'task-1-10',new Map([['validation-brief.md','public']]));
  assert.equal(result.files.get('booking-usage.md'),'unchanged-bad');assert.equal(result.targetWriteHashes.length,2);
  assert.deepEqual(result.ownFiles.release,['booking-usage.md']);assert.equal(result.taskFingerprints.get('task-1-9'),result.taskFingerprints.get('task-1-10'));
  assert.throws(()=>reconstructPrefix(events,'task-1-unknown',new Map()),/did not complete/);
  const forged=[{...events[0]!,type:'pi.tool_execution_end',data:{toolName:'write_artifact',toolCallId:'absent',isError:false}},events.find(e=>e.taskId==='task-1-10'&&e.type==='task.completed')!];
  assert.throws(()=>reconstructPrefix(forged,'task-1-10',new Map()),/authentic/);
});
