import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseConfig, readJson, redact, TraceRecorder, runExperiment, type RunConfig, type Usage } from '../src/index.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { checkSyntax } from '../src/services/code-executor.js';
import { ArtifactService, type CustomCaseUsage } from '../src/services/artifacts.js';
import { ArtifactRuntime } from '../src/runtime/artifact-runtime.js';
import { artifactProfile, createArtifactStrategy } from '../src/strategies/bounty/artifact-strategies.js';
import { loadCooperationDev } from './adapters/cooperation-dev.js';
import { parseTaskPackages, type TaskPackage } from './contracts.js';
import { freezeJson, sha256, jsonBytes } from './io.js';
import { sourceIdentity } from './run-suite.js';
import { cooperationDevIdentity } from './scorers/cooperation-dev-identity.js';
import type { PiRuntimeOptions } from '../src/runtime/pi-runtime.js';
// Separate versioned member path. Legacy single/fixed/bounty and RecoverySnapshot keep their semantics.
export { runEvidenceHelp } from './evidence-help-run.js';

export interface RecoverySnapshot { version: number; sourceOrder: number; baseHash: string; source: string;
  contract: { id: string; description: string }; task: TaskPackage; priorUsage: Usage; elapsedBeforeMs: number; dispatchesBefore: number; toolUnitsBefore: number; customCaseUsage?:CustomCaseUsage }
export function foundationScorerIdentity() {
  const files = ['../src/services/artifacts.ts','./foundation.ts','./foundation-score.ts'];
  return `artifact-content-v1:${sha256(cooperationDevIdentity()+files.map((p) => readFileSync(new URL(p, import.meta.url), 'utf8')).join(''))}`;
}
export async function runFoundation(options: { config: RunConfig; task: TaskPackage; outputDir: string; method?: 'single'|'fixed'|'bounty';
  codeTokens?: number; decisionTokens?: number; snapshot?: RecoverySnapshot; metadata?: Record<string, unknown>; signal?: AbortSignal; fixture?: PiRuntimeOptions['createMockStream']; beforeModelCall?:()=>void }) {
  const started = performance.now(); const config = structuredClone(options.config); const task = parseTaskPackages([options.task])[0]!;
  const problem = loadCooperationDev(task); const recovery = options.snapshot;
  if (recovery && (contentHash(recovery.source) !== recovery.baseHash || recovery.task.id !== task.id)) throw new Error('Invalid public recovery snapshot');
  if (options.fixture && config.runtime.provider !== 'mock') throw new Error('Live provider cannot use a fixture');
  config.maxModelCalls = task.limits.logicalCalls; config.maxTasks = artifactProfile.maxDispatches;
  const profile = { ...artifactProfile, codeTokens: options.codeTokens ?? artifactProfile.codeTokens,
    decisionTokens: options.decisionTokens ?? artifactProfile.decisionTokens };
  if (![profile.codeTokens, profile.decisionTokens].every(n => Number.isSafeInteger(n) && n > 0 && n <= config.runtime.contextWindow))
    throw new Error('Invalid code/decision output limit for configured context window');
  const runId = `foundation-${task.id}-${randomUUID()}`, secret = config.runtime.apiKey ? [config.runtime.apiKey] : [];
  const trace = new TraceRecorder(runId, options.outputDir, secret); const directory = trace.directory;
  const controller = new AbortController(); const cancel = () => controller.abort(); options.signal?.addEventListener('abort', cancel, { once: true }); if (options.signal?.aborted) cancel();
  const remainingMs = task.limits.wallTimeMs - (recovery?.elapsedBeforeMs ?? 0);
  if (remainingMs <= 0) throw new Error('Recovered root deadline already exhausted');
  const deadline = started + remainingMs; const timer = setTimeout(cancel, Math.max(1, deadline - performance.now()));
  const files = new WorkspaceStore(join(directory, 'workspaces'), config.agents.map((a) => a.id), recovery?.source ?? problem.seed, problem.publicCases, profile.maxTools);
  const service = new ArtifactService(task.id, files, config.agents.map((a) => a.id), trace.emit,profile.checks,recovery?.customCaseUsage);
  const runtime = new ArtifactRuntime(config.runtime, service, { ...(options.fixture ? { createMockStream: options.fixture } : {}),beforeModelCall:options.beforeModelCall },profile.toolRecovery);
  const method = options.method ?? (recovery ? 'bounty' : 'single');
  const publicConfig = redact(config, secret);
  freezeJson(join(directory, 'manifest.json'), { version: 2, runId, kind: config.runtime.provider === 'mock' ? 'scripted-tool-fixture' : 'exploratory',
    source: sourceIdentity(), method, profile, config: publicConfig, taskSha256: sha256(jsonBytes(task)),
    initialHash: contentHash(recovery?.source ?? problem.seed), publicKey: service.publicKey, limits: task.limits,
    transport: 'compatible-sse-v2', completion: 'signed-publicly-checked-artifact-v2', scorerVersion: foundationScorerIdentity(),
    prior: recovery ? { sourceOrder: recovery.sourceOrder, usage: recovery.priorUsage, elapsedMs: recovery.elapsedBeforeMs,
      dispatches: recovery.dispatchesBefore, toolUnits: recovery.toolUnitsBefore,customCases:recovery.customCaseUsage??null } : null,
    metadata: options.metadata ?? null, seed: 'unsupported', stateReset: 'new workspace, receipt authority and root account per attempt' });
  freezeJson(join(directory, 'task-package.json'), task);
  let report;
  try {
    await service.initialize(controller.signal);
    report = await runExperiment(config, [{ id: task.id, prompt: task.prompt, rootTaskId: task.id, outputKind: 'artifact' }], runtime, trace.emit,
      { runId, signal: controller.signal, artifacts: service,
        resources: { deadline, maxTools: profile.maxTools, initialUsage: recovery?.priorUsage, initialDispatches: recovery?.dispatchesBefore, initialTools: recovery?.toolUnitsBefore },
        strategy: createArtifactStrategy(method, service, runtime, profile, recovery ? { description: recovery.contract.description, baseHash: recovery.baseHash, contractId: recovery.contract.id, actor: config.agents[1]!.id } : undefined) });
  } finally { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); }
  trace.writeJson('report.json', report);
  const root = report.results[0]!; const receipt = root.artifact;
  const selectedCode = receipt ? files.artifact(receipt.ref) : files.read(config.agents[0]!.id);
  const syntax = await checkSyntax(selectedCode);
  freezeJson(join(directory, 'final-artifact.json'), { code: selectedCode, sha256: contentHash(selectedCode), ref: `sha256:${contentHash(selectedCode)}` });
  freezeJson(join(directory, 'output.json'), { taskId: task.id, rootStatus: root.status, execution: root.execution ?? null,
    artifactTerminal: !!receipt, receipt: receipt ?? null, syntax, elapsedMs: performance.now() - started,
    recoveredElapsedMs: recovery?.elapsedBeforeMs ?? 0, resources: report.usage, phases: runtime.records });
  await files.close();
  const sealed = ['manifest.json','task-package.json','events.jsonl','report.json','output.json','final-artifact.json'];
  const visit = (base: string) => { for (const entry of readdirSync(join(directory, base), { withFileTypes: true })) {
    const name = `${base}/${entry.name}`; if (entry.isDirectory()) visit(name); else sealed.push(name);
  } }; visit('workspaces');
  freezeJson(join(directory, 'completion.json'), { version: 2, runId, files: Object.fromEntries(sealed.map((name) => [name, sha256(readFileSync(join(directory, name)))])) });
  return { directory, runId, report, artifactTerminal: !!receipt, syntax };
}
