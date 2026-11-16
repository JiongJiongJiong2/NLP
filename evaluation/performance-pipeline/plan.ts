import{snapshotPlan,verifyPlanSnapshot}from'./snapshot.js';
import { existsSync, readFileSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { canonical, digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import { probeOrder, probeTasks } from './probe.js';
import { loadPublic } from './data.js';
import { evidenceConfig, publicEvidenceConfig } from '../evidence-help-config.js';
const defaultDataRoot = 'evaluation/data/performance-pipeline-v1';
type Entry = { taskId: string; family: string; structure: string; split?: string; task: string; corpus: string; gold: string };
function fileHash(path: string) { return digest(readFileSync(path)); }
function files(directory: string): string[] { return readdirSync(directory, { withFileTypes: true }).flatMap(item => item.isDirectory() ? files(join(directory,item.name)) : [join(directory,item.name)]); }
function index(dataRoot:string,name: string): Entry[] { return JSON.parse(readFileSync(join(dataRoot,name),'utf8')).entries; }
export function createPlan(options: { includeDR?: boolean; includeM?: boolean;fixtureRoot?:string;fixtureScenario?:'positive'|'negative';fixtureBaseUrl?:string } = {}) {
  const dataRoot=options.fixtureRoot??defaultDataRoot;
  const mode=options.fixtureRoot?'fixture' as const:'live' as const;
  const includeDR = options.includeDR ?? true, includeM = options.includeM ?? true;
  const configPath = 'configs/bounty/performance-pipeline.json';
  const config = publicEvidenceConfig(evidenceConfig(configPath)); // Does not load .env or credentials.
  if(mode==='fixture'){config.name='performance-pipeline-controller-fixture';config.runtime.provider='mock';config.runtime.model='mock';delete config.runtime.baseUrl;if(options.fixtureBaseUrl){const target=new URL(options.fixtureBaseUrl);if(target.protocol!=='http:'||!['127.0.0.1','localhost','[::1]'].includes(target.hostname)||target.username||target.password)throw Error('FIXTURE_LOOPBACK_ONLY');config.runtime.provider='ust';config.runtime.model='loopback';config.runtime.baseUrl=options.fixtureBaseUrl;}}
  const dev = index(dataRoot,'dev-index.json'), confirmation = index(dataRoot,'confirmation-index.json'), memory = index(dataRoot,'memory-index.json');
  const root = (phase: string, e: Entry, method: string, condition?: string) => ({ attemptId: `${phase}-${e.taskId}-${method}${condition ? `-${condition}` : ''}`, phase, taskId: e.taskId, family: e.family, structure: e.structure,
    taskPath: join(dataRoot,e.task), corpusPath: join(dataRoot,e.corpus), method, ...(condition ? { memoryCondition: condition } : {}) });
  const orders = [['S','E3-fixed','E3-DAG'],['E3-fixed','E3-DAG','S'],['E3-DAG','S','E3-fixed'],['S','E3-DAG','E3-fixed'],['E3-DAG','E3-fixed','S'],['E3-fixed','S','E3-DAG']];
  const G = probeOrder.flatMap((widths,i) => widths.map(width => ({ configurationId: `G-block${i+1}-width${width}`, block:i+1,width, tasks:probeTasks(i+1), maxLogicalCalls:3,maxHttpAttempts:3,maxOutputTokens:512,wallTimeMs:180000 })));
  const D = dev.flatMap((e,i) => orders[i]!.map(m => root('D',e,m)));
  const DR = includeDR ? dev.flatMap((e,i) => (i%2 ? ['selected','S'] : ['S','selected']).map(m => root('DR',e,m))) : [];
  const A = dev.filter(e => e.structure === 'wide').flatMap((e,i) => (i%2 ? ['E3-serial','E2'] : ['E2','E3-serial']).map(m => root('A',e,m)));
  const C = confirmation.flatMap((e,i) => (i%2 ? ['selected','S'] : ['S','selected']).map(m => root('C',e,m)));
  const M = includeM ? [...memory.filter(e => e.split === 'history').map(e => root('M-history',e,'selected','history')),
    ...memory.filter(e => e.split === 'transfer').flatMap((e,i) => (i%2 ? ['warm','cold'] : ['cold','warm']).map(condition => root('M-transfer',e,'selected',condition)))] : [];
  const publicFiles = [...new Set([...dev,...confirmation,...memory].flatMap(e => [join(dataRoot,e.task),join(dataRoot,e.corpus)]))].sort();
  const privateFiles = [...new Set([...dev,...confirmation,...memory].map(e => join(dataRoot,e.gold)))].sort();
  const executionFiles = [...files('src').filter(p=>p.endsWith('.ts')), ...files('evaluation/performance-pipeline').filter(p=>p.endsWith('.ts')&&!p.endsWith('/score.ts')&&!p.endsWith('/batch-score.ts')&&!p.endsWith('/time-cost.ts')&&!p.endsWith('/final-report.ts')&&!p.endsWith('/memory-cost.ts')), 'evaluation/performance-pipeline.ts','evaluation/performance-pipeline-worker.ts','evaluation/evidence-help-config.ts',configPath, 'package.json','package-lock.json'].sort();
  const sourceFiles = Object.fromEntries(executionFiles.map(path=>[path,fileHash(path)]));
  const totals = { G:36,D:D.length*24,DR:DR.length*24,A:A.length*24,C:C.length*24,M:M.length*24 };
  const calls = Object.values(totals).reduce((a,b)=>a+b,0);
  return { version:'performance-plan-v1',mode,dataRoot,fixtureScenario:mode==='fixture'?(options.fixtureScenario??'negative'):null, createdAt:new Date().toISOString(), readiness:'offline_implemented_unapproved', authorized:false,
    configPath,config, modelRevision:'unavailable',seed:'unsupported',thinkingControl:'not sent; Pi off does not establish server thinking mode',cachePolicy:'no local reuse; provider caching unknown',
    rootBudget:{logicalCalls:24,httpAttempts:24,toolUnits:120,dispatches:12,wallTimeMs:600000,outputTokens:4096,finalReserveCalls:6,finalReserveMs:120000},
    tools:{frozenCorpus:true,privateTextFiles:true,isolatedJs:true,conversation:true,network:false,git:false},
    memory:{main:'empty frozen snapshots; updates=false',history:'accumulate role-private procedural observations',transfer:'fresh state per paired condition; fixed warm/empty cold; updates=false'},
    stages:{G,D,DR,A,C,M},limits:{stageCalls:totals,logicalCalls:calls,httpAttempts:calls,mainExecutionWallMs:includeDR?39600000:32400000,memoryExecutionWallMs:includeM?10800000:0,maximumRequestedOutputTokens:(calls-36)*4096+36*512,rootAttempts:D.length+DR.length+A.length+C.length+M.length},
    confirmationThresholds:{speed:{noSOnly:true,actualTimeRatio:.85,penaltyTimeRatio:.85},quality:{netCandidateOnly:2,actualTimeRatio:1.25},maximumComparableTokenRatio:1.5,completeConfirmationRequired:true},
    gates:{G:'Full12 configurations. Width2 median speedup>=1.15 and>=3/4 blocks faster; width3 additional median>=1.10 with intact outputs/usage/no rate limiting. Else fall back to usable width2 or1. Deployment/auth errors stop all new requests.',
      D:'All6 tasks×3 methods, balanced predefined order; all outputs sealed before scoring. Choose by root passes, failure types, whole-root time and known costs.',
      enterC:'Quality>=S and at least1 candidate-only correct root OR no S-only successes and median whole-task time ratio<=0.90. Candidate selection uses D/eligibleDR, never C.',
      DR:includeDR?'At most1 candidate revision and12 new paired roots. Require located implementation error, handoff/integration>=25% or avoidable idle>=20%; record evidence, local change, old/new source hashes before run. No task/gold/model change.':'not requested',
      A:'Both preselected wide dev tasks; E2/serial inherit selected organization and equal root total budget.',
      C:'Freeze selected source/config/scorer/data/memory and balanced order before24 roots; no model-visible retuning or silent reruns; score only after terminal batch.',
      M:includeM?'Requires explicit M authorization including whether M may run after a performance stop;4history+12transfer roots.':'not requested',
      stop:'No automatic HTTP/root retry. Two consecutive transport-failed roots suspend live batch. Root/batch/budget boundary, authentication, explicit deployment, provenance/budget faults cancel new dispatch. Interrupted started IDs never replay.'},
    identity:{protocolFiles:Object.fromEntries(['AGENTS.md','docs/development-contract.md','docs/research-contract.md',...['GOAL','EXECUTION','EXPERIMENTS','LITERATURE'].map(n=>`docs/members/bounty/performance-pipeline-20261111/${n}.md`)].map(p=>[p,fileHash(p)])),gitHead:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),dirty:execFileSync('git',['status','--porcelain'],{encoding:'utf8'}).trim().length>0,sourceFiles,sourceSha256:digest(canonical(sourceFiles)),
      publicFiles:Object.fromEntries(publicFiles.map(p=>[p,fileHash(p)])),scoringFiles:Object.fromEntries([...['dev-index.json','confirmation-index.json','memory-index.json'].map(n=>join(dataRoot,n)),'evaluation/performance-pipeline/score.ts','evaluation/performance-pipeline/batch-score.ts','evaluation/performance-pipeline/time-cost.ts','evaluation/performance-pipeline/final-report.ts','evaluation/performance-pipeline/memory-cost.ts','evaluation/performance-pipeline-batch-score.ts','evaluation/performance-pipeline-score.ts','evaluation/analysis/offline-network-guard.mjs','evaluation/performance-pipeline/data.ts','src/strategies/bounty/performance-pipeline/memo.ts','src/strategies/bounty/performance-pipeline/contracts.ts','src/strategies/bounty/text-evidence/contracts.ts','src/strategies/bounty/text-evidence/corpus.ts',...privateFiles].map(p=>[p,fileHash(p)]))},
    pricing:{currencyCost:'unavailable',reason:'No verified school quota price. Request count/max_tokens are not a precise currency cap; input and service reasoning also matter.'},
    offlineGaps:['Bind an actually received explicit new user authorization before any school request','School G/D/DR/A/C/M results, deployment capacity and memory transfer benefit remain unrun'],
  };
}
export type PerformancePlan = ReturnType<typeof createPlan>;
export function writePlan(path: string, plan: PerformancePlan) {
  mkdirSync(dirname(path),{recursive:true});
  const snapshot=snapshotPlan(path,plan);
  const text = JSON.stringify(plan,null,2)+'\n'; writeFileSync(path,text,{flag:'wx'}); writeFileSync(`${path}.sha256`,digest(text)+'\n',{flag:'wx'});
  return {path,snapshot,sha256:digest(text),limits:plan.limits,readiness:plan.readiness,authorized:false};
}
export function dryRunPlan(path: string) {
  const text=readFileSync(path,'utf8'),plan:PerformancePlan=JSON.parse(text);
  if(!existsSync(`${path}.sha256`)||readFileSync(`${path}.sha256`,'utf8').trim()!==digest(text)||plan.version!=='performance-plan-v1'||plan.authorized!==false)throw Error('PLAN_IDENTITY');
  verifyPlanSnapshot(path,plan);
  for(const [file,hash] of Object.entries({...plan.identity.sourceFiles,...plan.identity.publicFiles,...plan.identity.scoringFiles,...plan.identity.protocolFiles}))if(fileHash(file)!==hash)throw Error(`PLAN_FILE_CHANGED:${file}`);
  if(digest(canonical(plan.identity.sourceFiles))!==plan.identity.sourceSha256)throw Error('PLAN_SOURCE_MANIFEST');
  const groups=plan.stages;
  const expected={G:36,D:groups.D.length*24,DR:groups.DR.length*24,A:groups.A.length*24,C:groups.C.length*24,M:groups.M.length*24};
  if(canonical(expected)!==canonical(plan.limits.stageCalls)||Object.values(expected).reduce((a,b)=>a+b,0)!==plan.limits.logicalCalls||plan.limits.httpAttempts!==plan.limits.logicalCalls||groups.G.length!==12||groups.D.length!==18||groups.A.length!==4||groups.C.length!==24||![0,12].includes(groups.DR.length)||![0,16].includes(groups.M.length))throw Error('PLAN_LIMITS');
  const normative=createPlan({includeDR:groups.DR.length>0,includeM:groups.M.length>0,...(plan.mode==='fixture'?{fixtureRoot:plan.dataRoot,fixtureScenario:plan.fixtureScenario!,fixtureBaseUrl:plan.config.runtime.provider==='ust'?plan.config.runtime.baseUrl:undefined}:{})});
  if(typeof plan.createdAt!=='string'||!Number.isFinite(Date.parse(plan.createdAt)))throw Error('PLAN_TIMESTAMP');
  normative.createdAt=plan.createdAt;
  if(canonical(normative)!==canonical(plan))throw Error('PLAN_PROTOCOL_CHANGED');
  const ids=[...groups.G.map(g=>g.configurationId),...[...groups.D,...groups.DR,...groups.A,...groups.C,...groups.M].map(r=>r.attemptId)];if(new Set(ids).size!==ids.length)throw Error('PLAN_DUPLICATE_ATTEMPTS');
  for(const e of [...groups.D,...groups.DR,...groups.A,...groups.C,...groups.M])loadPublic(e.taskPath,e.corpusPath);
  return {valid:true,schoolRequests:0,authorized:false,readiness:plan.readiness,limits:plan.limits,sha256:digest(text),offlineGaps:plan.offlineGaps};
}
