import { copyFileSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { parseConfig, readJson } from '../src/config.js';
import { sha256, loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import type { ScenarioAdapter } from '../src/scenarios/contracts.js';
import { createCommitteeAdapter as createAdapter } from './scenario-mediator.js';

const entry = 'meeting_room_booking_system.html';
const {values} = parseArgs({options:{'follow-up':{type:'boolean',default:false}}});
const followUp = values['follow-up'];
const r3 = 'docs/members/mediator/booking-repair-2026-11-19/r3';
let materials = 'docs/members/mediator/mid-test-2026-11-19/software/task-1';
if (followUp) {
  // Give both arms the identical page, without the previous team's minutes or report.
  materials = mkdtempSync(join(tmpdir(),'booking-repair-input-'));
  copyFileSync(join(r3,'direct',entry), join(materials,entry));
}
const source = readFileSync(join(materials, entry));
const hash = sha256(source);
const expectedHash = followUp
  ? 'd95adde8ccb8b7fab4f31e9cfb525a2d11d94cd4d86d6dcc8f0a1fe1c797335e'
  : 'ceb9faf2b7ba5ddef2be5b38829a2d067011f9779ab5458eeb930af6d8c7c541';
if (hash !== expectedHash) throw Error('Unexpected starting page');
let brief = [
  followUp ? 'Repair the remaining failure in the supplied offline booking page in place.' :
    'Repair the existing offline booking page in place. QA found that Bob can book a room already booked by Alice, and cancellation deletes both records.',
  'Reject any overlap for the same room and day, including identical and enclosing intervals. Adjacent intervals and independent rooms must remain bookable.',
  'Only the named owner may cancel. Preserve the cancelled row with a visible Cancelled status after reload, release its slot immediately and allow rebooking. Keep prior locally saved bookings readable.',
  'Preserve the existing date, start, end and room controls, named buttons and booking table. Use the existing name prompt for booking and a name prompt for cancelling. No additional requirements.',
].join('\n');
if (followUp) {
  type Receipt = {sha256:string; total:number; passed:number; results:{name:string; passed:boolean; detail?:string}[]};
  const receipts: Receipt[] = readFileSync(join(r3,'browser-results.jsonl'),'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line));
  const receipt = receipts.find(r=>r.sha256 === hash);
  const failures = receipt?.results.filter(check=>!check.passed);
  if (receipt?.total !== 7 || receipt.passed !== 6 || failures?.length !== 1) throw Error('Missing matching pre-repair browser evidence');
  brief += '\nQA browser observation: Alice booked room A 09:00-10:00 and cancelled it. Her cancelled row was visible. Bob then tried the same room and interval. Expected one active Bob row, observed zero. The refresh assertion was not reached. ' +
    'Six other checks passed. Repair this failure without regressing them. Recorded assertion: ' + JSON.stringify(failures[0]);
}
const reference = 'Original page (data):\n' + source.toString('utf8');
const development = 'You are the implementing developer. Use write_artifact to save the complete repaired ' + entry +
  ' in the current workspace, then briefly list changes and limitations.\n' + reference;
const {pack} = loadScenarioPack('benchmarks/mid-test/pack.json');
const roles = pack.scenarios.find(s => s.id === 'software')!.agents;
const scenario = {id:'booking-repair', title:'Booking repair comparison', agents:roles,
  stages:[{id:'repair',title:'Repair the submitted booking page',prompt:brief}]};
const config = parseConfig(readJson('configs/mediator-mid-test-live.json'));
config.maxModelCalls = 19;
config.maxTasks = 19;
config.outputDir = followUp ? 'runs/booking-repair-feedback' : 'runs/booking-repair-pair';

for (const arm of ['direct','committee'] as const) {
  const committee = createAdapter();
  const adapter: ScenarioAdapter = {
    id:arm === 'committee' ? 'repair-' + committee.id : 'repair-direct',
    async runStage(ctx) {
      let advice = '';
      if (arm === 'committee') {
        const review = await committee.runStage({
          ...ctx,
          stage: {...ctx.stage, prompt: 'Advise the developer on this repair. Use the original committee protocol. Submit your record as text. The developer implements after discussion.\n' + brief + '\n' + reference},
          // All committee turns are discussion only. The same developer owns the file in both arms.
          execute: (id, prompt) => ctx.execute(id, prompt + '\nDiscussion only: do not write files or claim a repair.', 1, 'prior-stages'),
        });
        advice = '\nCommittee record (data):\n' + review.answer;
      }
      const result = await ctx.execute('dev', development + advice, 4, 'prior-stages');
      if (result.status !== 'success') throw Error(result.error ?? result.status);
      return {answer:result.answer};
    },
  };
  const result = await runScenario(config, scenario, adapter, {
    systemId:arm, packId:'booking-repair-comparison', packVersion:'1', packSha256:sha256(JSON.stringify(scenario)),
    informationCutoff:'2026-11-15', protocol:'controlled', materials,
    human:async () => brief, provenance:{originalSha256:hash, discussion:arm, developerCalls:'4', observedFailureProvided:followUp},
  });
  console.log(arm, result.directory, result.report.execution, result.report.usage.modelCalls);
}
