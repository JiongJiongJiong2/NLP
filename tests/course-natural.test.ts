import test from'node:test';import assert from'node:assert/strict';import{mkdtempSync,readFileSync}from'node:fs';import{join,resolve}from'node:path';import{tmpdir}from'node:os';
import{loadNaturalInput,runNaturalCourse,NaturalInputSchema,parseCourseFinal}from'../src/strategies/bounty/course-natural/entry.js';import{courseFixture}from'../src/strategies/bounty/course-natural/fixture.js';import{parse}from'../src/strategies/bounty/text-evidence/contracts.js';import{roleDefinitions}from'../src/strategies/bounty/performance-pipeline/pipeline.js';import type{RunConfig}from'../src/core/contracts.js';import{executeCode}from'../src/services/code-executor.js';
const config:RunConfig={name:'course-independent-fixture',strategy:'single',agents:roleDefinitions,maxTasks:12,maxModelCalls:24,outputDir:'unused',runtime:{provider:'mock',model:'mock',maxTurns:24,maxOutputTokens:4096,timeoutMs:10000,contextWindow:131072,temperature:0}};
test('natural input has no prepared targets or graph; Owner derives work, both workers deliver and actual files are exported',async()=>{
 const loaded=loadNaturalInput(resolve('examples/course-natural/maintenance.json'));assert.equal(Object.hasOwn(loaded.input,'targets'),false);assert.throws(()=>parse(NaturalInputSchema,{...loaded.input,targetIds:['injected']}));assert.throws(()=>parse(NaturalInputSchema,{...loaded.input,requiredFields:['injected']}));
 const events:{type:string;data:any}[]=[],directory=mkdtempSync(join(tmpdir(),'course-natural-'));const result=await runNaturalCourse({...loaded,config,directory,emit:(type,data)=>events.push({type,data}),runtimeOptions:{createMockStream:courseFixture(loaded.corpus)}});
 assert.equal(result.structuralDeliveryValid,true,result.error??'');assert.equal(result.kind,'scripted-engineering-fixture');assert.equal(result.semanticAcceptance,'requires_independent_review');assert.equal(result.ownerProposal!.targets.length,2);assert.equal(result.report.usage.modelCalls,12);assert.ok(result.report.usage.modelCalls<=24);assert.equal(result.httpAttempts,0);assert.deepEqual(new Set(result.packets.map(p=>p.actor)),new Set(['researcher','verifier']));assert.match(readFileSync(join(directory,'comparison.md'),'utf8'),/Gamma.*7days/);assert.match(readFileSync(join(directory,'decision.txt'),'utf8'),/Battery wear is excluded/);assert.ok(events.some(e=>e.type==='member.bounty.course.owner_proposal'&&e.data.inputHadTargets===false));
 for(const role of ['owner','researcher','verifier']as const)assert.ok(result.memoryFinal[role].length>0);
});
test('course code case runs public guest self-tests, then separate unseen acceptance cases on the exported code',async()=>{
 const loaded=loadNaturalInput(resolve('examples/course-natural/code.json')),directory=mkdtempSync(join(tmpdir(),'course-code-'));let guestInvoked=false;const result=await runNaturalCourse({...loaded,config,directory,emit:(type,data)=>{if(type==='pi.tool_execution_end'&&data.toolName==='run_isolated_js'&&!data.isError)guestInvoked=true;},runtimeOptions:{createMockStream:courseFixture(loaded.corpus)}});
 assert.equal(result.structuralDeliveryValid,true,result.error??'');assert.equal(guestInvoked,true);const code=readFileSync(join(directory,'validator.txt'),'utf8');const independent=await executeCode(code,[null,{}, {amount:-1,kind:'repair'},{amount:'5',kind:'repair'},{amount:0,kind:'maintenance'},{amount:5,kind:'repair'},{amount:2,kind:'unknown'}]);assert.deepEqual(independent.cases.map(c=>c.value),[false,false,false,false,true,true,false]);assert.ok(independent.cases.every(c=>c.ok));
 const denied=await executeCode('export function solve(){return process.env.HOME}',[{}]);assert.equal(denied.cases[0]!.ok,false);
});
test('unapproved live course scope is rejected before any model call and does not use the performance1812 authorization',async()=>{
 const loaded=loadNaturalInput(resolve('examples/course-natural/maintenance.json'));await assert.rejects(runNaturalCourse({...loaded,config:{...config,runtime:{...config.runtime,provider:'ust',model:'not-sent',baseUrl:'https://example.invalid'}},directory:mkdtempSync(join(tmpdir(),'course-no-live-')),emit:()=>{throw Error('SHOULD_NOT_EXECUTE');}}),/INDEPENDENT_COURSE_AUTHORIZATION/);
});

test('independent course CLI rejects an experiment-format approval before credential loading or HTTP',async()=>{
 const{spawnSync}=await import('node:child_process');const{writeFileSync}=await import('node:fs');const directory=mkdtempSync(join(tmpdir(),'course-scope-')),plan=join(directory,'proposal'),out=join(directory,'not-authorized'),authorization=join(directory,'experiment-auth.json');
 const prepared=spawnSync(process.execPath,['--import','tsx','examples/course-natural.ts','plan','--input','examples/course-natural/maintenance.json','--out',plan],{encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 writeFileSync(authorization,JSON.stringify({version:'performance-user-authorization-v1',decision:'approve',logicalCalls:1812,httpAttempts:1812}));const rejected=spawnSync(process.execPath,['--import','./evaluation/analysis/offline-network-guard.mjs','--import','tsx','examples/course-natural.ts','run','--plan',join(plan,'plan.json'),'--out',out,'--authorization',authorization],{encoding:'utf8'});assert.notEqual(rejected.status,0);assert.match(rejected.stderr,/COURSE_AUTH_SCOPE_MISMATCH/);
});

test('course final accepts only known trailing provider closing markers', () => {
  const value = {
    taskId: 'course-terminal',
    claims: [{ targetId: 'claim', verdict: 'insufficient', explanation: 'No source evidence.', citations: [] }],
    markdown: 'Protocol marker quoted inside the report: </invoke>',
  };
  const json = JSON.stringify(value);
  assert.deepEqual(parseCourseFinal(json), value);
  assert.deepEqual(parseCourseFinal(json + '</parameter> </invoke> </｜DSML｜ calls>'), value);
  assert.throws(() => parseCourseFinal(json + '</invoke> extra text'));
  assert.throws(() => parseCourseFinal(json + '{}'));
  assert.throws(() => parseCourseFinal(json + '</invoke>'.repeat(7)));
  assert.throws(() => parseCourseFinal('{} </invoke>'));
});

test('collaboration mode dispatches a changed graph and reviews the revised packet through Pi', async () => {
  const { createAssistantMessageEventStream } = await import('@mariozechner/pi-ai');
  const { assignmentChanged } = await import('../src/strategies/bounty/course-natural/collaboration.js');
  const loaded = loadNaturalInput(resolve('examples/course-natural/maintenance.json'));
  const directory = mkdtempSync(join(tmpdir(), 'course-collaboration-'));
  const base = courseFixture(loaded.corpus);
  const events: { type: string; data: Record<string, unknown> }[] = [];
  const result = await runNaturalCourse({
    ...loaded, directory, config, collaboration: true, maxModelCalls: 36,
    emit: (type, data) => events.push({ type, data }),
    runtimeOptions: {
      createMockStream: (actor, task) => {
        const input = JSON.parse(task.prompt);
        const ref = loaded.corpus.read({ docId: 'source1', passageId: 'p1' }).reference;
        if (['derive', 'plan', 'final'].includes(input.phase)) return base(actor, task);
        let call = 0;
        return model => {
          call++;
          const phase = input.phase;
          const assignment = input.assignment;
          const targets = assignment.targetIds ?? input.published[0]?.claims.map((c: {targetId: string}) => c.targetId);
          const stream = createAssistantMessageEventStream();
          const text = (data: unknown) => [{ type: 'text' as const, text: JSON.stringify(data) }];
          const tool = (name: string, args: Record<string, unknown>) => [
            { type: 'toolCall' as const, id: `${task.id}-${call}`, name, arguments: args },
          ];
          const intent = { reason: 'The suitability check depends on the offline comparison.' };
          const claims = (explanation: string) => targets.map((targetId: string) => ({
            targetId, verdict: 'supported', explanation, citations: [ref],
          }));
          const content = phase === 'counterplan'
            ? text({ ...intent, plan: { nodes: [assignment.plan.nodes[0], { ...assignment.plan.nodes[1], dependsOn: ['research'] }] } })
            : phase === 'confirm' ? text({ choice: 'accept', ...intent })
            : phase === 'review' ? text({ issue: true, finding: 'Missing the source qualifier.', method: 'Compared source1/p1.' })
            : phase === 'recheck' ? text({ issue: false, finding: 'The revised claim includes the qualifier.', method: 'Compared the revised publication to source1/p1.' })
            : task.id.endsWith('.work.node0') ? tool('delegate_task', { recipient: 'verifier', targetIds: targets, instruction: 'Confirm the original qualifier.' })
            : task.id.endsWith('.revision') ? tool('publish_packet', { claims: claims('Revised claim with the source qualifier.'), unresolved: [] })
            : call === 1 ? tool('read_many', { references: [{ docId: 'source1', passageId: 'p1' }] })
            : tool('publish_packet', {
              claims: claims(assignment.priorUnit ? `Used ${input.published[0].hash} to scope the initial comparison.` : 'Source-grounded scripted claim.'),
              unresolved: [],
            });
          const stopReason = content[0]!.type === 'toolCall' ? 'toolUse' : 'stop';
          const message = {
            role: 'assistant' as const, api: model.api, provider: model.provider, model: model.id,
            content, stopReason: stopReason as 'toolUse' | 'stop', timestamp: Date.now(),
            usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
          };
          stream.push({ type: 'done', reason: stopReason, message });
          stream.end();
          return stream;
        };
      },
    },
  });
  assert.equal(result.structuralDeliveryValid, true, result.error ?? '');
  assert.equal(result.httpAttempts, 0);
  const get = (name: string) => events.find(e => e.type.endsWith('.' + name))!.data;
  const initial = get('initial_plan').plan as Parameters<typeof assignmentChanged>[0];
  const accepted = get('confirmed_plan').plan as typeof initial;
  assert.equal(assignmentChanged(initial, accepted), true);
  assert.equal(assignmentChanged(initial, { nodes: initial.nodes.map(n => ({ ...n, instruction: 'Edited wording' })) }), false);
  assert.deepEqual(get('plan').plan, accepted);
  assert.equal(get('delegation_result').status, 'delivered');
  const helper = result.packets.find(p => p.unitId.endsWith('.delegated'))!;
  const resumed = result.packets.find(p => p.unitId.endsWith('.continue'))!;
  assert.ok(resumed.claims[0]!.explanation.includes(helper.hash));
  const revision = result.packets.find(p => p.unitId.endsWith('.revision'))!;
  assert.equal(get('packet_review').packetHash, resumed.hash);
  assert.equal(get('packet_recheck').beforeHash, resumed.hash);
  assert.equal(get('packet_recheck').packetHash, revision.hash);
  assert.equal(get('packet_recheck').issue, false);
  const delivered = readFileSync(join(directory, 'comparison.md'), 'utf8');
  for (const packet of [helper, resumed, revision]) assert.ok(delivered.includes(packet.hash));
});
