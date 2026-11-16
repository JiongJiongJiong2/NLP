import test from 'node:test';
import assert from 'node:assert/strict';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { runPipeline, roleDefinitions } from '../src/strategies/bounty/performance-pipeline/pipeline.js';
import { PipelineSession } from '../src/strategies/bounty/performance-pipeline/session.js';
import { fixtureTask, fixtureCorpus, scriptedPipelineStream } from '../evaluation/performance-pipeline/fixture.js';
import type { Actor } from '../src/strategies/bounty/performance-pipeline/contracts.js';
for (const requester of ['researcher', 'verifier'] as const) for (const decline of [false, true]) test(`${requester} yields, peer ${decline ? 'declines' : 'delivers'}, requester resumes through actual runtime`, async () => {
  const recipient: Actor = requester === 'researcher' ? 'verifier' : 'researcher';
  const task = fixtureTask('wide');
  const result = await runPipeline({ config: { name: 'delegation-test', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 10000, contextWindow: 32768, temperature: 0 } },
    task, corpus: fixtureCorpus(), method: 'E3-fixed', width: 2, emit: () => {}, runtimeOptions: { createMockStream: (actor, unit) => {
      const input = JSON.parse(unit.prompt), normal = scriptedPipelineStream!(actor, unit);
      return (model, context, options) => {
        let tool: { name: string; args: Record<string, unknown> } | undefined;
        if (input.phase === 'work' && input.assignment?.actor === requester && typeof input.assignment?.id === 'string' && !unit.id.endsWith('.continue'))
          tool = { name: 'delegate_task', args: { recipient, targetIds: input.assignment.targetIds, instruction: 'Independently verify applicability of these specific target conditions.' } };
        if (decline && unit.id === `${task.id}.delegated`) tool = { name: 'decline_assignment', args: { reason: 'Cannot add a separate reliable conclusion within current remaining allocation.' } };
        if (!tool) return normal(model, context, options);
        const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, stopReason: 'toolUse', timestamp: Date.now(),
          content: [{ type: 'toolCall', id: `${unit.id}-yield`, name: tool.name, arguments: tool.args }],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'toolUse', message }); stream.end(); return stream;
      };
    } } });
  assert.equal(result.report.status, 'success', result.report.results[0]?.error);
  assert.equal(result.delegations.length, 1); assert.equal(result.delegations[0]!.status, decline ? 'declined' : 'delivered');
  assert.equal(result.methodCompliance, true); assert.equal(result.report.results[0]!.taskId, task.id);
  assert.ok(result.packets.some(p => p.actor === requester && p.unitId.endsWith('.continue')));
  assert.ok(result.report.usage.modelCalls <= 24);
});
test('delegation receipt is scoped, cannot complete a root, and recursive/self/unknown requests are rejected', () => {
  const task = fixtureTask('easy'), session = new PipelineSession(task, fixtureCorpus(), () => {});
  assert.throws(() => session.delegate('researcher', task.id, 'verifier', ['t1'], 'x', ['t1']));
  assert.throws(() => session.delegate('researcher', 'u', 'researcher', ['t1'], 'x', ['t1']));
  session.delegate('researcher', 'u', 'verifier', ['t1'], 'x', ['t1']);
  const done = session.completionFor('researcher', 'u')!;
  assert.equal(session.verifyWorkUnit(done.receipt, { rootTaskId: task.id, workUnitId: 'u', actor: 'researcher' }), true);
  assert.equal(session.verifyWorkUnit(done.receipt, { rootTaskId: task.id, workUnitId: task.id, actor: 'researcher' }), false);
  assert.throws(() => session.delegate('verifier', 'v', 'researcher', ['t1'], 'x', ['t1']), /CYCLE/);
  assert.equal(session.completionFor('owner', 'u'), undefined);
});

test('Owner triages once and performs at most one targeted repair before the actual root', async () => {
  const task = fixtureTask('wide'), started: string[] = [];
  const result = await runPipeline({ config: { name: 'repair-test', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 10000, contextWindow: 32768, temperature: 0 } },
    task, corpus: fixtureCorpus(), method: 'E3-DAG', width: 2, emit: (type, _data, scope) => { if (type === 'task.started') started.push(scope!.taskId!); },
    runtimeOptions: { createMockStream: (actor, unit) => {
      if (!unit.id.endsWith('.triage')) return scriptedPipelineStream!(actor, unit);
      return model => {
        const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, stopReason: 'stop', timestamp: Date.now(),
          content: [{ type: 'text', text: JSON.stringify({ repair: true, actor: 'owner', targetIds: ['t1'], instruction: 'Resolve this specific version-scope ambiguity.' }) }],
          usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: 'stop', message }); stream.end(); return stream;
      };
    } } });
  assert.equal(result.methodCompliance, true);
  assert.equal(started.filter(id => id.endsWith('.repair')).length, 1);
  assert.equal(started.filter(id => id.endsWith('.triage')).length, 1);
  assert.equal(started.at(-1), task.id);
  assert.ok(result.packets.some(p => p.unitId.endsWith('.repair') && p.actor === 'owner'));
});

test('model node names ending in .continue cannot collide with service-created continuation units',async()=>{
 const task=fixtureTask('wide');
 const result=await runPipeline({config:{name:'node-id-collision',strategy:'single',agents:roleDefinitions,maxTasks:12,maxModelCalls:24,outputDir:'unused',runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:10000,contextWindow:32768,temperature:0}},task,corpus:fixtureCorpus(),method:'E3-DAG',width:2,emit:()=>{},runtimeOptions:{createMockStream:(actor,unit)=>{
  const input=JSON.parse(unit.prompt),normal=scriptedPipelineStream!(actor,unit);
  return(model,context,options)=>{
   let content:AssistantMessage['content']|undefined,reason:'stop'|'toolUse'='stop';
   if(input.phase==='plan')content=[{type:'text',text:JSON.stringify({nodes:[{id:'a',actor:'researcher',targetIds:task.targets.map(t=>t.id),instruction:'Read evidence.',dependsOn:[],estimate:1},{id:'a.continue',actor:'verifier',targetIds:task.targets.map(t=>t.id),instruction:'Check applicability.',dependsOn:[],estimate:1}]})}];
   if(input.phase==='work'&&input.assignment?.id==='a'&&!unit.id.endsWith('.continue')){content=[{type:'toolCall',id:'yield',name:'delegate_task',arguments:{recipient:'verifier',targetIds:task.targets.map(t=>t.id),instruction:'Check applicable version.'}}];reason='toolUse';}
   if(!content)return normal(model,context,options);
   const message:AssistantMessage={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),stopReason:reason,content,usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
   const stream=createAssistantMessageEventStream();stream.push({type:'start',partial:message});stream.push({type:'done',reason,message});stream.end();return stream;
  };
 }}});
 assert.equal(result.report.status,'success',result.report.results[0]?.error);assert.equal(result.methodCompliance,true);assert.equal(result.delegations[0]!.status,'delivered');
 assert.ok(result.packets.some(p=>p.unitId.endsWith('.continue')));
});
