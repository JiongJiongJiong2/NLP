import { createHash } from 'node:crypto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseEnv } from 'node:util';
import { selectRoute } from '../../../../examples/routing-pilot/selector.ts';
import { createPinnedAdapter } from '../../../../examples/routing-pilot/adapter.ts';
import { createReferenceAdapter } from '../../../../src/scenarios/reference.ts';
import { createJiongleHeAdapter } from '../../../../src/strategies/jionglehe/adapter.ts';
import { createJiongleHeRuntime } from '../../../../src/strategies/jionglehe/runtime.ts';
import { runScenario } from '../../../../src/scenarios/runner.ts';
import { parseConfig } from '../../../../src/config.ts';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const raw = join(repo, 'runs/final-report-routed-adapters-20261207');
const read = path => JSON.parse(readFileSync(path, 'utf8'));
const save = (path, data, exclusive = false) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n', {flag: exclusive ? 'wx' : 'w'});
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
const study = read(join(here, 'study.json'));
const withoutTime = ({elapsedMs, ...decision}) => decision;
const sourcePaths = [
  'docs/final-report/experiments/routed-adapters/study.json', 'docs/final-report/experiments/routed-adapters/run.mjs',
  'examples/routing-pilot/selector.ts', 'examples/routing-pilot/adapter.ts', 'src/scenarios/reference.ts',
  'src/strategies/jionglehe/adapter.ts', 'src/strategies/jionglehe/runtime.ts', 'src/scenarios/runner.ts',
  'src/scenarios/workspace.ts', 'src/runtime/pi-runtime.ts', 'src/config.ts', 'package-lock.json'
];
const freeze = {
  sources: Object.fromEntries(sourcePaths.map(p => [p, hash(join(repo,p))])),
  model: 't2_hkgai-v3_fp8_1m_e7', endpoint: 'https://api1.hkgai.net/v1/chat/completions',
  design: 'Four independent sessions, one per case and framework, two concurrent sessions on the same case. Cases follow the order in study.json. Each HTTP attempt is reserved before dispatch. No retries of an arm.',
  selection: Object.fromEntries(study.cases.map(c => [c.id, withoutTime(selectRoute(c.stages[0].prompt, study.profiles, study.requiredTools, study.fallback))]))
};
const freezeFile = join(here, 'preregistration.json');
const mode = process.argv[2];
if (mode === '--freeze') {
  if (existsSync(freezeFile)) throw Error('Preregistration already exists.');
  save(freezeFile,{frozenAt:new Date().toISOString(),...freeze}, true);
  console.log(freeze.selection);
} else if (mode === '--live') {
  const {frozenAt, ...saved} = read(freezeFile);
  if (!isDeepStrictEqual(saved,freeze)) throw Error('Study differs from the preregistration.');
  const env = parseEnv(readFileSync(join(repo,'.cache/midtest-20261122.env'),'utf8'));
  if (!env.UST_API_KEY || env.UST_MODEL !== freeze.model || env.UST_BASE_URL.replace(/\/$/,'')+'/chat/completions' !== freeze.endpoint) throw Error('School provider identity mismatch.');
  mkdirSync(raw, {recursive:true});
  save(join(raw,'launch.json'),{frozenAt,startedAt:new Date().toISOString(),source:hash(freezeFile)},true);
  const storage = new AsyncLocalStorage();
  const nativeFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const ctx = storage.getStore();
    const url = input instanceof Request ? input.url : String(input);
    const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
    if (!ctx || url !== freeze.endpoint || method.toUpperCase() !== 'POST') throw Error('Endpoint or method outside study.');
    if (ctx.wire >= study.settings.maxHttpAttempts) throw Error('HTTP budget reached.');
    const n = ++ctx.wire;
    const began = Date.now();
    const row = extra => appendFileSync(join(raw,ctx.name+'-http.jsonl'), JSON.stringify({n,stage:ctx.stage,at:new Date().toISOString(),...extra})+'\n');
    row({state:'dispatched'});
    try {
      const response = await nativeFetch(input,{...init, redirect:'error'});
      row({state:'headers',status:response.status,headersMs:Date.now()-began});
      return response;
    } catch (error) {
      row({state:'transport-error',code:String(error.cause?.code || error.name)});
      throw error;
    }
  };
  const constructors = {'four-role-reference':createReferenceAdapter,'jionglehe-evidence-v1':createJiongleHeAdapter};
  async function runArm(c, framework) {
    const selected = freeze.selection[c.id].selected;
    const routed = framework === selected;
    const name = c.id + '-' + (routed ? 'selected' : 'alternate');
    const ctx = {name, wire:0, stage:null};
    const log = [];
    const record = obj => {
      log.push({at:new Date().toISOString(),...obj});
      save(join(raw,name+'-dispatch.json'),log);
    };
    function construct(id) {
      const team = constructors[id]();
      record({event:'constructed',framework:team.id});
      return { id:team.id, runStage:async (stageContext) => {
        ctx.stage = stageContext.stage.id;
        record({event:'stage.entered',framework:team.id,stage:ctx.stage});
        return team.runStage(stageContext);
      }};
    }
    const adapter = routed ? createPinnedAdapter(study.profiles.map(p => ({...p,create:() => construct(p.id)})),study.requiredTools,study.fallback, decision => {
      record({event:'selected',...decision});
      if (!isDeepStrictEqual(withoutTime(decision),freeze.selection[c.id])) throw Error('Live route differs from frozen selection.');
    }) : construct(framework);
    const {maxTasks,maxModelCalls,maxHttpAttempts,protectedFinalStageCalls,...runtime} = study.settings;
    const config = parseConfig({name,strategy:'round-robin',maxTasks,maxModelCalls,agents:study.roles,outputDir:raw,runtime:{provider:'ust',...runtime}},env);
    const scene = {id:c.id,title:c.title,stages:c.stages,agents:study.roles};
    const {report,directory} = await storage.run(ctx,() => runScenario(config,scene,adapter,{
      protectedFinalStageCalls,systemId:routed?'routed':'fixed',packId:'synthetic-routed-adapters',packVersion:study.version,
      packSha256:hash(join(here,'study.json')),informationCutoff:'2026-12-07',protocol:'controlled',
      human:async () => study.controlledReply,
      ...(framework === 'jionglehe-evidence-v1' ? {runtimeFactory:tools => createJiongleHeRuntime(config.runtime,tools)} : {})
    }));
    save(join(raw,name+'-result.json'),{name,framework,routed,directory:report.runId,execution:report.execution,wire:ctx.wire});
    console.log(name,report.runId,report.execution,ctx.wire);
  }
  for (const c of study.cases) {
    const states = await Promise.allSettled(study.profiles.map(p => runArm(c,p.id)));
    if (states.some(s => s.status === 'rejected')) { console.error('Infrastructure failure. Inspect reserved arm logs.'); process.exitCode=1; }
  }
} else {
  throw Error('Use --freeze once before live execution, or --live once.');
}
