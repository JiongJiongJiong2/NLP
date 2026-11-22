import { randomInt } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { TraceEvent } from '../src/core/contracts.js';
import { parseConfig, readJson } from '../src/config.js';
import { loadScenarioPack, sha256 } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import type { SessionReport } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { captureSoftware, checkSoftwarePage, type BrowserReceipt } from '../src/scenarios/mid-test/browser-acceptance.js';
import { collectAuthorFile } from '../src/strategies/mediator/author-file.js';
import { memberPositions, type Motion } from '../src/strategies/mediator/disagreement.js';
import { facilitateDisagreement } from '../src/strategies/mediator/facilitation.js';
import { objectTurn } from '../src/strategies/mediator/member-turn.js';

const [session, eventNumber] = process.argv.slice(2);
if (!session || !eventNumber || process.argv.length !== 4) throw Error('Expected a software session directory and a first-round dispute event number.');
const read = (path: string) => readFileSync(join(session,path),'utf8');
const report: SessionReport = JSON.parse(read('session-report.json'));
const {pack,hash} = loadScenarioPack('benchmarks/mid-test/pack.json');
const config = parseConfig(readJson('configs/mediator-mid-test-live.json'));
if (report.scenarioId !== 'software' || report.packSha256 !== hash || report.model !== config.runtime.model || report.protocol !== 'controlled') {
  throw Error('Expected a controlled software session with the current pack and course model.');
}
const software = pack.scenarios.find(s => s.id === 'software')!;
const stage = software.stages[1]!;
const rows: TraceEvent[] = read('events.jsonl').trim().split(/\r?\n/).map(line => JSON.parse(line));
const index = rows.findIndex(row => row.sequence === Number(eventNumber));
const event = rows[index];
if (!event || event.runId !== report.runId || event.type !== 'member.mediator.member-positions' || event.taskId !== stage.id) throw Error('Incorrect source event.');
const record = event.data;
const positions = record.positions;
const proposal = record.candidate as Motion['action'] | undefined;
if (record.round !== 0 || record.subject !== 'booking-repair' || record.proponent !== 'qa' || !Array.isArray(positions) || positions.length !== 1 ||
    positions[0]?.id !== 'dev' || positions[0]?.stance !== 'dispute' || !positions[0].alternative || proposal?.kind !== 'work' || !proposal.text) {
  throw Error('Expected a recorded QA proposal and an incompatible developer position.');
}
const prefix = rows.slice(0,index).reverse();
const prompt = prefix.find(r => r.type === 'task.started' && r.agentId === 'dev')?.data.prompt;
const vote = typeof prompt === 'string' && /\nSubject: booking-repair\nTask: ([\s\S]+?)\nEvidence: ([^\n]+)\n([\s\S]+?)\nEarlier discussion: \[\]\nCurrent action: ([^\n]+)/.exec(prompt);
if (!vote || JSON.parse(vote[4]!).text !== proposal.text) throw Error('Cannot reconstruct the original vote.');
const [,task,observation,source] = vote;
const check: BrowserReceipt['checks'][number] = JSON.parse(observation!);
const receipt = prefix.find(r => r.type === 'member.mediator.browser-review' && r.taskId === stage.id)?.data.receipt as BrowserReceipt | undefined;
const entry = 'booking.html';
const earlierPage = read('stages/task-1/artifacts/' + entry);
if (!receipt || Object.keys(receipt.files).length !== 1 || receipt.files[entry] !== sha256(source!) || receipt.previousFiles?.[entry] !== sha256(earlierPage) ||
    !receipt.checks.some(c => c.name === check.name && c.result === 'failed' && c.detail === check.detail)) throw Error('Frozen files or observed failure do not match the original browser receipt.');
const motion: Motion = {subject:'booking-repair', proposer:'qa', mediator:'lead', members:['qa','dev'], action:proposal, evidence:observation + '\n' + source};
const root = 'runs/mediator-dispute-pairs';
mkdirSync(root,{recursive:true});
const pair = mkdtempSync(join(root,'pair-'));
console.log('Pair:',resolve(pair));
const save = (name: string, value: unknown) => writeFileSync(join(pair,name),JSON.stringify(value,null,2));
const arms = randomInt(2) ? ['on','off'] : ['off','on'];
config.maxTasks = config.maxModelCalls = 8;
config.runtime.maxOutputTokens = 5000;
config.outputDir = pair;
const provenance = {sourceRun:report.runId, sourceEvent:eventNumber, positionSha256:sha256(JSON.stringify(record)),
  taskSha256:sha256(task!), beforeSha256:sha256(source!), previousSha256:sha256(earlierPage), evidenceSha256:sha256(motion.evidence),
  codeSha256:sha256(['examples/mediator-software-dispute-pair.ts','src/strategies/mediator/disagreement.ts','src/strategies/mediator/facilitation.ts',
    'src/strategies/mediator/author-file.ts','src/scenarios/mid-test/browser-acceptance.ts','src/scenarios/mid-test/browser-controls.ts'].map(p=>readFileSync(p,'utf8')).join('\0'))};
save('protocol.json',{...provenance,arms,model:config.runtime.model,budget:8,rounds:1,target:check.name,
  outcomes:['unanimous decision','changed author submission','target browser check passed','previously passing checks lost','all browser checks passed']});
const fixture = new ArtifactWorkspace(join(pair,'fixture'));
fixture.write(entry,earlierPage);
const previous = captureSoftware(fixture,entry);
fixture.write(entry,source!);
const baseline = await checkSoftwarePage(fixture,entry,stage.id,undefined,previous);
save('before.json',baseline);
if (!baseline.checks.some(c => c.name === check.name && c.result === 'failed')) throw Error('Original failure did not reproduce. See before.json.');
const summaries = [];
for (const mode of arms) {
  let agreement: boolean | null = null;
  let changed = false;
  const run = await runScenario(config,{...software,stages:[{...stage,prompt:task!}]},{
    id:'software-dispute-replay-' + mode,
    async runStage(ctx) {
      ctx.workspace.write(entry,source!);
      const history = [record];
      const action = mode === 'on' ? (await facilitateDisagreement(ctx,motion,history)).action :
        await objectTurn(ctx,'lead','In your ordinary role as technical lead, propose the next work item for the team to vote on. Return JSON with a nonempty proposal string.\nTask: ' +
          task + '\nEvidence: ' + motion.evidence + '\nRecorded positions: ' + JSON.stringify(history), obj => {
          if (typeof obj.proposal !== 'string' || !obj.proposal.trim()) throw Error('Missing proposed action.');
          return {kind:'work' as const,text:obj.proposal};
        });
      const votes = await memberPositions(ctx,motion,motion.members,'lead',action,history);
      agreement = votes.every(v => v.stance === 'agree');
      ctx.emitMemberEvent?.('member.comparison.decision',{mode,action,votes,agreement},'lead');
      if (!agreement) throw Error('No unanimous decision within one round.');
      const submitted = await collectAuthorFile(ctx,'dev',entry,[task,'Current tested file:',source,'Original observation:',observation,
        'Member-approved action:',action.text,'Apply the agreed change and preserve unrelated behavior.'].join('\n'),true);
      changed = submitted.sha256 !== provenance.beforeSha256;
      return {answer:'Developer submitted ' + entry};
    },
  },{systemId:'mediator-' + mode,packId:pack.id,packVersion:pack.version,packSha256:hash,protocol:'controlled',informationCutoff:report.informationCutoff,
    human:async () => {throw Error('The replay uses only the frozen requester input.');},provenance});
  const submitted = run.report.stages[0]!;
  // Use the sealed submission. A preloaded file left in a failed workspace is not a delivery.
  let after: BrowserReceipt | undefined;
  if (submitted.execution === 'completed' && changed) {
    const snapshot = new ArtifactWorkspace(join(run.directory,'stages',stage.id,'artifacts'));
    if (snapshot.list().find(f=>f.path===entry)?.sha256 !== submitted.artifacts.find(f=>f.path===entry)?.sha256) throw Error('Submission hash mismatch.');
    after = await checkSoftwarePage(snapshot,entry,stage.id,undefined,previous);
    save('after-' + mode + '.json',after);
  }
  const summary = {mode,directory:run.directory,agreement,changed,execution:submitted.execution,error:submitted.error,
    target:after?.checks.find(c=>c.name===check.name)?.result ?? 'not-tested',
    lost:after ? baseline.checks.filter(c=>c.result==='passed' && !after.checks.some(a=>a.name===c.name && a.result==='passed')).map(c=>c.name) : null,
    allBrowserChecksPassed:after ? after.checks.every(c=>c.result==='passed') : null, calls:run.report.usage.modelCalls};
  summaries.push(summary);
  save('comparison.json',summaries);
  console.log(JSON.stringify(summary));
}
