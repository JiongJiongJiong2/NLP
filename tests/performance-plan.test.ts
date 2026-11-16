import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPlan, writePlan, dryRunPlan } from '../evaluation/performance-pipeline/plan.js';
import { digest } from '../src/strategies/bounty/text-evidence/contracts.js';
test('conditional plan enumerates all attempts and exact1140/1428/1812 bounds without credentials or model calls', () => {
  for(const [includeDR,includeM,calls,roots] of [[false,false,1140,46],[true,false,1428,58],[true,true,1812,74]] as const){
    const plan=createPlan({includeDR,includeM}),file=join(mkdtempSync(join(tmpdir(),'performance-plan-')),'plan.json');
    assert.equal(plan.limits.logicalCalls,calls);assert.equal(plan.limits.httpAttempts,calls);assert.equal(plan.limits.rootAttempts,roots);
    assert.equal(plan.stages.D.length,18);assert.equal(plan.stages.C.length,24);assert.equal(plan.stages.G.length,12);
    assert.ok(plan.identity.sourceFiles['evaluation/performance-pipeline.ts']);assert.ok(plan.identity.sourceFiles['evaluation/evidence-help-config.ts']);
    assert.equal('apiKey' in plan.config.runtime,false);assert.equal(plan.authorized,false);
    writePlan(file,plan);assert.equal(dryRunPlan(file).valid,true);assert.throws(()=>writePlan(file,plan));
  }
});
test('rehashing a tampered root budget or selected confirmation order does not bypass protocol checks',()=>{
  const plan=createPlan(),file=join(mkdtempSync(join(tmpdir(),'performance-plan-')),'plan.json');writePlan(file,plan);
  const tampered=JSON.parse(readFileSync(file,'utf8'));tampered.rootBudget.logicalCalls=1000;
  const text=JSON.stringify(tampered,null,2)+'\n';writeFileSync(file,text);writeFileSync(`${file}.sha256`,digest(text)+'\n');
  assert.throws(()=>dryRunPlan(file),/PROTOCOL_CHANGED/);
});
