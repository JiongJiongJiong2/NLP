import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseEnv } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';

const [arm, inputArgument] = process.argv.slice(2);
const caps = { 'audit-original': 100, 'repeat': 100, 'audit-repeat': 85, 'protocol': 100,
  'audit-protocol': 85, 'audit-repeat-final': 85, 'audit-challenge': 85, 'repair': 120, 'recheck': 95 };
if (!Object.hasOwn(caps, arm)) throw new Error('Choose an experiment arm.');
const experiment = dirname(fileURLToPath(import.meta.url));
const repo = resolve(experiment, '../../../..');
const installation = process.env.CLINIC_FUSION_ROOT || 'E:/AIE/NLP/project/Agent-Fusion';
const source = join(repo, 'output/final-report-sources/campus-clinic');
const original = join(installation, 'runs/workspace-task-13a588c5-cafacd69');
const root = join(repo, 'runs/final-clinic-20261207');
const id = arm + '-' + randomUUID().slice(0, 8);
const dir = join(root, id);
const ws = join(dir, 'workspace');
const ledger = join(root, 'ledger');
const json = (path) => JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''));
const save = (path, val) => writeFileSync(path, JSON.stringify(val, null, 2) + '\n');
const digest = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
mkdirSync(ws, { recursive: true }); mkdirSync(ledger, { recursive: true });
copyFileSync(fileURLToPath(import.meta.url),join(dir,'runner.mjs'));
const schol = parseEnv(readFileSync(join(repo, '.cache/midtest-20261122.env'), 'utf8'));
const authorizedUrl = new URL(schol.UST_BASE_URL.replace(/\/$/, '') + '/chat/completions');
if (!schol.UST_API_KEY || authorizedUrl.hostname !== 'api1.hkgai.net' || authorizedUrl.protocol !== 'https:' ||
    schol.UST_MODEL !== 't2_hkgai-v3_fp8_1m_e7') throw new Error('School identity mismatch.');
const scrub = text => text.split(schol.UST_API_KEY).join('[REDACTED]').replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]');
const prompt = json(join(source, 'tasks.json'))[0].prompt;
const fence = String.fromCharCode(96).repeat(3);
const roleMap = { 'board-dispatcher':'chief_editor','worker-a':'reporter','worker-b':'fact_checker','worker-c':'editor' };
const roleBlocks = {};
function fencedAfter(header) {
  const index = prompt.indexOf(header);
  if (index < 0) throw new Error('Missing package heading '+header);
  const opening = prompt.indexOf(fence+'text\n',index);
  const begin = opening+fence.length+5;
  const end = prompt.indexOf('\n'+fence,begin);
  if (opening < 0 || end < 0) throw new Error('Missing fenced text at '+header);
  return prompt.slice(begin,end);
}
for (const role of Object.values(roleMap)) roleBlocks[role]=fencedAfter('('+role+')\n');
const taskBody=fencedAfter('# Task 10: Campus Clinic Cost Briefing\n');
const shaText = text => createHash('sha256').update(text,'utf8').digest('hex');
const controller = new AbortController();
let wire = 0, logical = 0, networkFault = false;
function reserve(kind) {
  for (let i = 1; i <= 500; i++) {
    try {
      writeFileSync(join(ledger, kind + '-' + String(i).padStart(3, '0')), id, { flag: 'wx' });
      return i;
    } catch (error) { if (error.code !== 'EEXIST') throw error; }
  }
  controller.abort(); throw new Error('Aggregate 500-call cap reached.');
}
const snapshots = [];
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href !== authorizedUrl.href) {
    appendFileSync(join(dir, 'blocked-external.jsonl'), JSON.stringify({ at: new Date().toISOString(), hostname: url.hostname }) + '\n');
    throw new Error('Package 10 permits only its four mock sources.');
  }
  if (++wire > caps[arm]) { controller.abort(); throw new Error('Arm HTTP cap reached.'); }
  const number = reserve('http');
  const prefix = join(dir, 'http-' + String(number).padStart(3, '0'));
  if (arm === 'protocol') {
    const body = init?.body ?? (input instanceof Request ? await input.clone().text() : null);
    const messages = JSON.parse(body).messages;
    const visibility = messages.map(m => {
      const content = typeof m.content === 'string' ? m.content : JSON.stringify(m.content || '');
      return {author:m.role, prompts:Object.keys(roleBlocks).filter(r=>content.includes(roleBlocks[r])),
        fullTask:content.includes(taskBody)||content.includes(JSON.stringify(taskBody).slice(1,-1)), readmeHeading:content.includes('## How to Use')};
    });
    appendFileSync(join(dir,'role-visibility.jsonl'),JSON.stringify({http:number,visibility})+'\n');
  }
  save(prefix + '.json', { at: new Date().toISOString(), state: 'initiated', model: schol.UST_MODEL });
  let response;
  try {
    response = await nativeFetch(input, { ...init, redirect: 'error' });
  } catch (error) {
    const msg = scrub(String(error.message) + ' ' + String(error.cause?.message || ''));
    save(prefix + '.json', { at: new Date().toISOString(), state: 'connection-error', message: msg });
    networkFault = true; controller.abort(); throw error;
  }
  save(prefix + '.json', { at: new Date().toISOString(), state: 'headers', status: response.status });
  const copy = response.clone();
  snapshots.push(copy.text().then(body => writeFileSync(prefix + '.response.txt', scrub(body)))
    .catch(error => save(prefix + '.stream-error.json', { message: scrub(error.message) })));
  return response;
};

const imp = name => import(pathToFileURL(join(installation, 'dist', name + '.js')).href);
const { runCollaboration } = await imp('collaboration/engine');
const { parseConfig } = await imp('config');
const { TraceRecorder } = await imp('trace');
const old = json(join(original, 'config.json'));
delete old.runtime.apiKey; delete old.runtime.baseUrl;
old.callPolicy = 'bounded'; old.maxModelCalls = caps[arm]; old.outputDir = root;
const cfg = parseConfig(old, schol);
const extendedReview = ['audit-repeat-final','audit-protocol','audit-challenge','recheck'].includes(arm);
if (extendedReview) cfg.runtime.contextWindow = 65536;
if (arm === 'protocol') {
  cfg.agents = cfg.agents.map(a=>({...a,id:roleMap[a.id],systemPrompt:roleBlocks[roleMap[a.id]]}));
}
const trace = new TraceRecorder(id, root, [schol.UST_API_KEY]);
const rubric = json(join(experiment, 'rubric.json'));
const audit = arm.startsWith('audit-') || arm === 'recheck';
const snapshotRoot = arm === 'audit-original' ? join(source,'submitted') : inputArgument && resolve(inputArgument);
const locked = {};
function copyDocuments(from,to,prefix='') {
  for (const f of readdirSync(from,{withFileTypes:true})) {
    const name=prefix+f.name;
    if (f.isDirectory()) {
      mkdirSync(join(to,f.name),{recursive:true});
      copyDocuments(join(from,f.name),join(to,f.name),name+'/');
    } else if (f.isFile() && /\.(md|txt)$/i.test(f.name)) {
      copyFileSync(join(from,f.name),join(to,f.name));
      locked[name]=digest(join(to,f.name));
    }
  }
}
if (audit) {
  if (!snapshotRoot) throw new Error('Expected a workspace with submitted documents.');
  const docs = join(ws,'submission');
  mkdirSync(docs);
  copyDocuments(snapshotRoot,docs);
} else if (arm === 'repair') {
  if (!snapshotRoot) throw new Error('Expected the failed original audit workspace.');
  copyDocuments(join(snapshotRoot,'submission'),ws);
  const signedAudit = join(dirname(snapshotRoot),'frozen-submission','audit.json');
  if (!existsSync(signedAudit) || digest(signedAudit)!==digest(join(snapshotRoot,'audit.json'))) {
    throw new Error('Repair requires a version-matched sealed reviewer finding.');
  }
  copyFileSync(signedAudit,join(ws,'prior-audit.json'));
  locked['prior-audit.json']=digest(signedAudit);
}
const tasks = [{ id: arm, ...(audit ? { agentId:'worker-b' } : {}),
  prompt: audit ? [
    'Independent post-class QA of the files in submission/. You have not produced these artifacts in this session. Use board/workspace tools to list and read all deliverables in full. If a single file contains multiple products, assess their identifiable sections separately, name their section boundaries, and count each complete briefing/post including its heading. Never edit or replace any file under submission/. Evaluate the source snapshot only. Use real text_stats on the full saved briefing and social post; if a proof is unavailable, report insufficient.',
    'Review the complete brief and all rubric items, including factual scope, words and usability. Use artifact_check or the available evidence-recording tools where appropriate. Do not browse, contact others or add sources. Do not trust earlier summaries. Write audit.json in the workspace root with snapshot file paths and hashes from your read receipts, wordCounts, one object per C01–C10 (id, verdict, short observed evidence and file/quote), and overall verdict. Provide exact actionable repairs if any. Return your own audit via the normal delivery tools. A succinct plan and concise report suffice.',
    'Evaluation rubric: '+JSON.stringify(rubric), 'Original teacher brief and mock materials:\n'+prompt,
    'The original requester confirmed the audience was all new students.',
    ...(extendedReview ? ['The planner should assign a single verification subtask to worker-b. Keep audit.json succinct (at most 1,000 words). Once its file and a version receipt exist from that QA subtask, the root reviewer should use the existing evidence, claim the final task and deliver only audit.json. A few sentences in the final answer suffice.'] : []),
    ...(['audit-challenge','recheck'].includes(arm) ? ['C06 merits a per-product comparison. Read the exact student-status statement in the saved social post and the corresponding statement in the briefing, then show each next to MOCK 2. Independently decide whether each statement is supported; distinguish explicit source statements, silence, and an inference. Apply the original rubric unchanged. Indicate how the per-product result affects C06 and the overall verdict.'] : [])
  ].join('\n\n') : arm === 'repair' ? [
    prompt, 'The original requester confirmed the audience was all new students. Existing Markdown outputs are exact copies of the prior submission. Read prior-audit.json with real tools. Assign the original final editor worker-c to repair the identified defects in the existing originally named submission. Preserve its product boundaries and unrelated text. Send its version to a different reviewer worker-b for a recheck against the original brief and the specific disputed claim. Deliver only the updated reader-facing document(s), excluding prior-audit.json and working notes. A later clean session will review the submitted versions.'
  ].join('\n\n') : arm === 'protocol' ? taskBody : prompt }];
save(join(dir, 'settings.json'), { id, arm, startedAt:new Date().toISOString(), sourceInput: snapshotRoot || null, locked,
  packageDigest:digest(join(source,'tasks.json')), rubricDigest:digest(join(experiment,'rubric.json')), configDigest:digest(join(original,'config.json')),
  engineDigest:digest(join(installation,'dist/collaboration/engine.js')), roles:cfg.agents.map(a=>a.id),
  limits:{logicalPerArm:caps[arm],httpPerArm:caps[arm],allArms:500}, model:schol.UST_MODEL, endpointHost:authorizedUrl.host,
  temperature:cfg.runtime.temperature, contextWindow:cfg.runtime.contextWindow, maxOutputTokens:cfg.runtime.maxOutputTokens,
  runtimeTimeoutMs:cfg.runtime.timeoutMs, sourceProtocol:'four supplied mock sources only',
  clarification:'controlled replay only for audience and language',
  strictPackageInput: arm === 'protocol' ? { taskBodySha256: shaText(taskBody),
    rolePromptSha256:Object.fromEntries(Object.entries(roleBlocks).map(([k,v])=>[k,shaText(v)])) } : null });
trace.writeJson('tasks.json', tasks);
const emit = (type,data,scope) => {
  if (type === 'runtime.model_call_started') { reserve('logical'); logical++; }
  trace.emit(type,data,scope);
};
try {
  const { report, boards } = await runCollaboration(cfg,tasks,{ dispatcher:cfg.agents.find(a=>a.capabilities.includes('dispatch')),
    workspaceRoot:ws, runDirectory:dir, runId:id, emit, fusion:true, contextPool:true,
    researchDomains:[], signal:controller.signal,
    askHuman:async ({agentId,text}) => {
      const answer = /读者|受众|针对.{0,15}学生/.test(text) ? '所有' : /audience|reader/i.test(text) ? '中文问我' :
        'No recorded classroom answer for this question. Work with the four mock sources and mark any uncertainty.';
      appendFileSync(join(dir,'clarifications.jsonl'),JSON.stringify({agentId,text,answer,replayed:true})+'\n'); return answer;
    } });
  trace.writeJson('report.json',report);
  writeFileSync(join(dir,'boards.json'),scrub(JSON.stringify(boards,null,2)));
  const preserved = !audit || Object.entries(locked).every(([f,h])=>digest(join(ws,'submission',f))===h);
  await Promise.all(snapshots);
  const status = {id,arm,status:report.status,logical,wireAttempts:wire,providerResponses:snapshots.length,
    elapsedMs:report.elapsedMs,usage:report.usage,preserved,rootFiles:readdirSync(ws),networkFault,endedAt:new Date().toISOString()};
  save(join(dir,'result.json'),status); console.log(JSON.stringify(status));
  if (!preserved || report.status !== 'success' || networkFault) process.exitCode=1;
} catch (error) {
  await Promise.all(snapshots);
  save(join(dir,'result.json'),{id,arm,status:'error',logical,wireAttempts:wire,networkFault,error:scrub(String(error.message))});
  console.error('Run stopped:',id,scrub(String(error.message))); process.exitCode=1;
}
