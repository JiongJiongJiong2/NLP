import test from 'node:test';
import assert from 'node:assert/strict';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { fixtureTask, fixtureCorpus, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import { validatePlan } from '../src/strategies/bounty/performance-pipeline/contracts.js';
import { PipelineSession } from '../src/strategies/bounty/performance-pipeline/session.js';
import type { RunConfig } from '../src/core/contracts.js';
const config: RunConfig = { name: 'offline-pipeline', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
  runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 5000, contextWindow: 32768, temperature: 0 } };
test('same pipeline runs easy, wide and dependent scripted cases with genuine root and workers', async () => {
  for (const structure of ['easy', 'wide', 'dependent'] as const) {
    for (const method of ['S', 'E3-fixed', 'E3-DAG', 'E2', 'E3-serial'] as const) {
      const events: { type: string; taskId?: string }[] = [];
      const task = fixtureTask(structure);
      const result = await runPipeline({ config, task, corpus: fixtureCorpus(), method, width: 2,
        emit: (type, _data, scope) => events.push({ type, taskId: scope?.taskId }), runtimeOptions: { createMockStream: scriptedPipelineStream } });
      assert.equal(result.report.status, 'success', `${structure}/${method}: ${result.report.results[0]?.error}`);
      assert.equal(result.validationError, null); assert.equal(result.methodCompliance, true);
      assert.equal(result.report.results[0]!.taskId, task.id);
      assert.equal(events.filter(e => e.type === 'task.started' && e.taskId === task.id).length, 1);
      assert.equal(events.filter(e => e.type === 'pi.http_request.started').length, 0);
      if (method.startsWith('E3')) assert.deepEqual(new Set(result.packets.map(p => p.actor)), new Set(['researcher', 'verifier']));
      assert.ok(result.report.usage.modelCalls <= 24);
      const phases=result.telemetry.phaseMetrics;assert.ok(phases.toolIntervals.length>0);assert.ok(phases.toolIntervals.every(t=>t.endMs>=t.startMs));assert.ok(phases.unitTimeline.some(u=>u.unitId===task.id&&u.terminal==='task.completed'));
      if(method.startsWith('E3')){assert.ok(phases.handoffBytes>0);assert.ok(phases.planningMs>0);assert.notEqual(phases.workerCompletionTailMs,null);}
    }
  }
});
test('plans reject cyclic and missing worker assignments, provenance rejects unread sources', () => {
  const task = fixtureTask('easy');
  assert.throws(() => validatePlan({ nodes: [{ id: 'a', actor: 'researcher', targetIds: ['t1'], instruction: 'x', estimate: 1, dependsOn: ['a'] }] }, task), /CYCLE/);
  const session = new PipelineSession(task, fixtureCorpus(), () => {});
  const ref = fixtureCorpus().read({ docId: 'policy', passageId: 'p1' }).reference;
  assert.throws(() => session.publish('researcher', 'u', { claims: [{ targetId: 't1', verdict: 'supported', explanation: 'x', citations: [ref] }], unresolved: [] }, ['t1'], []), /NOT_READ/);
});

test('role files reject traversal and symlinks; process observations transfer only within the same role', async () => {
  const { mkdtempSync, symlinkSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os'); const { join } = await import('node:path');
  const { RoleState } = await import('../src/strategies/bounty/performance-pipeline/state.js');
  const base = mkdtempSync(join(tmpdir(), 'pipeline-isolation-'));
  const state = new RoleState(base, 'history-one', () => {});
  state.write('researcher', 'notes.md', 'private researcher draft');
  assert.throws(() => state.read('owner', 'notes.md'));
  assert.throws(() => state.read('owner', '../researcher/notes.md'));
  symlinkSync(join(base, 'workspace/history-one/researcher/notes.md'), join(base, 'workspace/history-one/owner/link.md'));
  assert.throws(() => state.read('owner', 'link.md'), /ESCAPE/);
  state.update('researcher', 'history-one.unit', false);
  state.update('researcher', 'history-one.unit', true); // no duplicate observation
  const next = new RoleState(base, 'transfer-two', () => {});
  assert.equal(next.memory('researcher')[0]!.observationCount, 1);
  assert.equal(next.memory('researcher')[0]!.failureCount, 1);
  assert.deepEqual(next.memory('owner'), []); assert.deepEqual(next.memory('verifier'), []);
  assert.throws(() => next.read('researcher', 'notes.md')); // root-private files reset
  next.write('owner', 'answer.txt', 'first'); next.write('owner', 'answer.txt', 'updated');
  assert.equal(next.read('owner', 'answer.txt'), 'updated'); next.remove('owner', 'answer.txt');
  assert.throws(() => next.read('owner', 'answer.txt'));
  assert.ok(!readFileSync(join(base, 'memory/researcher/procedures.json'), 'utf8').includes('private researcher draft'));
});

test('batched retrieval preserves partial results and supports search pagination with charged child units', async () => {
 const {ResourceLedger}=await import('../src/core/resources.js');
 const task=fixtureTask('easy'),session=new PipelineSession(task,fixtureCorpus(),()=>{});
 const ledger=new ResourceLedger({calls:24,tools:120,dispatches:12,deadline:performance.now()+10000});
 const tools=session.tools('owner','batch-unit',['t1'],[],false,ledger);
 ledger.consumeTool();const result=await tools.find(t=>t.name==='read_many')!.execute('read',{references:[{docId:'policy',passageId:'p1'},{docId:'unknown',passageId:'p1'}]});
 const block=result.content[0];if(block?.type!=='text')throw Error('missing results');const rows=JSON.parse(block.text);
 assert.equal(rows[0].ok,true);assert.equal(rows[1].ok,false);assert.equal(ledger.usage.toolCalls,2);
 ledger.consumeTool();const found=await tools.find(t=>t.name==='search_many')!.execute('search',{queries:[{query:'version',offset:5}]});
 const search=found.content[0];if(search?.type!=='text')throw Error('missing results');assert.equal(JSON.parse(search.text)[0].value.offset,5);
});

test('worker agreement without evidence or any investigation is not an accepted delivery',()=>{
 const session=new PipelineSession(fixtureTask('easy'),fixtureCorpus(),()=>{});
 const claim={targetId:'t1',verdict:'supported',explanation:'I agree.',citations:[]};
 assert.throws(()=>session.publish('researcher','empty-positive',{claims:[claim],unresolved:[]},['t1'],[]),/MISSING_EVIDENCE/);
 assert.throws(()=>session.publish('verifier','empty-negative',{claims:[{...claim,verdict:'insufficient'}],unresolved:[]},['t1'],[]),/NO_INVESTIGATION/);
 assert.equal(session.packets.size,0);
});


test('fixed Owner checklist reaches workers and root without evaluator labels, including selected ablations', async () => {
 for(const method of ['E3-fixed','E2','E3-serial'] as const){
  const seen:string[]=[];
  const result=await runPipeline({config,task:fixtureTask('wide'),corpus:fixtureCorpus(),method,organization:'E3-fixed',width:2,emit:()=>{},runtimeOptions:{createMockStream:(actor,unit)=>{
   const input=JSON.parse(unit.prompt);assert.equal(Object.hasOwn(input.task,'family'),false);assert.equal(Object.hasOwn(input.task,'structure'),false);
   if(input.phase==='work')assert.match(input.assignment.instruction,/Owner scope checklist: Check version B/);
   if(input.phase==='final')assert.equal(input.assignment.ownerScopeNote,'Check version B and encryption conditions.');
   seen.push(input.phase);return scriptedPipelineStream!(actor,unit);
  }}});
  assert.equal(result.methodCompliance,true);assert.equal(seen.filter(p=>p==='plan').length,1);assert.ok(seen.includes('work'));assert.ok(seen.includes('final'));
 }
});
