import assert from 'node:assert/strict';
import { createHash, randomInt, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, parseEnv } from 'node:util';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../../../..');
const runs = join(repo, 'runs/final-report-context-pool');
const manifestFile = join(repo, 'output/cxq-test-artifacts/runs/cxq-claim-first-acceptance-20261124/source-manifest.json');
const frozenDigest = '1e605707f3ed2f3efc29fafd6195f447e6be8fcc6860c5f0eec13ec7204647f7';
const schoolEndpoint = 'https://api1.hkgai.net/v1';
const schoolModel = 't2_hkgai-v3_fp8_1m_e7';
const protocolVersion = 'ticket-pair-v1';
const options = parseArgs({options: {
  workspace: {type: 'string'}, series: {type: 'string', default: 'hkgai-20261207'},
  pairs: {type: 'string', default: '3'}, 'arm-cap': {type: 'string', default: '40'},
  budget: {type: 'string'}, arm: {type: 'string'}, live: {type: 'boolean'},
  all: {type: 'boolean'}, summarize: {type: 'boolean'}, 'self-test': {type: 'boolean'},
  'resume-after-stop': {type: 'boolean'},
}}).values;
assert(/^[a-z0-9][a-z0-9-]{0,63}$/.test(options.series), 'Invalid series name');
const root = join(runs, options.series);
const workspace = resolve(options.workspace ?? join(homedir(), '.codex/worktrees/cxq-capability-fusion/NLP/runs/cxq-claim-first-acceptance-20261124/workspace'));
const readJson = path => JSON.parse(readFileSync(path, 'utf8'));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const digest = path => sha(readFileSync(path));
function save(path, data, exclusive = false) {
  mkdirSync(dirname(path), {recursive: true});
  const bytes = JSON.stringify(data, null, 2) + '\n';
  if (exclusive) return writeFileSync(path, bytes, {flag: 'wx', mode: 0o600});
  const temp = path + '.' + randomUUID() + '.tmp';
  writeFileSync(temp, bytes, {flag: 'wx', mode: 0o600});
  renameSync(temp, path);
}
function number(value, low, high, name) {
  const n = Number(value);
  assert(Number.isSafeInteger(n) && n >= low && n <= high, 'Invalid ' + name);
  return n;
}
const pairs = number(options.pairs, 1, 5, 'pair count');
const armCap = number(options['arm-cap'], 24, 40, 'per-arm cap');
const schedule = Array.from({length: pairs}, (_, i) => (i % 2 ? ['on', 'off'] : ['off', 'on'])
  .map(arm => ({ id: (i + 1) + '-' + arm, pair: i + 1, arm }))).flat();
const planFile = join(root, 'design.json');
const driverHash = digest(fileURLToPath(import.meta.url));
const outcomePath = id => join(root, id, 'outcome.json');
const dispatcher = {id: 'lead', capabilities: ['dispatch'], systemPrompt: 'Plan the specified two-role handoff. Assign one preparation step to intake and final delivery to reviewer.'};
const intake = {id: 'intake', capabilities: ['files'], systemPrompt: 'Collect the requester details and save the requested ticket. Post a short handoff.'};
const reviewer = {id: 'reviewer', capabilities: ['review'], systemPrompt: 'Inspect the saved ticket, match it against the recorded requester reply, and deliver the requested values.'};
const tasks = [{id: 'ticket', agentId: reviewer.id, prompt: 'Synthetic release desk exercise. Intake must ask the requester for the ticket code and cutoff, then save ticket.json with string fields code and cutoff. Only intake has access to the requester. The reviewer must check the saved file against the recorded reply and state both values in the final answer. Use only this workspace. No web research.'}];
const cases = ['campus equipment pickup','library reservation pickup','workshop registration','photography studio access','student society room key collection'];

async function loadCandidate() {
  assert.equal(digest(manifestFile), frozenDigest);
  const files = readJson(manifestFile).files;
  assert.equal(Object.keys(files).length, 116);
  for (const [name, expected] of Object.entries(files)) assert.equal(digest(join(workspace, name)), expected, name);
  const lock = readJson(join(workspace, 'package-lock.json')).packages;
  for (const pkg of ['@mariozechner/pi-ai', '@mariozechner/pi-agent-core', 'tsx', 'playwright-core']) {
    const path = 'node_modules/' + pkg;
    assert.equal(readJson(join(workspace, path, 'package.json')).version, lock[path].version, pkg);
  }
  return import(pathToFileURL(join(workspace, 'src/index.ts')).href);
}

function getDesign() {
  const known = {protocolVersion, series: options.series, driverSha256: driverHash,
    frozenDigest, endpoint: schoolEndpoint, model: schoolModel, pairs, armCap, maxTurns: 16,
    maxTasks: 20, timeoutPerExecutionMs: 180000, schedule, caseDescriptions: cases.slice(0,pairs), perArmWallLimitMs: 420000};
  if (!existsSync(planFile)) {
    // Persist random fixtures outside every agent workspace, before observing any model output.
    const expected = Array.from({length: pairs}, () => ({
      code: 'PILOT-' + randomUUID().slice(0, 8), cutoff: String(randomInt(24)).padStart(2,'0') + ':' + String(randomInt(60)).padStart(2,'0') + ' UTC',
    }));
    save(planFile, {...known, expected}, true);
  }
  const {expected, ...recorded} = readJson(planFile);
  assert.deepEqual(recorded, known, 'Design changed; use its original options or a fresh series');
  return {expected, ...recorded};
}

// Cap actual transport attempts, including SDK retries, before any request is sent.
function limitedTransport(original, limit, stop) {
  const state = {started: 0, httpOK: 0, statuses: []};
  async function guarded(input, init) {
    const url = new URL(input instanceof Request ? input.url : input);
    const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
    assert(url.href === schoolEndpoint + '/chat/completions' && method === 'POST', 'Only the school model transport is enabled');
    if (state.started >= limit) { stop('transport-cap'); throw Error('Transport cap reached'); }
    state.started++;
    try {
      const response = await original(input, {...init, redirect: 'error'});
      state.statuses.push(response.status);
      if (response.ok) state.httpOK++;
      else if (!state.httpOK || [401, 402, 403, 429].includes(response.status)) stop('school-http-' + response.status);
      return response;
    } catch (error) {
      if (!state.httpOK) stop('startup-network-error');
      throw error;
    }
  }
  return {guarded, state};
}

function inspectDelivery(expected, report, ticket, actualDelivery, replies) {
  const result = report?.results?.find(r => r.taskId === 'ticket');
  const values = [expected.code, expected.cutoff];
  const checks = {
    requesterAnswered: replies > 0,
    fileMatches: ticket?.code === expected.code && ticket?.cutoff === expected.cutoff,
    answerMatches: values.every(value => result?.answer?.includes(value) === true),
    reviewerDelivered: actualDelivery && result?.agentId === reviewer.id && result.status === 'success',
  };
  return {...checks, passed: report?.status === 'success' && Object.values(checks).every(Boolean)};
}

function schoolEnvironment() {
  const env = parseEnv(readFileSync(join(repo, '.cache/midtest-20261122.env'), 'utf8'));
  assert([schoolEndpoint, schoolEndpoint + '/'].includes(env.UST_BASE_URL), 'School endpoint mismatch');
  assert(env.UST_API_KEY?.trim() && env.UST_MODEL === schoolModel, 'School credentials or model missing');
  return {UST_BASE_URL: schoolEndpoint, UST_MODEL: schoolModel, UST_API_KEY: env.UST_API_KEY};
}

async function runArm(api, item, design, env) {
  const dir = join(root, item.id);
  mkdirSync(dir); // Atomic reservation. A prior attempt is never overwritten.
  const startedAt = new Date().toISOString();
  const pairTasks = tasks.map(t => ({...t,prompt: 'The incoming ticket is for '+design.caseDescriptions[item.pair-1]+'. '+t.prompt}));
  save(join(dir, 'reservation.json'), {startedAt, pid: process.pid, id: item.id, cap: armCap}, true);
  const runId = 'execution';
  const cfg = api.parseConfig(readJson(join(workspace, 'configs/ust.example.json')), env);
  cfg.name = 'controlled-ticket-context-pool'; cfg.agents = [dispatcher,intake,reviewer];
  cfg.callPolicy = 'bounded'; cfg.maxModelCalls = armCap; cfg.maxTasks = design.maxTasks;
  cfg.runtime.maxTurns = design.maxTurns; cfg.runtime.timeoutMs = design.timeoutPerExecutionMs;
  const trace = new api.TraceRecorder(runId, dir, [env.UST_API_KEY]);
  trace.writeJson('config.json', {...cfg, runtime: {...cfg.runtime, apiKey: '[REDACTED]'}, contextPool: item.arm === 'on', fusion: true, deepseekThinking: false});
  trace.writeJson('tasks.json', pairTasks);
  const controller = new AbortController();
  let stopped = null, report, logical = 0, replies = 0, reviewDelivery = null, firstResponse = false;
  const lookups = [], individual = [];
  const stop = reason => { stopped ??= reason; controller.abort(); };
  const timeout = setTimeout(() => stop('wall-timeout'), design.perArmWallLimitMs);
  timeout.unref();
  const interrupt = () => stop('operator-interrupt');
  process.once('SIGINT', interrupt);
  const original = globalThis.fetch;
  const transport = limitedTransport((...args) => original(...args), armCap, stop);
  globalThis.fetch = (input, init) => {
    if (controller.signal.aborted) throw Error('Arm already stopped');
    return transport.guarded(input, init);
  };
  const expected = design.expected[item.pair - 1];
  const artifacts = join(trace.directory, 'artifacts');
  try {
    ({report} = await api.runCollaboration(cfg, pairTasks, {
      runId, runDirectory: trace.directory, workspaceRoot: artifacts, dispatcher, fusion: true, contextPool: item.arm === 'on',
      deepseekThinking: false, researchDomains: [], streamIdleTimeoutMs: 0, signal: controller.signal,
      emit(type, data, scope = {}) {
        trace.emit(type, data, scope);
        if (type === 'runtime.model_call_started') logical++;
        if (type === 'runtime.model_call_finished') {
          if (data.firstProgressMs !== undefined || data.streamedCharacters > 0) firstResponse = true;
          else if (logical === 1 && !firstResponse) stop('first-call-no-progress');
        }
        if (type === 'member.soleil.context.lookup' && scope.agentId === reviewer.id) lookups.push(data.entryIds ?? []);
        if (type === 'member.soleil.blackboard.delivered' && scope.agentId === reviewer.id && scope.taskId === 'ticket') reviewDelivery = data.files ?? [];
        if (type === 'task.started') individual.push([scope.agentId, scope.taskId]);
      },
      askHuman: async ({agentId}) => {
        if (agentId !== intake.id) return 'Only intake receives the details. Consult the recorded reply.';
        replies++;
        return 'Scripted requester reply: ticket code ' + expected.code + ', cutoff ' + expected.cutoff + '.';
      },
    }));
    trace.writeJson('report.json', report);
  } catch (e) {
    stop('runtime-error');
    trace.emit('experiment.error', {error: String(e instanceof Error ? e.message : e)});
  } finally {
    globalThis.fetch = original;
    clearTimeout(timeout);
    process.removeListener('SIGINT', interrupt);
  }
  let ticket = null;
  const ticketFile = join(artifacts, 'ticket.json');
  try { ticket = readJson(ticketFile); } catch { /* An absent or malformed ticket fails file validation. */ }
  const deliveredTicket = existsSync(ticketFile) && Array.isArray(reviewDelivery) &&
    reviewDelivery.some(f => f.path === 'ticket.json' && f.sha256 === digest(ticketFile));
  const checks = inspectDelivery(expected, report, ticket, deliveredTicket, replies);
  if (logical > armCap || transport.state.started > armCap || (report?.usage?.modelCalls ?? 0) > armCap) stop('invalid-budget-accounting');
  if (logical > 0 && transport.state.started === 0) stop('missing-transport-accounting');
  if (!firstResponse) stop('no-model-response');
  const outcome = { ...item, startedAt, endedAt: new Date().toISOString(), status: report?.status ?? 'failed',
    stopReason: stopped, elapsedMs: report?.elapsedMs ?? null, checks, accepted: checks.passed && !stopped,
    requesterReplies: replies, reviewerLookupEntryIds: lookups, startedRoles: individual,
    logicalCalls: logical, http: transport.state, usage: report?.usage ?? null };
  save(outcomePath(item.id), outcome, true);
  return outcome;
}

function summary(design) {
  const slots = design.schedule.map(s => existsSync(outcomePath(s.id)) ? readJson(outcomePath(s.id)) :
    {...s, status: existsSync(join(root,s.id)) ? 'reserved-no-outcome' : 'not-started'});
  const paired = design.expected.map((_, i) => {
    const arms = slots.filter(s => s.pair === i+1);
    const [off,on] = ['off','on'].map(a => arms.find(s => s.arm === a));
    if (![off,on].every(s => typeof s.accepted === 'boolean')) return {pair:i+1, bothObserved:false};
    return {pair:i+1, bothObserved:true, bothAccepted:off.accepted && on.accepted, offAccepted:off.accepted, onAccepted:on.accepted,
      deltaCallsOnMinusOff: on.logicalCalls-off.logicalCalls,
      deltaMsOnMinusOff: [on.elapsedMs,off.elapsedMs].every(Number.isFinite) ? on.elapsedMs-off.elapsedMs : null};
  });
  return {protocolVersion, series:design.series, frozenDigest, schoolModel, pairs:design.pairs, perArmCap:design.armCap, slots, paired};
}

async function selfTest(api) {
  const original = globalThis.fetch;
  globalThis.fetch = () => { throw Error('Offline self-test forbids network'); };
  try {
    const cfg = api.parseConfig(readJson(join(workspace, 'configs/mock.json')));
    cfg.maxModelCalls = 1; cfg.callPolicy = 'bounded';
    const report = await api.runExperiment(cfg, readJson(join(workspace,'examples/tasks.json')), new api.PiRuntime(cfg.runtime), () => {});
    assert.equal(report.usage.modelCalls, 1); assert.equal(report.status, 'failed');
    let sent = 0, stopped;
    const {guarded} = limitedTransport(async () => {sent++;return new Response('OK');}, 1, reason => {stopped=reason;});
    await assert.rejects(guarded('https://example.org', {method:'POST'}));
    await guarded(schoolEndpoint+'/chat/completions',{method:'POST'});
    await assert.rejects(guarded(schoolEndpoint+'/chat/completions',{method:'POST'}));
    assert.equal(sent,1); assert.equal(stopped,'transport-cap');
    const ticket = {code:'TEST-CODE',cutoff:'11:59 UTC'};
    const result = {status:'success',results:[{taskId:'ticket',agentId:'reviewer',status:'success',answer:'TEST-CODE 11:59 UTC'}]};
    assert(inspectDelivery(ticket,result,ticket,true,1).passed);
    assert(!inspectDelivery(ticket,result,{...ticket, cutoff:'wrong'},true,1).passed);
    assert(!inspectDelivery(ticket,result,ticket,false,1).passed);
    assert(!inspectDelivery(ticket,result,ticket,true,0).passed);
    assert(!JSON.stringify(api.redact({message:'token=SYNTHESECRET',apiKey:'SYNTHESECRET'},['SYNTHESECRET'])).includes('SYNTHESECRET'));
    console.log('PASS: frozen source, pinned dependencies, one-call mock budget, school-only transport cap, delivery checks, redaction. Real model calls: 0.');
  } finally { globalThis.fetch=original; }
}

async function main() {
  assert([options.live,options.summarize,options['self-test']].filter(Boolean).length<=1,'Select one execution mode');
  if (options.summarize) {
    const design = readJson(planFile);
    save(join(here, 'summary-'+options.series+'.json'), summary(design));
    console.log('Wrote summary of existing run records.'); return;
  }
  const api = await loadCandidate();
  if (!options.live) {
    if (options['self-test']) await selfTest(api);
    else console.log('Offline preflight passed. The frozen candidate and pinned dependencies are available. See README.md for live controls.');
    return;
  }
  const budget = number(options.budget,1,400,'explicit cumulative authorized calls');
  assert(!(options.all && options.arm),'Choose either all eligible arms or a single arm');
  const env = schoolEnvironment();
  const design = getDesign();
  const initial = summary(design);
  if (initial.slots.some(s=>s.status==='reserved-no-outcome')) throw Error('A reserved arm has no terminal outcome. Inspect its preserved trace before starting another arm.');
  const remaining = initial.slots.filter(s => s.status === 'not-started');
  if (options.arm) assert.equal(options.arm,remaining[0]?.id,'Single arm must be the next preregistered slot');
  const completed = initial.slots.filter(s => s.status !== 'not-started');
  if (completed.at(-1)?.stopReason && !options['resume-after-stop']) throw Error('Previous arm stopped. Inspect outcome, then explicitly resume after the cause is resolved.');
  for (const item of options.all ? remaining : remaining.slice(0,1)) {
    // Count every launched arm at its full reservation, even when it stopped early.
    const required = (schedule.findIndex(s=>s.id===item.id)+1)*armCap;
    if (required>budget) { console.log('Stopped before '+item.id+': remaining authorization cannot reserve this arm.'); break; }
    const row = await runArm(api,item,design,env);
    save(join(here,'summary-'+options.series+'.json'), summary(design));
    console.log(JSON.stringify({id:item.id,status:row.status,accepted:row.accepted,logicalCalls:row.logicalCalls,httpRequests:row.http.started,stopReason:row.stopReason}));
    if (row.stopReason) { process.exitCode=2; break; }
  }
}
await main().catch(e => { console.error(String(e.message)); process.exitCode=1; });
