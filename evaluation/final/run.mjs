// Run from the repository root after npm run build. The default mode is offline.
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { randomUUID, createHash } from 'node:crypto';
import { join } from 'node:path';
import { parseEnv } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseConfig, TraceRecorder, runCollaboration, redact } from '../../dist/index.js';
import { dispatcherAgent } from '../../dist/strategies/soleil/blackboard/system.js';

const read = file => readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const json = (file, data) => writeFileSync(file, JSON.stringify(data, null, 2) + '\n');
const sha = text => createHash('sha256').update(text).digest('hex');
const model = 't2_deepseek-v4-1-flash-1017_fp8_1m';
const url = 'https://test-new-api.hkchat.app/v1';
const [mode = 'mock', selection = 'all'] = process.argv.slice(2);
if (!['mock','school'].includes(mode)) throw Error('Expected mock or school');
const live = mode === 'school';
const budget = process.env.FINAL_BUDGET || 'original';
if (!['original', 'double'].includes(budget)) throw Error('Expected FINAL_BUDGET original or double');
const callsPerTask = budget === 'double' ? 200 : 100;
const input = '.cache/final-exam';
const folders = readdirSync(input).filter(s => /^\d\d_[a-z_]+$/.test(s)).sort();
if (folders.length !== 10) throw Error('Expected the ten numbered directories under ' + input);
const chosen = selection === 'all' ? folders : selection.split(',').map(n => folders.find(s => s.startsWith(n + '_')));
if (chosen.includes(undefined) || new Set(chosen).size !== chosen.length) throw Error('Select e.g. 01,02 or all');
const packages = chosen.map(folder => {
  const roles = read(join(input, folder, '01_role_initialization.md'));
  const task = read(join(input, folder, '02_task.md'));
  const blocks = [...roles.matchAll(/^## [^\n]+ \(([a-z_]+)\)\n+\x60{3}text\n([\s\S]+?)\n\x60{3}$/gm)];
  const body = [...task.matchAll(/^\x60{3}text\n([\s\S]+?)\n\x60{3}$/gm)];
  if (blocks.length !== 4 || body.length !== 1) throw Error('Check the input format for ' + folder);
  const raw = JSON.parse(read('configs/collaboration.mock.json'));
  raw.agents = [dispatcherAgent, ...raw.agents].map(({capabilities}, i) => ({
    id: blocks[i][1], capabilities, systemPrompt: blocks[i][2]
  }));
  raw.callPolicy = 'bounded';
  raw.maxModelCalls = callsPerTask;
  if (budget === 'double') raw.runtime.maxTurns *= 2;
  if (live) {
    raw.runtime.provider = 'ust';
    delete raw.runtime.maxOutputTokens;
    raw.runtime.contextWindow = 65536;
    raw.runtime.timeoutMs = 600000;
  }
  return { folder, raw, prompt: body[0][1] };
});

const local = live && existsSync('.env') ? parseEnv(read('.env')) : {};
const key = live ? process.env.UST_API_KEY || local.UST_API_KEY : '';
delete process.env.UST_API_KEY;
if (live && !key) throw Error('Missing UST_API_KEY');
const scrub = value => redact(value, [key]);
const env = { UST_BASE_URL: url, UST_MODEL: model, UST_API_KEY: key };
const nativeFetch = globalThis.fetch;
let http = 0, fatal = false;
globalThis.fetch = async (input, init) => {
  const target = input instanceof Request ? input.url : String(input);
  if (!live || target !== url + '/chat/completions') throw Error('Offline task: external request blocked');
  if (fatal || http >= callsPerTask) throw Error('Stopped after gateway failure or request limit');
  ++http;
  const response = await nativeFetch(input, { ...init, redirect: 'error' });
  if ([401,403,404,429].includes(response.status)) fatal = true;
  if (!response.ok) console.log('Course API returned HTTP', response.status);
  return response;
};
const root = join('runs','final-exam',mode + (budget === 'double' ? '-double-' : '-') + new Date().toISOString().replace(/[:.]/g,'-'));
mkdirSync(root, {recursive:true});
json(join(root,'batch.json'), {mode, budget, folders:chosen, callsPerTask, httpPerTask:callsPerTask,
  maxTurns:packages[0].raw.runtime.maxTurns, timeoutMs:packages[0].raw.runtime.timeoutMs});
console.log(root);
const results = [];
for (const { folder, raw, prompt } of packages) {
  http = 0;
  const id = folder + '-' + randomUUID().slice(0,8);
  const trace = new TraceRecorder(id,root,[key]);
  const dir = trace.directory;
  const ws = join(dir,'workspace');
  const config = parseConfig(raw,env);
  const tasks = [{id:'request',prompt}];
  trace.writeJson('config.json',config);
  trace.writeJson('tasks.json',tasks);
  const info = { folder, id, mode, model:config.runtime.model, started:new Date().toISOString(),
    taskSHA256:sha(prompt), roles:config.agents.map(a => ({id:a.id,sha256:sha(a.systemPrompt)})) };
  json(join(dir,'input.json'),info);
  let calls = 0, questions = 0;
  console.log('START',id);
  const emit = (type,data,scope) => {
    trace.emit(type,data,scope);
    if (type === 'runtime.model_call_started' && ++calls % 10 === 0) console.log(folder,calls,scope?.agentId);
  };
  const askHuman = async ({agentId,text},signal) => {
    const name = 'question-' + (++questions);
    const answerFile = join(dir,name + '.answer.txt');
    json(join(dir,name + '.json'),scrub({agentId,text}));
    console.log('QUESTION',id,name,scrub(text));
    for (let i=0; i<450; i++) {
      if (existsSync(answerFile) && read(answerFile).trim()) return read(answerFile).trim();
      await sleep(1000,undefined,{signal});
    }
    throw Error('Question unanswered. No requester decision available.');
  };
  let outcome;
  try {
    const {report,boards} = await runCollaboration(config,tasks,{
      dispatcher:config.agents[0], fusion:true, contextPool:true, researchDomains:[],
      onDialogue: entry => appendFileSync(join(dir,'dialogue.jsonl'),
        JSON.stringify(scrub({time:new Date().toISOString(),...entry})) + '\n'),
      streamIdleTimeoutMs:0, workspaceRoot:ws, runDirectory:dir, runId:id, emit, askHuman
    });
    trace.writeJson('report.json',report);
    json(join(dir,'boards.json'),scrub(boards));
    outcome = {status:report.status,elapsedMs:report.elapsedMs,usage:report.usage,error:report.results[0]?.error};
  } catch (e) {
    outcome = {status:'error',error:String(e.message)};
  }
  const result = scrub({...info,...outcome,calls,http,questions,ended:new Date().toISOString(),
    files:existsSync(ws) ? readdirSync(ws,{recursive:true}) : []});
  results.push(result);
  json(join(dir,'result.json'),result);
  json(join(root,'summary.json'),results);
  console.log('END',folder,result.status,calls,http,result.files,result.error?.slice(0,300));
  if (result.status !== 'success') process.exitCode=1;
  if (fatal || (live && calls <= 1 && result.status !== 'success')) break;
}
