import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createInterface } from 'node:readline/promises';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import type { AgentRuntime, WorkUnitReceipt } from '../src/core/contracts.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { runScenario } from '../src/scenarios/runner.js';
import { createAdapter } from '../src/strategies/bounty/course-natural/scenario.js';
import { stageCallsAvailable, stageReserve, stageWorkPhase } from '../src/strategies/bounty/course-natural/stage-budget.js';
import { compactCourseMessages } from '../src/strategies/bounty/course-natural/review-context.js';
import { RESPONSE_STREAM_DISCONNECTED } from '../src/runtime/wire-stream.js';
import { isolatedCodeTool } from '../src/strategies/bounty/performance-pipeline/code-tool.js';
import { canonical, digest } from '../src/strategies/bounty/text-evidence/contracts.js';
import { evidenceConfig, publicEvidenceConfig } from './evidence-help-config.js';
import { RequestJournal } from './performance-pipeline/journal.js';

const [command, ...args] = process.argv.slice(2);
const { values } = parseArgs({ args, options: {
  out: { type: 'string' }, plan: { type: 'string' }, authorization: { type: 'string' },
  pack: { type: 'string' }, scope: { type: 'string' }, materials: { type: 'string' },
  rubric: { type: 'string' }, human: { type: 'string' }, scenario: { type: 'string' },
  'newsroom-copyedited': { type: 'boolean' },
  'newsroom-revise': { type: 'string' },
  'fund-task2': { type: 'boolean' },
  'fund-slide-audit': { type: 'string' },
  'fund-revise': { type: 'string' },
  'fund-task1': { type: 'boolean' },
  'newsroom-task2': { type: 'boolean' },
  'newsroom-task1': { type: 'boolean' },
  'owner-handoff': { type: 'string' },
  'task2-from-snapshot': { type: 'string' },
  'task1-time-only': { type: 'boolean' },
  'task1-use-stage-time': { type: 'boolean' },
  'task1-module-checks': { type: 'boolean' },
  'compact-software-context': { type: 'boolean' },
} });
function required(value: string | undefined): string {
  if (!value) throw Error('Missing required course option.');
  return value;
}
function files(path: string): string[] {
  if (!statSync(path).isDirectory()) return [path];
  return readdirSync(path).sort().flatMap(name => files(join(path, name)));
}
const hash = (path: string) => digest(readFileSync(path));
const save = (path: string, value: unknown) =>
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
const configPath = 'configs/bounty/performance-pipeline.json';
const baseConfig = (live: boolean, timeOnly = false) => {
  const config = evidenceConfig(configPath, live);
  config.runtime.outputTokenPolicy = 'provider-default';
  config.runtime.timeoutMs = 105_000;
  config.runtime.maxTurns = 56;
  config.maxTasks = 24;
  config.maxModelCalls = timeOnly ? Number.MAX_SAFE_INTEGER : 112;
  return config;
};

if (command === 'plan') {
  const out = resolve(required(values.out));
  const packPath = required(values.pack);
  const { pack, hash: packSha256 } = loadScenarioPack(packPath);
  const root = values.materials;
  const rubricPath = required(values.rubric);
  const scope = required(values.scope);
  if (!['smoke', 'mid-test'].includes(scope)) throw Error('Invalid course scope.');
  const selected = values.scenario ? pack.scenarios.filter(s => s.id === values.scenario) : pack.scenarios;
  if (!selected.length || scope === 'smoke' && values.scenario) throw Error('Invalid scenario selection.');
  const snapshot = values['task2-from-snapshot'];
  if (snapshot && (root || values['task1-time-only'] || !statSync(snapshot).isDirectory() || !selected[0]?.stages.some(stage => stage.id === 'task-2'))) throw Error('Invalid Task 2 snapshot selection.');
  const fundTask2 = values['fund-task2'] === true;
  const fund = fundTask2 || values['fund-task1'] === true;
  if (fundTask2 && values['fund-task1']) throw Error('Select one fund stage.');
  const fundRevision = values['fund-revise'];
  const fundSlideAudit = values['fund-slide-audit'];
  if (fundSlideAudit && (!fundTask2 || !fundRevision)) throw Error('Slide audit requires a Fund Task 2 revision.');
  if (fundRevision && !fund) throw Error('Fund revision requires Fund Task 1.');
  if (fund && (values.scenario !== 'fund' || !root || snapshot || values['task1-module-checks'])) throw Error('Invalid Fund Task 1 selection.');
  const newsroomTask2 = values['newsroom-task2'] === true;
  const newsroom = newsroomTask2 || values['newsroom-task1'] === true;
  if (newsroomTask2 && (values['newsroom-task1'])) throw Error('Select one newsroom stage.');
  const newsroomRevision = values['newsroom-revise'];
  if (values['newsroom-copyedited'] && !newsroomRevision) throw Error('Copyedit requires a newsroom revision snapshot.');
  if (newsroomRevision && (!newsroom || !selected[0]?.stages.some(stage => stage.id === 'task-1'))) throw Error('Invalid newsroom revision.');
  if (newsroom && (values.scenario !== 'newsroom' || !root || snapshot || values['task1-module-checks'])) throw Error('Invalid Newsroom Task 1 selection.');
  const timeOnly = fund || newsroom || Boolean(snapshot) || values['task1-time-only'] === true;
  const ownerHandoff = values['owner-handoff'];
  if (ownerHandoff && !snapshot) throw Error('Owner handoff requires a frozen workspace.');
  const useStageTime = values['task1-use-stage-time'] === true;
  const moduleChecks = values['task1-module-checks'] === true;
  const compactSoftwareContext = values['compact-software-context'] === true;
  if (compactSoftwareContext && (scope !== 'mid-test' || values.scenario !== 'software' || timeOnly)) {
    throw Error('Context compaction is scoped to the standard two-stage software plan.');
  }
  if (moduleChecks && !useStageTime) throw Error('Saved-module checks require the software Task 1 stage-time plan.');
  if (useStageTime && !timeOnly) throw Error('Stage-time work units require a single-stage plan.');
  if (timeOnly && (scope !== 'mid-test' || values.scenario !== (fund ? 'fund' : newsroom ? 'newsroom' : 'software') || selected[0]?.stages[0]?.id !== 'task-1')) {
    throw Error('Time-only execution requires a supported single-stage Mid Test scenario.');
  }
  const human = values.human ?? 'capture';
  if (!['capture', 'terminal'].includes(human)) throw Error('Invalid human mode.');
  const paths = [...files('src').filter(f => f.endsWith('.ts')), ...files(join(packPath, '..')),
    'evaluation/course-mid-test.ts', 'evaluation/evidence-help-config.ts', 'evaluation/performance-pipeline/journal.ts',
    ...(ownerHandoff ? [ownerHandoff] : []), ...(fundRevision ? files(fundRevision) : []), ...(fundSlideAudit ? [fundSlideAudit] : []), ...(newsroomRevision ? files(newsroomRevision) : []), 'examples/course-natural.ts', 'package.json', 'package-lock.json', configPath, rubricPath, ...(snapshot ? files(snapshot) : root ? files(root) : [])];
  const manifest = Object.fromEntries([...new Set(paths)].map(p => [p, hash(p)]));
  const plan = {
    version: 'course-mid-test-plan-v1', scope, packPath, packSha256, rubricPath, human,
    createdAt: new Date().toISOString(), platformCommit: '9833d6de5a1c8f381f62b3cd5df2872fa4fc4a57',
    referencePlan: 'b1aba07774386024d3d496ef52faab6cc5d75761baee85415ee03eeeb5179275',
    cutoff: '2026-11-17', scenarioIds: selected.map(s => s.id), materials: root ?? null, manifest,
    ...(snapshot ? { initialWorkspace: snapshot } : {}),
    ...(newsroomRevision ? { newsroomRevision, newsroomCopyedited: values['newsroom-copyedited'] === true } : {}),
    ...(ownerHandoff ? { ownerHandoff } : {}),
    ...(fund ? { fundTask1: !fundTask2, fundTask2 } : {}),
    ...(fundRevision ? { fundRevision } : {}),
    ...(fundSlideAudit ? { fundSlideAudit } : {}),
    ...(newsroomTask2 ? { newsroomTask2: true } : {}),
    ...(timeOnly ? { stageSelection: [snapshot || newsroomTask2 || fundTask2 ? 'task-2' : 'task-1'] } : {}),
    ...(useStageTime ? { unitDeadlinePolicy: 'remaining-stage' } : {}),
    ...(moduleChecks ? { artifactModuleChecks: true } : {}),
    ...(compactSoftwareContext ? { compactSoftwareContext: true } : {}),
    config: publicEvidenceConfig(baseConfig(false, timeOnly)), stageCalls: timeOnly ? null : 56, stageWallMs: newsroom || fund ? 1_200_000 : 900_000, unitWallMs: 210_000, requestWallMs: newsroom || fund ? 180_000 : 75_000, closeReserveCalls: 22, closeReserveMs: 240_000, ownerReserveCalls: 6, ownerReserveMs: 90_000, sessionWallMs: 1_800_000,
  };
  mkdirSync(out, { recursive: true });
  const sourceSnapshot = join(out, 'source-snapshot');
  mkdirSync(sourceSnapshot);
  for (const [path, sha] of Object.entries(manifest)) {
    const target = join(sourceSnapshot, sha);
    if (!existsSync(target)) writeFileSync(target, readFileSync(path), { flag: 'wx', mode: 0o600 });
  }
  const path = join(out, 'plan.json');
  save(path, plan);
  writeFileSync(path + '.sha256', hash(path) + '\n', { flag: 'wx' });
  console.log(path, hash(path));
} else if (command === 'run') {
  const path = required(values.plan);
  const planSha256 = hash(path);
  const plan = JSON.parse(readFileSync(path, 'utf8'));
  if (plan.version !== 'course-mid-test-plan-v1' || readFileSync(path + '.sha256', 'utf8').trim() !== planSha256 ||
      Object.entries(plan.manifest).some(([p, expected]) => hash(p) !== expected)) throw Error('MID_PLAN_DRIFT');
  const approvalPath = required(values.authorization);
  const approval = JSON.parse(readFileSync(approvalPath, 'utf8'));
  const { pack, hash: packSha256 } = loadScenarioPack(plan.packPath);
  const timeOnly = plan.stageCalls === null;
  const useStageTime = plan.unitDeadlinePolicy === 'remaining-stage';
  const moduleChecks = plan.artifactModuleChecks === true;
  const compactSoftwareContext = plan.compactSoftwareContext === true;
  if (compactSoftwareContext && (plan.scope !== 'mid-test' || canonical(plan.scenarioIds) !== '["software"]' || timeOnly)) {
    throw Error('MID_BAD_COMPACT_CONTEXT_SCOPE');
  }
  if (moduleChecks && !useStageTime) throw Error('MID_BAD_MODULE_CHECK_SCOPE');
  if (plan.unitDeadlinePolicy !== undefined && (!timeOnly || !useStageTime)) throw Error('MID_BAD_UNIT_DEADLINE_POLICY');
  if (timeOnly && (plan.scope !== 'mid-test' || !(canonical(plan.scenarioIds) === '["software"]' || (plan.fundTask1 === true || plan.fundTask2 === true) && canonical(plan.scenarioIds) === '["fund"]' || canonical(plan.scenarioIds) === '["newsroom"]' && !plan.initialWorkspace && !moduleChecks) ||
      canonical(plan.stageSelection) !== canonical([plan.initialWorkspace || plan.newsroomTask2 || plan.fundTask2 ? 'task-2' : 'task-1']))) throw Error('MID_BAD_TIME_ONLY_SCOPE');
  if (!timeOnly && plan.stageSelection !== undefined) throw Error('MID_BAD_STAGE_SELECTION');
  const selected = pack.scenarios.filter(s => plan.scenarioIds.includes(s.id)).map(scenario =>
    timeOnly ? { ...scenario, stages: scenario.stages.filter(stage => stage.id === plan.stageSelection[0]) } : scenario);
  if (!selected.length || canonical(selected.map(s => s.id)) !== canonical(plan.scenarioIds)) throw Error('MID_BAD_SCENARIO_SCOPE');
  const boundBudget = { stageCalls: plan.stageCalls, sessionWallMs: plan.sessionWallMs,
    logicalCalls: timeOnly ? null : plan.config.maxModelCalls * selected.length,
    httpAttempts: timeOnly ? null : plan.config.maxModelCalls * selected.length };
  if (approval.version !== 'course-mid-test-authorization-v1' || approval.decision !== 'approve' ||
      approval.scopeHash !== planSha256 || approval.scope !== plan.scope || approval.model !== plan.config.runtime.model ||
      approval.baseUrl !== plan.config.runtime.baseUrl || canonical(approval.budget) !== canonical(boundBudget) ||
      approval.evidence?.kind !== 'explicit_user_message' || !approval.evidence.text?.trim() || packSha256 !== plan.packSha256 ||
      !['mid-test', 'smoke'].includes(plan.scope)) throw Error('MID_AUTH_SCOPE_MISMATCH');
  if (existsSync('.env')) process.loadEnvFile('.env');
  const config = baseConfig(true, timeOnly);
  const stageCallLimit = timeOnly ? Number.MAX_SAFE_INTEGER : plan.stageCalls;
  if (canonical(publicEvidenceConfig(config)) !== canonical(plan.config)) throw Error('MID_DEPLOYMENT_MISMATCH');
  const out = resolve(required(values.out));
  mkdirSync(out, { recursive: true });
  save(join(out, 'started.json'), { planSha256 });
  const terminal = plan.human === 'terminal' ? createInterface({ input: process.stdin, output: process.stdout }) : undefined;
  const cancel = new AbortController();
  process.once('SIGTERM', () => cancel.abort());
  process.once('SIGINT', () => cancel.abort());
  try {
    for (const scenario of selected) {
      if (cancel.signal.aborted) break;
      const stageIds = scenario.stages.map(stage => stage.id);
      const ledgerPath = resolve('runs/course-mid-test/request-ledgers', planSha256, scenario.id);
      RequestJournal.recoverStoppedWriter(ledgerPath, planSha256);
      const journal = new RequestJournal(ledgerPath, {
        planSha256, mode: 'live', model: config.runtime.model, baseUrl: config.runtime.baseUrl!,
        logicalLimit: config.maxModelCalls, httpLimit: config.maxModelCalls,
        stageLimits: Object.fromEntries(stageIds.map(id => [id, stageCallLimit])),
        attempts: Object.fromEntries(stageIds.map(id => [id, { stage: id, maxCalls: stageCallLimit, outputTokens: null }])),
        actors: scenario.agents.map(agent => agent.id), liveAuthorizationSha256: hash(approvalPath),
      });
      const begun = new Set<string>();
      const stageDeadlines = new Map<string, number>();
      const pending: { stageId: string; agentId?: string; text: string }[] = [];
      const privateFiles = new Map<string, Map<string, string>>();
      type ReadVersion = { path: string; sha256: string; offset: number; excerpt?: string };
      type RecoveryEvidence = { taskId: string; check?: string; reads: ReadVersion[] };
      const interruptedChecks = new Map<string, RecoveryEvidence>();
      const runtimeFactory: NonNullable<Parameters<typeof runScenario>[3]['runtimeFactory']> = tools => {
        const runtime: AgentRuntime = { async execute(agent, task, context) {
          const stage = stageIds.find(id => task.id.startsWith(id + '-'));
          if (!stage) throw Error('MID_UNBOUND_STAGE');
          if (!begun.has(stage)) { journal.openStage(stage, planSha256); journal.beginAttempt(stage); begun.add(stage); stageDeadlines.set(stage, performance.now() + plan.stageWallMs); }
          let reservationId: string | undefined;
          const identity = { unitId: task.id, actor: agent.id, provider: 'ust' as const, model: config.runtime.model, baseUrl: config.runtime.baseUrl };
          const gate = journal.gate(stage);
          const phase = stageWorkPhase(task.prompt);
          const recoveryKey = stage + ':' + agent.id;
          const retainedCheck = interruptedChecks.get(recoveryKey);
          interruptedChecks.delete(recoveryKey);
          let completedCheck: string | undefined;
          const readVersions = new Map<string, ReadVersion>();
          const reserve = stageReserve(phase, plan);
          const decision = /^(Propose concrete|Review the Owner proposal|Set the actual assignments)/.test(task.prompt);
          const privateFile = privateFiles.get(agent.id) ?? new Map<string, string>();
          privateFiles.set(agent.id, privateFile);
          let handoff: { receipt: WorkUnitReceipt; answer: string } | undefined;
          const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: {} });
          const fileName = Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$' });
          const extra: AgentTool[] = [
            { name: 'private_write', label: 'Private write', description: 'Save private role notes for later work in this session.',
              parameters: Type.Object({ name: fileName, text: Type.String({ maxLength: 6000 }) }),
              execute: async (_id, input, signal) => {
                signal?.throwIfAborted();
                const { name, text } = input as { name: string; text: string };
                if (!privateFile.has(name) && privateFile.size >= 16) throw Error('Private note limit.');
                privateFile.set(name, text); return result({ saved: name });
              } },
            { name: 'private_read', label: 'Private read', description: 'Read one of this role’s notes. Omit name to list.',
              parameters: Type.Object({ name: Type.Optional(fileName) }),
              execute: async (_id, input, signal) => {
                signal?.throwIfAborted();
                const { name } = input as { name?: string };
                return result(name ? { name, text: privateFile.get(name) ?? null } : [...privateFile.keys()]);
              } },
          ];
          const complete = (kind: string, answer: string) => {
            if (handoff) throw Error('Work unit already submitted.');
            const receipt: WorkUnitReceipt = Object.freeze({
              version: 1, id: randomUUID(), rootTaskId: task.rootTaskId ?? task.id, workUnitId: task.id, actor: agent.id,
              kind, payloadHash: digest(answer), issuedAt: new Date().toISOString(), signature: randomUUID(),
            });
            handoff = { receipt, answer };
            return result({ receipt: receipt.id });
          };
          if (!decision) extra.push({
            name: 'submit_work', label: 'Submit work',
            description: 'Finish this work unit immediately. Supply the required answer from your instructions and any artifact references.',
            parameters: Type.Object({ answer: Type.String({ minLength: 1, maxLength: 6000 }),
              paths: Type.Array(Type.String(), { maxItems: 50 }) }),
            execute: async (_id, input, signal) => {
              signal?.throwIfAborted();
              const { answer, paths } = input as { answer: string; paths: string[] };
              if (answer.trimStart().startsWith('DELEGATE:')) throw Error('Use delegate_task for a peer request.');
              const listing = await tools.find(tool => tool.name === 'list_artifacts')!.execute(_id, {}, signal);
              signal?.throwIfAborted();
              const files = JSON.parse((listing.content[0] as { text: string }).text) as { path: string; sha256: string }[];
              const artifacts = paths.map(path => {
                const file = files.find(file => file.path === path);
                if (!file) throw Error(`Unknown artifact: ${path}`);
                return file;
              });
              const response = complete('scenario-work-submission', answer);
              context.emit('member.bounty.course_work_submitted', { workUnitId: task.id, receipt: handoff!.receipt, artifacts },
                { taskId: task.id, agentId: agent.id });
              return response;
            },
          });
          if (task.prompt.startsWith('Execute your confirmed assignment')) extra.push({
            name: 'delegate_task', label: 'Delegate task', description: 'Queue one concrete evidence question for the delivery role. Yield after it is queued.',
            parameters: Type.Object({ question: Type.String({ minLength: 1, maxLength: 1200 }) }),
            execute: async (_id, input, signal) => {
              signal?.throwIfAborted();
              if (handoff) throw Error('One dependency per production unit.');
              const question = (input as { question: string }).question.replace(/\s+/g, ' ').trim();
              if (!question) throw Error('Delegation question is empty.');
              const answer = `DELEGATE: ${question}`;
              return complete('scenario-peer-request', answer);
            },
          });
          const available = tools.map(tool => tool.name === 'write_artifact' ? { ...tool,
            execute: async (...args: Parameters<typeof tool.execute>) => {
              const path = (args[1] as { path: string }).path;
              if (path.split(/[\\/]+/).filter(part => part && part !== '.')[0] === 'sources') throw Error('Source material is read-only.');
              return tool.execute(...args);
            },
          } : phase === 'closure' && /^read_artifact(?:_batch)?$/.test(tool.name) ? {
            ...tool,
            execute: async (...args: Parameters<typeof tool.execute>) => {
              const reply = await tool.execute(...args);
              const first = reply.content[0];
              if (first?.type === 'text') {
                const value: unknown = JSON.parse(first.text);
                for (const row of Array.isArray(value) ? value : [value]) {
                  if (row && typeof row.path === 'string' && typeof row.sha256 === 'string' &&
                      typeof row.offset === 'number') {
                    const key = row.path + ':' + row.offset;
                    if (!readVersions.has(key) && readVersions.size >= 16) {
                      readVersions.delete(readVersions.keys().next().value!);
                    }
                    readVersions.set(key, { path: row.path, sha256: row.sha256, offset: row.offset,
                      excerpt: typeof row.content === 'string' ? row.content.slice(0, 1600) : undefined });
                  }
                }
              }
              return reply;
            },
          } : tool);
          const roleWallMs = decision ? config.runtime.timeoutMs : useStageTime ? plan.stageWallMs : plan.unitWallMs;
          const deadline = Math.min(performance.now() + roleWallMs, stageDeadlines.get(stage)! - reserve.ms);
          let previousRequestBytes: number | undefined;
          const remainingCalls = () => {
            const snapshot = journal.snapshot();
            return stageCallsAvailable(stageCallLimit, snapshot.spentByStage[stage] ?? 0, timeOnly ? 0 : reserve.calls,
              config.maxModelCalls, snapshot.logicalReservations);
          };
          const isolated = isolatedCodeTool();
          const captureCheck: AgentTool = { ...isolated, execute: async (...args) => {
            const reply = await isolated.execute(...args);
            const details = reply.details as { executionStatus: string; failedCaseCount: number };
            const item = reply.content[0];
            if (details.executionStatus === 'completed' && details.failedCaseCount === 0 &&
                item?.type === 'text' && item.text.length <= 4000) {
              completedCheck = item.text;
            }
            return reply;
          } };
          if (retainedCheck) context.emit('member.bounty.course_recovery_evidence', {
            previousWorkUnitId: retainedCheck.taskId, sha256: digest(JSON.stringify(retainedCheck)),
          }, { taskId: task.id, agentId: agent.id });
          const output = await new PiRuntime({ ...config.runtime, maxTurns: decision ? 1 : stageCallLimit, timeoutMs: Math.max(1, Math.floor(deadline - performance.now())) }, {
            captureMessages: true, includeBuiltInTools: false, requestTimeoutMs: plan.requestWallMs,
            getWorkUnitCompletion: () => handoff,
            workUnitAuthority: { verifyWorkUnit: (receipt, expected) => receipt === handoff?.receipt &&
              receipt.rootTaskId === expected.rootTaskId && receipt.workUnitId === expected.workUnitId && receipt.actor === expected.actor },

            createTools: () => decision ? [] : plan.fundSlideAudit && agent.id === 'risk' ? extra.filter(tool => tool.name === 'submit_work') : [...available, ...extra, ...(scenario.id === 'software' ? [captureCheck] : [])],
            prepareMessages: plan.fundTask1 || plan.fundTask2 || scenario.id === 'newsroom' && timeOnly || moduleChecks || compactSoftwareContext ? messages => {
              const compacted = compactCourseMessages(messages);
              if (compacted !== messages) context.emit('member.bounty.course_context_compacted', {
                originalBytes: Buffer.byteLength(JSON.stringify(messages)),
                compactedBytes: Buffer.byteLength(JSON.stringify(compacted)),
                originalMessages: messages.length, compactedMessages: compacted.length,
              }, { taskId: task.id, agentId: agent.id });
              return compacted;
            } : undefined,
            beforeModelCall: () => {
              if (!remainingCalls()) throw Error('Stage call reserve is held for later required work.');
              reservationId = gate.reserveLogical(identity);
            },
            requestResourceMessage: () => {
              const remainingMs = Math.max(0, Math.floor(deadline - performance.now()));
              if (moduleChecks) {
                const guidance = decision || agent.id === 'dev'
                  ? 'Design for the available QA tool: keep the compact booking rules in a standalone ES module exporting pure synchronous solve(input) -> JSON. The actual shared server must import and use this very module. Use a durable shared store and a small browser UI. Document the input contract with an example in the developer handoff. Keep plans, implementation, and handoffs focused on the original user request.'
                  : agent.id === 'qa'
                  ? 'Independently exercise the saved production module using run_artifact_js with your own cases. Inspect its real server/UI wiring with targeted excerpts. Use observed results and hashes in submit_work. You can report a concrete blocker immediately. Review release changes against your prior evidence.'
                  : 'Use the actual submitted paths and QA evidence. Keep release notes and the final user handoff concise and actionable.';
                const delivery = 'Deliver a small application that starts in a fresh directory with the documented command. The app itself should initialize its durable store on first use. Keep documentation short.';
                const review = 'Exercise the actual module before reading implementation detail. As soon as you identify a release blocker, submit it to its author. Submit your own concise verdict once you have enough evidence.';
                return `${guidance} ${agent.id === 'qa' ? review : delivery} ${decision ? 'Give a concise visible decision.' : 'Finish with submit_work.'} Time available: ${Math.floor(remainingMs / 1000)} seconds.`;
              }
              if (decision) {
                return `Current phase: ${phase}. Calls available after this charged decision request: 0. Remaining work-unit time: ${remainingMs} ms. Return the decision in the visible final answer in the exact format requested. This read-only decision has no tools.`;
              }
              if (plan.fundTask1 || plan.fundTask2) return 'Work only on this assignment. Read the named files with limit 5000; write the requested deliverable and submit promptly.';
              if (scenario.id === 'newsroom' && timeOnly) {
                if (plan.newsroomTask2) return 'Complete only the current newsroom Task 2 assignment. The complete source dossier fits in one read with limit 4000. Save the requested file and submit promptly.';
                const duty = {chief_editor:'Deliver only after final QA. In Owner delivery use the manifest and QA receipt and submit immediately.',reporter:'Read sources/campus.md, choose a documented event, Write a publication-ready main story of 300 to 400 words immediately after reading the sources. Use one write_artifact call for the story, a separate call for source notes, then submit. Attribute figures and quotes precisely.',fact_checker:'Read sources/campus.md and compare each date, figure and quotation against the named primary accounts. Check the finished channel versions independently.',editor:'Create ready-to-publish newsletter and social versions from the verified main story.'}[agent.id];
                return `${duty} Submit work promptly via submit_work. Time remaining: ${Math.floor(remainingMs/1000)} seconds.`;
              }
              const calls = remainingCalls();
              const contextNote = previousRequestBytes === undefined ? '' : ` Previous serialized HTTP body: ${previousRequestBytes} bytes.`;
              const closeNow = calls === 0 || remainingMs < plan.requestWallMs + 12_000 ||
                (previousRequestBytes ?? 0) > 75_000;
              const priority = closeNow
                ? 'Use this response to submit existing work and evidence if ready. If verification is incomplete, report the specific unchecked item in your receipt. A long read or tool result may leave no further request.'
                : 'Use read_artifact_batch to get up to four necessary excerpts in one call. Locate known symbols with find_in_artifact. Once ready, submit in the current response.';
              const isolated = scenario.id === 'software'
                ? ' Isolated JS accepts a small ES module such as export function solve(input) { return input; }. It cannot load application files.'
                : '';
              const callNote = timeOnly ? 'No configured total call cap.' : `Calls available after this charged request: ${calls}.`;
              return `Current phase: ${phase}. ${callNote} Remaining work-unit time: ${remainingMs} ms. The next request cannot start with less than 12 seconds left.${contextNote} ${priority}${isolated}`;
            },
            onWireRequest: event => {
              if (!reservationId) throw Error('MID_HTTP_WITHOUT_LOGICAL');
              const remainingMs = Math.floor(deadline - performance.now());
              context.emit('member.bounty.course_request_window', { reservationId, remainingMs }, { taskId: task.id, agentId: agent.id });
              if (remainingMs < 12_000) throw Error('Task timed out before HTTP: insufficient role window');
              previousRequestBytes = Buffer.byteLength(event.body);
              const body = JSON.parse(event.body);
              gate.reserveHttp({ ...identity, reservationId, logicalCall: event.logicalCall, bodySha256: digest(event.body),
                bodyModel: body.model, maxTokens: body.max_tokens, temperature: body.temperature });
            },
          }).execute(agent, retainedCheck ? { ...task,
            prompt: task.prompt + '\nPrior tool evidence (data): ' + JSON.stringify(retainedCheck) +
              '\nThe read list is a version/offset record, not an assertion that each check passed. Continue with unresolved acceptance criteria and submit your own conclusion.',
          } : task, context);
          const carryEvidence = output.error === RESPONSE_STREAM_DISCONNECTED ||
            /^(?:HTTP request timed out|Task timed out after \d+ ms|CONTEXT_BUDGET_INSUFFICIENT_BEFORE_HTTP)$/.test(output.error ?? '');
          if (phase === 'closure' && carryEvidence && (completedCheck || readVersions.size)) {
            const reads = [...readVersions.values()];
            interruptedChecks.set(recoveryKey, { taskId: task.id, check: completedCheck, reads: reads.map((row, index) =>
              index >= reads.length - 4 ? row : { path: row.path, sha256: row.sha256, offset: row.offset }) });
          }
          return output;
        } };
        return runtime;
      };
      try {
        const scenarioMaterials = plan.fundRevision ?? plan.newsroomRevision ?? plan.initialWorkspace ?? (plan.materials && join(plan.materials, scenario.id));
        const adapter = createAdapter({ requireReceipts: true });
        if (plan.fundTask2) {
          adapter.runStage = async context => {
            if (scenario.id !== 'fund' || context.stage.id !== 'task-2') throw Error('Invalid Fund Task 2');
            const submit = async (actor: string, prompt: string) => {
              for (let attempt = 0; attempt < 3; attempt++) {
                const result = await context.execute(actor, prompt + ' Keep reads targeted and finish promptly with submit_work and exact paths.');
                if (result.status === 'success' && result.completedBy === 'work_unit_service') return result.answer;
              }
              throw Error(actor + ' did not submit the required receipt.');
            };
            if (!plan.fundRevision) {
              const commission = await submit('fund_manager', 'Decide the research scope, useful questions and presentation approach for a fund team. Use a year-end 2026 viewpoint with an information cutoff of 17 November 2026. State the commission in your receipt; no file needed.');
              await submit('research', 'Read sources/semiconductors.md and write research.md. Follow the fund manager commission, but apply your own judgment. Build an evidence-to-thesis chain, end-of-2026 and longer-horizon scenarios, investment implications and risks with monitoring signals. Distinguish actuals, management guidance, forecasts and hypotheses. Include links and publication dates. Commission: ' + commission);
              await submit('risk', 'Read sources/semiconductors.md and research.md. Independently verify figures, dates, causal reasoning and forecast framing. Write risk-check.md with evidence and corrections for the slide author.');
            }
            const build = 'Read research.md and risk-check.md. Create slides.html, an English self-contained offline slide deck for the fund team. Choose structure and design yourselves. Present evidence, analysis, investment implications, risks and conditional scenarios, with source dates and links. No network dependencies. Supply working Previous and Next buttons. Use section.slide for slides, #prev, #next and #counter (current / total) for the browser acceptance harness. A compact deck is preferred. Save the HTML then submit.';
            if (!plan.fundRevision) await submit('marketing', build);
            for (let round = 0; round < 2; round++) {
              const manifest = canonical(context.workspace.list());
              const review = await submit('risk', plan.fundSlideAudit ? 'Do the final independent review directly from the supplied extraction of the exact HTML and its sources. Return short JSON only {"passed":true or false,"evidence":"specific checks or corrections"}. Use submit_work now and cite slides.html and sources/semiconductors.md.\n' + readFileSync(plan.fundSlideAudit, 'utf8') : 'Independently review only the final slides.html against sources/semiconductors.md and risk-check.md; ignore draft HTML under deliverables. If external-source-check.md exists, verify those specific findings first using find_in_artifact and short excerpts. Confirm the final deck preserves correct source dates, risk framing and design. Check facts, source dates, logic, investment implications, risks, actual versus guidance versus forecast, and inspect offline navigation code. Do not edit. Return JSON only {"passed":true or false,"evidence":"specific checks or corrections"}.');
              const verdict = JSON.parse(review.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''));
              if (verdict.passed === true && manifest === canonical(context.workspace.list())) {
                const answer = await submit('fund_manager', 'Formally approve and deliver the frozen slides.html, research, risk check and sources. Do not edit. Submit promptly. Risk review: ' + review + '\nManifest: ' + manifest);
                if (manifest !== canonical(context.workspace.list())) throw Error('Manager changed reviewed slides.');
                return { answer };
              }
              if (round === 0) await submit('marketing', build + ' Resolve this review: ' + review);
            }
            throw Error('Integrated slides did not clear independent review.');
          };
        }
        if (plan.fundTask1) {
          adapter.runStage = async context => {
            if (scenario.id !== 'fund' || context.stage.id !== 'task-1') throw Error('Invalid Fund Task 1');
            const submit = async (actor: string, prompt: string) => {
              for (let attempt = 0; attempt < 3; attempt++) {
                const result = await context.execute(actor, prompt + ' Read only the named files. Finish promptly with submit_work and exact paths.');
                if (result.status === 'success' && result.completedBy === 'work_unit_service') return result.answer;
              }
              throw Error(actor + ' did not submit the required receipt.');
            };
            if (plan.fundRevision) {
              await submit('research', 'Correct proposal.md using sources/investment.md. Preserve 90% VTI and 10% explicitly denominated in HKD cash. Keep the two fixed-FX market scenarios. Introduce 20+ years, high risk tolerance, and emergency savings as assumptions without inferring these from age. Remove the unsourced drawdown range and automatic cash-reduction guidance. Use the 17 November 2026 information cutoff and link the source dossier.');
            } else {
              const mandate = await submit('fund_manager', 'Set a concise simulated mandate. Age 25, HKD 1,000,000, US stocks are the given facts. No other client answers were supplied. State reversible assumptions for objective, horizon, risk tolerance, and liquidity. Return the mandate in the receipt only.');
              await submit('research', 'Use sources/investment.md and the 17 November 2026 cutoff. Write proposal.md in English, about 400 words. Give an implementable simulated allocation, justify each sleeve, show percentages and corresponding HKD, label assumptions, explain risks and include at least two explicit stress scenarios with sleeve shocks and HKD results. Do not use live prices, forecasts or after-cutoff information. Use the manager mandate: ' + mandate);
              await submit('risk', 'Independently calculate from proposal.md, not its displayed totals. Write risk-check.md with weights, dollar allocations, assumed shocks, individual HKD contributions, portfolio percent P/L, HKD P/L and ending value. Double-check FX math if applicable, and flag any differences or assumptions. Use run_isolated_js if available or show explicit arithmetic.');
            }
            if (plan.fundRevision) await submit('risk', 'Read proposal.md and independently recompute all amounts. Rewrite risk-check.md from scratch. Use HKD cash throughout, so only equity is USD-exposed. Show both market-only shocks, the standalone rate change from 7.80 to 7.75 and combined severe plus FX case with explicit formulas. Express each in HKD and percent and report ending values. Describe HKMA rates as convertibility undertakings rather than a guaranteed bound or retail quote. Keep it under 350 words and write the new file before submitting.');
            const explain = 'Read proposal.md and risk-check.md. Write investor-guide.md, a concise plain-English explanation for the investor. Include the actual allocation, why, material risks, what losses mean in HKD, assumptions and limitations. Treat the cash currency exactly as the proposal specifies. Never infer liquidity or risk tolerance from age. Provide a link to sources/investment.md. Resolve risk-check findings. Link the proposal and sources.';
            await submit('marketing', explain);
            for (let round = 0; round < 2; round++) {
              const manifest = canonical(context.workspace.list());
              const review = await submit('risk', 'Independently check proposal.md, risk-check.md and investor-guide.md, including the final numbers, assumptions, evidence and risks. Do not write files. Return JSON only {"passed":true or false,"evidence":"specific checks and corrections, if any"}.');
              const verdict = JSON.parse(review.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''));
              if (verdict.passed === true && manifest === canonical(context.workspace.list())) {
                const answer = await submit('fund_manager', 'Inspect the actual workspace manifest and formally deliver the approved simulated proposal, risk recomputation, investor guide and sources. Do not edit. Submit now. Independent risk signoff: ' + review + '\nManifest: ' + manifest);
                if (manifest !== canonical(context.workspace.list())) throw Error('Fund manager changed reviewed artifacts.');
                return { answer };
              }
              if (round === 0) await submit('marketing', explain + ' Address the final review: ' + review);
            }
            throw Error('Simulated proposal did not clear final risk review.');
          };
        }
        if (plan.newsroomTask2) {
          adapter.runStage = async context => {
            if (scenario.id !== 'newsroom' || context.stage.id !== 'task-2') throw Error('Invalid newsroom Task 2');
            const submit = async (actor: string, prompt: string) => {
              for (let attempt = 0; attempt < 3; attempt++) {
                const result = await context.execute(actor, prompt + ' Read only the named files. Finish promptly with submit_work, listing exact paths.');
                if (result.status === 'success' && result.completedBy === 'work_unit_service') return result.answer;
              }
              throw Error(actor + ' did not submit the required receipt.');
            };
            const edit = 'Read sources/detectors.md, evidence.md and checks.md. Write fact-check.md as a standalone English publication for students and faculty. Explain the claim and verdict, both error types, stronger recent counterevidence and limits, what a report means, and how to investigate fairly. Include direct source links. Keep it about 400 words. Write one file then submit.';
            if (!plan.newsroomCopyedited) {
              await submit('chief_editor', 'Set the scope and headline question for the four roles. Treat reliable as enough to determine individual assignment authorship. Return a brief commissioning note in the receipt; no files needed.');
              await submit('reporter', 'Read sources/detectors.md. Write evidence.md: synthesize the three primary studies, compare error types and scope, explain vendor guidance, and link the originals. Keep it under 450 words.');
              await submit('fact_checker', 'Independently compare evidence.md with sources/detectors.md. Write checks.md with findings on false positives, false negatives, tools, writers, text types and what is still unknown. Flag corrections for the editor.');
              await submit('editor', edit);
            }
            for (let round = 0; round < 2; round++) {
              const manifest = canonical(context.workspace.list());
              const review = await submit('fact_checker', 'Independently check final integrated fact-check.md against sources/detectors.md. Do not edit. Verify all statistics, study scope, vendor limits, practical advice and publication readiness. In the receipt return JSON only: {"passed":true or false,"evidence":"specific checks and corrections, if any"}');
              const verdict = JSON.parse(review.trim().replace(/^\x60\x60\x60(?:json)?\s*|\s*\x60\x60\x60$/g, ''));
              if (verdict.passed === true && manifest === canonical(context.workspace.list())) {
                const answer = await submit('chief_editor', 'Inspect the actual workspace manifest and formally deliver the approved fact-check.md and source notes. Do not edit. Submit now. Independent QA: ' + review + '\nManifest: ' + manifest);
                if (manifest !== canonical(context.workspace.list())) throw Error('Chief editor changed reviewed artifacts.');
                return { answer };
              }
              if (round === 0) await submit('editor', edit + ' Address these independent review findings: ' + review);
            }
            throw Error('Final article did not clear independent QA.');
          };
        }
        if (plan.newsroomRevision && !plan.newsroomTask2) {
          adapter.runStage = async context => {
            if (context.stage.id !== 'task-1' || scenario.id !== 'newsroom') throw Error('Invalid newsroom revision stage.');
            const submit = async (actor: string, prompt: string) => {
              for (let attempt = 0; attempt < 2; attempt++) {
                const result = await context.execute(actor, prompt + ' Finish promptly with submit_work.');
                if (result.status === 'success' && result.completedBy === 'work_unit_service') return result.answer;
              }
              throw Error(actor + ' did not submit the required receipt.');
            };
            if (!plan.newsroomCopyedited) await submit('editor', [
              'Resolve the remaining publication findings in fact-check/integration-recheck.md on this prior team snapshot.',
              'Replace the student email placeholder with the real MBA source URL, attribute any quotation to the 5 October release or omit it, and remove the employers inference and swipe instruction unless the asset exists.',
              'Ensure newsletter and email each carry a working official source link. Remove the broad educational trend and forecast from the web story unless directly supported.',
              'Do not rewrite the reporter’s draft. Edit the publication copies and update their editorial note. Each channel must stand on its own.',
            ].join(' '));
            const manifest = canonical(context.workspace.list());
            const verdict = await submit('fact_checker', [
              'Independently check the revised web, faculty newsletter, student email and social copy against sources/campus.md and fact-check/integration-recheck.md.',
              'Verify dates, reported figures and quote attribution. Confirm the copy is ready to publish with no placeholders.',
              'Do not edit files. Return only JSON {"passed":true or false,"evidence":"checks"} in the receipt.',
            ].join(' '));
            if (JSON.parse(verdict.trim().replace(/^```(?:json)?\s*|\s*```$/g, '')).passed !== true || manifest !== canonical(context.workspace.list())) throw Error('Revised newsroom copy did not clear QA.');
            const answer = await submit('chief_editor', 'Inspect the actual workspace and formally deliver the publication copies and sources using the exact paths below. Do not edit. Use submit_work now. Independent QA: ' + verdict + '\nManifest: ' + manifest);
            if (manifest !== canonical(context.workspace.list())) throw Error('Owner changed the reviewed copy.');
            return {answer};
          };
        }
        if (plan.ownerHandoff) {
          const handoff = JSON.parse(readFileSync(plan.ownerHandoff, 'utf8'));
          adapter.runStage = async context => {
            const manifest = canonical(context.workspace.list());
            if (context.stage.id !== 'task-2' || manifest !== canonical(handoff.artifacts) ||
                handoff.qa?.passed !== true || handoff.browser?.passed !== true) throw Error('Invalid Owner handoff');
            const result = await context.execute('lead', [
              'Inspect the actual workspace manifest below. Complete only the outstanding formal Owner submission.',
              'Task 1 was formally accepted in its originating session. The Task 2 team already built, integrated and independently signed off this exact frozen snapshot.',
              'Independent Chrome verified per-room bookings and hours, day and start-time peaks, cancellations, totals and visible bars in both ranges against original booking API records.',
              'The verified launch command is node server.mjs. Open http://localhost:3000. No dependencies. No unresolved blocker.',
              'Use submit_work now to formally deliver the unchanged application with its exact artifact paths and a concise user handoff.',
              'Original team run: ' + handoff.runId, 'Independent QA receipt: ' + handoff.qaReceiptSequence,
              'Verified workspace: ' + manifest,
            ].join('\n'));
            if (result.status !== 'success' || result.completedBy !== 'work_unit_service' ||
                manifest !== canonical(context.workspace.list())) throw Error('Owner did not submit unchanged reviewed artifacts.');
            return {answer: result.answer};
          };
        }
        const result = await runScenario({ ...config, outputDir: out }, scenario, adapter, {
          systemId: 'course-natural-mid', packId: pack.id, packVersion: pack.version, packSha256,
          informationCutoff: plan.cutoff, protocol: 'live-human', historyExcerptChars: 650, runtimeFactory,
          artifactModuleChecks: moduleChecks,
          signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(plan.sessionWallMs)]),
          materials: scenarioMaterials && existsSync(scenarioMaterials) ? scenarioMaterials : undefined,
          provenance: { planSha256, scope: plan.scope, platformCommit: plan.platformCommit, humanMode: plan.human },
          human: async request => {
            if (terminal) return terminal.question(`[${scenario.id}/${request.stageId}/${request.agentId}] ${request.text}\n> `, { signal: request.signal });
            pending.push({ stageId: request.stageId, agentId: request.agentId, text: request.text });
            throw Error('HUMAN_REPLY_REQUIRED: actual reply unavailable in unattended run.');
          },
        });
        for (const stage of result.report.stages) {
          if (begun.has(stage.stageId)) {
            journal.endAttempt(stage.stageId, stage.execution === 'completed' ? 'submitted' : 'failed',
              hash(join(result.directory, stage.snapshot, 'submission.json')));
          }
        }
        save(join(result.directory, 'request-journal.json'), { path: relative(process.cwd(), ledgerPath), ...journal.snapshot() });
        save(join(result.directory, 'human-requests.json'), pending);
        console.log(result.report.scenarioId, result.report.execution, result.directory);
      } finally { journal.close(); }
    }
  } finally { terminal?.close(); }
} else throw Error('Use plan or run.');
