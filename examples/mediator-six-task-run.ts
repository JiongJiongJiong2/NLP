import {mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {sessionEvidenceDigest, type StageReview} from '../src/scenarios/review.js';
import {createAdapter} from './scenario-mediator.js';
import {parseConfig,readJson} from '../src/config.js';
import {loadScenarioPack,sha256} from '../src/scenarios/pack.js';
import {runScenario} from '../src/scenarios/runner.js';

const base='docs/members/mediator/six-task-r8-2026-11-21';
const text=(path:string)=>readFileSync(path,'utf8');
const old='docs/members/mediator/mid-test-2026-11-19';
const clarifications: Record<string, Record<string, string>> = JSON.parse(text(base+'/inputs/requester-clarifications.json'));
const sources:Record<string,string[]> = {
  newsroom:[base+'/inputs/campus.md','docs/members/mediator/newsroom-factcheck-2026-11-19/materials/sources.md'],
  fund:[base+'/inputs/allocation.md',base+'/inputs/semiconductors.md'],
};
const {pack,hash}=loadScenarioPack('benchmarks/mid-test/pack.json');
const config=parseConfig(readJson('configs/mediator-mid-test-live.json'));
config.runtime.maxOutputTokens=5000;
mkdirSync('runs/mediator-six',{recursive:true});
config.outputDir=mkdtempSync('runs/mediator-six/suite-');
console.log('Suite:',config.outputDir);
const args = process.argv.slice(2);
let revision: {draft:string; evidence:string; runId:string; reviewHash:string} | undefined;
if (args[0] === '--campus-revision') {
  const suite = args[1];
  if (args.length !== 2 || !suite || !/^suite-[A-Za-z0-9]+$/.test(suite)) throw Error('Expected --campus-revision suite-ID.');
  const folder = join('runs/mediator-six',suite);
  const sessions = readdirSync(folder).filter(id=>/^session-[\w-]+-newsroom-[\w-]+$/.test(id));
  if (sessions.length !== 1) throw Error('Expected one prior newsroom session.');
  const prior = join(folder,sessions[0]!);
  const report = JSON.parse(text(join(prior,'session-report.json')));
  if (report.scenarioId !== 'newsroom' || report.packSha256 !== hash || report.model !== config.runtime.model) throw Error('Revision needs the same task pack, scenario and model.');
  const reviews = readdirSync(join(prior,'reviews')).filter(name=>/^\d+\.json$/.test(name)).sort().reverse()
    .map(name=>text(join(prior,'reviews',name))).find(raw=>JSON.parse(raw).stageId === 'task-1');
  if (!reviews) throw Error('No external review of the original stage.');
  const review:StageReview=JSON.parse(reviews);
  if (!/^(Article|Newsletter|Social post):/.test(review.evidence)) throw Error('A campus revision needs review feedback naming the publication channel.');
  if (review.runId !== report.runId || review.verdict !== 'failed' || review.sessionEvidenceSha256 !== sessionEvidenceDigest(prior)) throw Error('Expected a current failed review bound to the original session.');
  const draft = text(join(prior,'stages/task-1/artifacts/campus-news.md'));
  const submission = JSON.parse(text(join(prior,'stages/task-1/submission.json')));
  if (!submission.artifacts.some((file:{path:string;sha256:string})=>file.path==='campus-news.md' && file.sha256===sha256(draft))) throw Error('Prior draft hash mismatch.');
  revision = {draft,evidence:review.evidence,runId:report.runId,reviewHash:sha256(reviews)};
  args.splice(0,2,'--campus-retest');
}
if (args.length && !(args.length === 1 && ['--research-retest', '--newsroom', '--software', '--fund', '--campus-retest'].includes(args[0]!))) throw Error('Expected --research-retest, --newsroom, --software, --fund, --campus-retest or no arguments.');
const scenarios = args.length ? pack.scenarios.filter(s => args[0] === '--software' ? s.id === 'software' : args[0] === '--fund' ? s.id === 'fund' : s.id === 'newsroom' || (args[0] === '--research-retest' && s.id === 'fund'))
  .map(s => args[0] !== '--fund' && (s.id === 'fund' || args[0] === '--campus-retest') ? {...s, stages:s.stages.slice(0,1)} : s) : pack.scenarios;
const outcomes=await Promise.allSettled(scenarios.map(async scenario=>{
  const adapter=createAdapter();
  const oldReport=JSON.parse(text(join(old,scenario.id,'session-report.json')));
  const brief=(id:string)=>{
    const reply = clarifications[scenario.id]?.[id];
    if (reply === undefined) throw Error('Missing requester clarification for '+scenario.id+'/'+id);
    return reply;
  };
  const inputs=sources[scenario.id]?.map(text) ?? [];
  const run=await runScenario(config,scenario,{
    id:adapter.id,async runStage(ctx){
      const index=scenario.stages.findIndex(s=>s.id===ctx.stage.id);
      const material=inputs[index];
      const path=ctx.stage.id+'-sources.md';
      if(material) ctx.workspace.write(path,material);
      if(revision) {
        ctx.workspace.write('campus-news.md',revision.draft);
        ctx.workspace.write('external-review.txt',revision.evidence);
      }
      const result=await adapter.runStage({...ctx,stage:{...ctx.stage,prompt:ctx.stage.prompt+'\nPreviously supplied requester clarification: '+brief(ctx.stage.id)}});
      if(material && ctx.workspace.read(path)!==material) throw Error('Source packet changed.');
      return result;
    }
  },{systemId:'mediator-r14',packId:pack.id,packVersion:pack.version,packSha256:hash,protocol:'controlled',informationCutoff:'2026-11-15',
    human:async req=>brief(req.stageId),provenance:{...(revision ? {revisionFrom:revision.runId,externalReviewSha256:revision.reviewHash} : {}),selection:args[0] === '--campus-retest' ? 'newsroom task-1 only' : args[0] === '--software' ? 'software both stages' : args[0] === '--fund' ? 'fund both stages' : args[0] === '--newsroom' ? 'newsroom both stages' : args.length ? 'newsroom both stages and fund task-1' : 'full pack',priorClarificationRun:oldReport.runId,sourceHashes:inputs.map(s=>sha256(s)).join(','),adapterSha256:sha256(text('examples/scenario-mediator.ts')),facilitationSha256:sha256(text('src/strategies/mediator/facilitation.ts')),memberTurnSha256:sha256(text('src/strategies/mediator/member-turn.ts')),discussionSha256:sha256(text('src/strategies/mediator/disagreement.ts')),authorFileSha256:sha256(text('src/strategies/mediator/author-file.ts')),campusReviewSha256:sha256(text('src/scenarios/mid-test/campus-review.ts')),editorialSha256:sha256(text('src/scenarios/mid-test/news-article.ts')),deliverySha256:sha256(text('src/scenarios/mid-test/stage-delivery.ts')),maxCalls:String(config.maxModelCalls),maxOutputTokens:String(config.runtime.maxOutputTokens)}});
  console.log(scenario.id,run.directory,run.report.stages.map(s=>s.execution).join('/'),run.report.usage.modelCalls);
  return {scenario:scenario.id,directory:run.directory,stages:run.report.stages.map(s=>({stage:s.stageId,execution:s.execution,error:s.error})),calls:run.report.usage.modelCalls};
}));
writeFileSync(join(config.outputDir,'suite-index.json'),JSON.stringify(outcomes.map(r=>r.status==='fulfilled'?r.value:{error:String(r.reason)}),null,2));
if(outcomes.some(r=>r.status==='rejected')) process.exitCode=1;
