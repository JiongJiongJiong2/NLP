import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdapter } from '../examples/scenario-mediator.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import type { StageContext } from '../src/scenarios/contracts.js';
import { agreeAction } from '../src/strategies/mediator/disagreement.js';

for (const mode of ['agree','resolve','unresolved','malformed']) {
  test('default fund adapter routes ' + mode, async () => {
    const scenario = loadScenarioPack('benchmarks/mid-test/pack.json').pack.scenarios.find(s=>s.id==='fund')!;
    const roles: string[] = [];
    const events: string[] = [];
    let saved = '';
    let interventions = 0;
    const ctx = {
      agents:scenario.agents,stage:scenario.stages[0],history:[],
      workspace:{list:()=>saved ? [{path:'proposal.md',bytes:saved.length,sha256:'fixture'}] : [],write:(_p:string, text:string)=>{saved=text;}},
      emitMemberEvent:(type:string,data:Record<string,unknown>)=>events.push(String(data.route ?? type)),
      async execute(id:string,prompt:string) {
        roles.push(id);
        let answer = 'Use the client-authorized assumption.';
        if (prompt.startsWith('Respond to the specific action')) {
          if (prompt.includes('Subject: stage-plan') && interventions===0) assert.match(prompt,/Coordinate the client allocation and risk review/);
          const dispute = id === 'risk' && (mode === 'unresolved' || mode === 'resolve' && interventions === 0);
          answer = mode === 'malformed' ? '{}' : JSON.stringify({stance:dispute?'dispute':'agree',reason:'risk evidence',alternative:dispute?'Shorten the horizon':null});
        } else if (prompt.startsWith('Facilitate the recorded disagreement')) {
          assert.equal(id,'fund_manager');
          interventions++;
          answer = JSON.stringify({strategy:'compromise',message:'Allow both horizons.',kind:'work',proposal:'Model a second horizon.'});
        } else if (id==='fund_manager') {
          assert.match(prompt,/ordinary role/);
          answer='Coordinate the client allocation and risk review.';
        } else if (prompt.includes('BEGIN_FILE')) answer='BEGIN_FILE\n# Proposal\nIllustrative allocation.\nEND_FILE';
        return {status:'success',answer};
      },
    } as unknown as StageContext;
    const result=createAdapter().runStage(ctx);
    if (mode==='malformed' || mode==='unresolved') await assert.rejects(result);
    else await result;
    assert.equal(roles[0],'fund_manager');
    assert.equal(events.filter(e=>e==='member.mediator.coordinator-work').length,1);
    assert.equal(interventions,mode==='unresolved'?2:mode==='resolve'?1:0);
    assert.equal(roles.filter(id=>id==='fund_manager').length,1+interventions);
    assert.equal(events.filter(e=>e==='member.mediator.observation').length,interventions);
    if (mode!=='malformed') assert.deepEqual(new Set(roles),new Set(scenario.agents.map(agent=>agent.id)));
    if (mode==='malformed') assert.ok(!events.includes('direct'));
    else assert.ok(events.includes(mode==='agree'?'direct':mode==='resolve'?'resolved':'unresolved'));
    assert.equal(Boolean(saved),mode==='agree'||mode==='resolve');
  });
}

test('QA and developer can share a concern without invoking lead', async () => {
  const seen:string[]=[];
  const ctx={stage:{prompt:'Repair'},async execute(id:string){seen.push(id);return {status:'success',answer:'{"stance":"agree","reason":"The observed bug needs the proposed fix.","alternative":null}'};}} as unknown as StageContext;
  const action=await agreeAction(ctx,{subject:'booking-repair',proposer:'qa',members:['qa','dev'],mediator:'lead',action:{kind:'work',text:'Repair and retest.'},evidence:'Failed browser check.'});
  assert.equal(action.text,'Repair and retest.');
  assert.deepEqual(seen,['dev']);
});
