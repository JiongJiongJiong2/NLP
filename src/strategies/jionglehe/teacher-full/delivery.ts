import { execFile } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { ArtifactWorkspace, assertArtifactPathNoLinks, type ArtifactFile } from '../../../scenarios/workspace.js';
import type { AcceptanceAuditRequest, AcceptanceAuditReply, TeacherAcceptanceResult } from './acceptance.js';
import type { TeacherFullFreeze, TeacherPhase } from './budget.js';
import { currentRequirements, type TeacherScenarioId } from './requirements.js';
import type { AgentToolReceipt } from './runtime.js';
import { sandboxPath, type AgentSandbox } from './sandbox.js';

const encoded = (value: unknown) => JSON.stringify(value, null, 2) + '\n';
const hash = (value: string | Buffer) => createHash('sha256').update(value).digest('hex');
const safeId = (value: string) => /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(value);
const sha = (value: string) => /^[a-f0-9]{64}$/u.test(value);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const roles: Record<TeacherScenarioId, readonly string[]> = {
  software: ['lead','dev','qa','release'], newsroom: ['chief_editor','reporter','fact_checker','editor'], fund: ['fund_manager','research','risk','marketing'],
};
const within = (root: string, path: string) => {
  const suffix = relative(root, path);
  return !suffix || !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..' + sep);
};
function safeText(path: string, text: string, secrets: readonly string[]) {
  sandboxPath(path);
  if (!/\.(?:md|txt|html?|css|js|mjs|cjs|ts|tsx|jsx|py|json|csv|tsv|sql|toml|ya?ml|sh)$/iu.test(path)
    || path.split('/').some(part => /^(?:\.env(?:\..*)?|\.git|\.ssh|\.aws|credentials(?:\..*)?|secrets?(?:\..*)?|(?:private|conversations?|transcripts?|messages?|memor(?:y|ies))(?:[._-].*)?)$/iu.test(part))
    || /(?:^|\/)(?:id_rsa|id_ed25519|.*\.(?:pem|key|p12|pfx))$/iu.test(path)) throw new Error('Delivery permits public text source/documents, not credentials or private conversations');
  if (Buffer.byteLength(text) > 1024 * 1024 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)
    || /-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----/u.test(text)
    || /\bsk-[a-zA-Z0-9_-]{20,}\b/u.test(text)
    || /\b(?:gh[pousr]_[a-zA-Z0-9]{20,}|AKIA[A-Z0-9]{16})\b/u.test(text)
    || secrets.some(secret => secret && text.includes(secret))) throw new Error('Delivery text contains binary/control data or a secret');
  if (/\.json$/iu.test(path)) {
    let value: unknown;
    try { value = JSON.parse(text); } catch { /* Source text still must remain byte-for-byte unchanged. */ }
    if (Array.isArray(value) && value.some(item => item && typeof item === 'object'
      && ['user','assistant','human','requester','question','submission'].includes(String((item as {role?:unknown}).role))
      && ('content' in item || 'text' in item))) throw new Error('Private conversation records cannot be delivered');
  }
}
function textBytes(workspace: ArtifactWorkspace, file: ArtifactFile, secrets: readonly string[]) {
  const absolute = resolve(workspace.root, ...file.path.split('/'));
  if (!within(workspace.root, absolute)) throw new Error('Delivery file escapes its frozen workspace');
  assertArtifactPathNoLinks(absolute);
  const bytes = readFileSync(absolute);
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  if (bytes.length !== file.bytes || hash(bytes) !== file.sha256) throw new Error('Delivery artifact SHA/bytes changed');
  safeText(file.path, text, secrets); return bytes;
}
export function teacherSnapshotSha256(files: readonly ArtifactFile[]): string {
  return hash(encoded([...files].sort((a,b) => a.path.localeCompare(b.path))));
}
function exportedFiles(root: string): ArtifactFile[] {
  const result: ArtifactFile[] = []; let total = 0;
  const visit = (folder: string) => {
    assertArtifactPathNoLinks(folder);
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      const path = join(folder, entry.name); assertArtifactPathNoLinks(path);
      if (entry.isDirectory()) visit(path);
      else if (entry.isFile()) {
        const bytes = readFileSync(path); total += bytes.length;
        if (bytes.length > 1024 * 1024 || total > 61 * 1024 * 1024 || result.length >= 1201) throw new Error('Delivery export exceeds its bounded text limits');
        result.push({ path: relative(root,path).replaceAll('\\','/'), bytes: bytes.length, sha256: hash(bytes) });
      } else throw new Error('Delivery may contain only regular text files and directories');
    }
  };
  visit(root); return result.sort((a,b) => a.path.localeCompare(b.path));
}
export interface GitDeliveryScope { stageId: string; taskId: string; orderId: string; acceptedDelivery?: { acceptanceId: string; originalTaskId: string; artifacts: (ArtifactFile & {owner?:string;version?:number;publicationId?:string})[] } }
export interface GitDeliveryRequest {
  schemaVersion: 1; id: string; status: 'pending-not-pushed'; createdAt: string;
  scenarioId: TeacherScenarioId; attemptId: string; phase: TeacherPhase; suiteId?: string;
  agentId: string; scope: GitDeliveryScope; invocationId: string; message: string;
  artifacts: ArtifactFile[]; privateCommit: string; privateCommitCreated: boolean;
}
export interface GitDeliveryReference { brokerRoot: string; requestId: string; requestSha256: string }
export interface GitDeliveryBrokerOptions {
  root: string; workspace: ArtifactWorkspace;
  manager: { createAgent(id: string): Promise<Pick<AgentSandbox, 'exportFiles' | 'gitCommit' | 'execute'>> };
  agentIds: readonly string[]; scenarioId: TeacherScenarioId; attemptId: string; phase: TeacherPhase; suiteId?: string;
  secrets?: readonly string[];
}
function readQueued(root: string, id: string, expectedSha256?: string) {
  if (!safeId(id) && !/^accepted-[a-f0-9]{64}$/u.test(id)) throw new Error('Invalid queued delivery ID');
  const path = join(resolve(root), 'requests', id + '.json'); assertArtifactPathNoLinks(path);
  const bytes = readFileSync(path); const requestSha256 = hash(bytes);
  const saved = readFileSync(path + '.sha256', 'utf8').trim();
  if (!sha(saved) || saved !== requestSha256 || expectedSha256 !== undefined && expectedSha256 !== requestSha256) throw new Error('Queued delivery request SHA changed');
  const request = JSON.parse(bytes.toString('utf8')) as GitDeliveryRequest;
  if (request.schemaVersion !== 1 || request.id !== id || request.status !== 'pending-not-pushed'
    || !roles[request.scenarioId]?.includes(request.agentId) || !/^[a-f0-9]{40}$/u.test(request.privateCommit)
    || !Array.isArray(request.artifacts) || !request.artifacts.length) throw new Error('Invalid queued delivery request');
  return { request, requestSha256 };
}

/** Models request delivery; only the host can later export an independently accepted final suite. */
export function createGitDeliveryBroker(options: GitDeliveryBrokerOptions) {
  const root = resolve(options.root); assertArtifactPathNoLinks(root);
  if (within(options.workspace.root, root) || !safeId(options.attemptId) || !roles[options.scenarioId]
    || options.agentIds.length !== 4 || options.agentIds.some(id => !roles[options.scenarioId].includes(id))
    || new Set(options.agentIds).size !== 4 || !['probe','dev','final'].includes(options.phase)
    || options.phase === 'final' && (!options.suiteId || !safeId(options.suiteId))) throw new Error('Delivery queue needs original roles and host state outside the public workspace');
  const requests = join(root, 'requests'); mkdirSync(requests, { recursive: true });
  const secrets = options.secrets ?? [];
  const inFlight = new Set<string>();
  const operations = join(root, 'accepted-operations'); mkdirSync(operations, { recursive: true });
  const canonicalFiles = (files: readonly ArtifactFile[]) => [...files]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(file => ({ path: file.path, sha256: file.sha256, bytes: file.bytes }));
  const identity = (agentId: string, scope: GitDeliveryScope) => {
    const accepted = scope.acceptedDelivery;
    if (!accepted) return undefined;
    const invalidPublication = accepted.artifacts.some(file =>
      file.owner !== agentId || !file.publicationId || !Number.isInteger(file.version));
    if (!accepted.acceptanceId || !accepted.originalTaskId || !accepted.artifacts.length || invalidPublication) {
      throw new Error('Accepted delivery requires durable acceptance and exact publication identity');
    }
    const artifacts = [...accepted.artifacts].sort((a, b) => a.path.localeCompare(b.path)).map(file => ({
      path: file.path, owner: file.owner, version: file.version, publicationId: file.publicationId,
      sha256: file.sha256, bytes: file.bytes,
    }));
    return hash(encoded({
      attemptId: options.attemptId, scenarioId: options.scenarioId, stageId: scope.stageId,
      orderId: scope.orderId, agentId, acceptanceId: accepted.acceptanceId,
      originalTaskId: accepted.originalTaskId, artifacts,
    }));
  };
  const reconcile = (agentId: string, scope: GitDeliveryScope) => {
    const key = identity(agentId, scope);
    if (!key) return {status:'absent-safe' as const};
    const path = join(operations,key+'.json'); assertArtifactPathNoLinks(path);
    if (!existsSync(path)) {
      const requestPath = join(requests, 'accepted-' + key + '.json');
      if (existsSync(requestPath) || existsSync(requestPath + '.sha256')) {
        return { status: 'ambiguous' as const, reason: 'Accepted request exists without its operation journal' };
      }
      return { status: 'absent-safe' as const };
    }
    try {
      const op = JSON.parse(readFileSync(path,'utf8')) as {key:string;requestId:string};
      if(op.key!==key || op.requestId!=='accepted-'+key) throw new Error('Operation identity changed');
      const queued=readQueued(root,op.requestId);
      const request = queued.request;
      const matchingScope = request.scope.stageId === scope.stageId && request.scope.orderId === scope.orderId
        && new RegExp(`^${scope.stageId}-[1-9]\\d*$`, 'u').test(request.scope.taskId);
      const matchingRequest = request.invocationId && request.attemptId === options.attemptId
        && request.scenarioId === options.scenarioId && request.phase === options.phase
        && request.suiteId === options.suiteId && request.agentId === agentId
        && request.id === 'accepted-' + key && matchingScope;
      const matchingFiles = same(canonicalFiles(request.artifacts), canonicalFiles(scope.acceptedDelivery!.artifacts));
      if (!matchingRequest || !matchingFiles || identity(request.agentId, request.scope) !== key) {
        throw new Error('Queued acceptance identity changed');
      }
      return {status:'exact-confirmed' as const,requestId:op.requestId,requestSha256:queued.requestSha256,privateCommit:queued.request.privateCommit,privateCommitCreated:queued.request.privateCommitCreated,artifacts:queued.request.artifacts,message:'Existing verified pending request reused; no new Git commit.'};
    } catch { return {status:'ambiguous' as const,reason:'Accepted operation exists without a consistent verified pending request'}; }
  };
  async function request(agentId: string, scope: GitDeliveryScope, paths: readonly string[], message: string, invocationId: string, signal?: AbortSignal) {
    if (!options.agentIds.includes(agentId) || !['task-1','task-2'].includes(scope.stageId)
      || !new RegExp(`^${scope.stageId}-[1-9]\\d*$`, 'u').test(scope.taskId) || !safeId(scope.orderId)
      || typeof invocationId !== 'string' || !invocationId || invocationId.length > 200
      || !Array.isArray(paths) || !paths.length || paths.length > 200 || new Set(paths).size !== paths.length
      || typeof message !== 'string' || !message.trim() || message.length > 4000 || message.includes('\0')) throw new Error('Invalid actual Agent delivery request');
    safeText('commit-message.txt', message, secrets);
    if (inFlight.has(agentId)) throw new Error('This Agent already has an in-flight private Git request');
    const operationKey = identity(agentId,scope);
    if(operationKey) {
      const approved=scope.acceptedDelivery!.artifacts;
      if(paths.length!==approved.length || approved.some(f=>!paths.includes(f.path))) throw new Error('Accepted delivery requires the entire approved file set');
      const prior=reconcile(agentId,scope);
      if(prior.status==='exact-confirmed') return { ...prior, status:'pending-not-pushed' as const };
      if(prior.status==='ambiguous') throw new Error(prior.reason);

    }
    inFlight.add(agentId);
    try {
      signal?.throwIfAborted();
      const artifacts = paths.map(path => {
        if (sandboxPath(path) !== path) throw new Error('Delivery paths must use canonical slash separators');
        const file = options.workspace.list().find(file => file.path === path);
        if (!file) throw new Error('Delivery paths must already be published');
        const approved = scope.acceptedDelivery?.artifacts.find(candidate=>candidate.path===path);
        if(scope.acceptedDelivery && (!approved || file.sha256!==approved.sha256 || file.bytes!==approved.bytes)) throw new Error('Published file differs from the exact approved publication');
        textBytes(options.workspace, file, secrets); return file;
      });
      const sandbox = await options.manager.createAgent(agentId);
      const verifyPrivate = async () => {
        const files = await sandbox.exportFiles(paths, signal);
        if (files.length !== artifacts.length || artifacts.some(file => !files.some(actual => actual.path === file.path
          && actual.sha256 === file.sha256 && actual.bytes === file.bytes && hash(actual.content) === file.sha256))) throw new Error('Private Git source must match the exact currently published artifacts');
      };
      await verifyPrivate();
      // Reserve only after read-only validation; an uncertain Git side effect must never be automatically retried.
      if (operationKey) {
        writeFileSync(join(operations, operationKey + '.json'), encoded({
          key: operationKey, requestId: 'accepted-' + operationKey,
        }), { flag: 'wx', mode: 0o600 });
      }
      const committed = await sandbox.gitCommit(message, signal);
      const head = await sandbox.execute(['git','rev-parse','--verify','HEAD'], { signal });
      const tracked = await sandbox.execute(['git','ls-files','--error-unmatch','--',...paths], { signal });
      const dirty = await sandbox.execute(['git','status','--porcelain','--',...paths], { signal });
      const commit = head.stdout.trim();
      if (head.exitCode !== 0 || head.timedOut || !/^[a-f0-9]{40}$/u.test(commit) || tracked.exitCode !== 0 || tracked.timedOut
        || dirty.exitCode !== 0 || dirty.timedOut || dirty.stdout.trim() || committed.timedOut) throw new Error('A real private Git commit of the requested files is required');
      await verifyPrivate();
      for (const file of artifacts) textBytes(options.workspace, file, secrets);
      const value: GitDeliveryRequest = { schemaVersion: 1, id: operationKey ? 'accepted-'+operationKey : 'delivery-' + randomUUID(), status: 'pending-not-pushed', createdAt: new Date().toISOString(),
        scenarioId: options.scenarioId, attemptId: options.attemptId, phase: options.phase, ...(options.suiteId ? { suiteId: options.suiteId } : {}),
        agentId, scope: structuredClone(scope), invocationId, message, artifacts, privateCommit: commit, privateCommitCreated: committed.exitCode === 0 };
      const bytes = encoded(value); const path = join(requests, value.id + '.json'); assertArtifactPathNoLinks(path);
      writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
      writeFileSync(path + '.sha256', hash(bytes) + '\n', { flag: 'wx', mode: 0o600 });
      return { status: 'pending-not-pushed' as const, requestId: value.id, requestSha256: hash(bytes), privateCommit: commit,
        privateCommitCreated: value.privateCommitCreated, artifacts, message: 'Queued only. No GitHub push has occurred; independent final-suite acceptance is required.' };
    } finally { inFlight.delete(agentId); }
  }
  return {
    request,
    reconcile,
    read: (id: string) => readQueued(root, id),
    pending: () => readdirSync(requests).filter(name => name.endsWith('.json')).map(name => readQueued(root, name.slice(0,-5))),
    tools(agentId: string, scope: GitDeliveryScope): AgentTool[] {
      if (!options.agentIds.includes(agentId)) throw new Error('Unknown original delivery Agent');
      return [{ name: 'request_github_delivery', label: 'Request controlled GitHub delivery',
        description: 'Commit selected already-published files in your private Git repository and queue a controlled GitHub delivery request. This returns pending-not-pushed. The host may export exact files only after all six frozen final stages pass; this tool never pushes.',
        parameters: Type.Object({ paths: Type.Array(Type.String({ minLength: 1, maxLength: 1000 }), { minItems: 1, maxItems: 200 }), message: Type.String({ minLength: 1, maxLength: 4000 }) }, { additionalProperties: false }),
        execute: async (id, params, signal) => {
          const p = params as { paths: string[]; message: string }; const result = await request(agentId, scope, p.paths, p.message, id, signal);
          return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
        } }];
    },
  };
}

export interface AcceptedDeliveryStage {
  scenarioId: TeacherScenarioId; stageId: string; snapshotRoot: string; snapshotSha256: string;
  acceptance: TeacherAcceptanceResult; receipts: readonly AgentToolReceipt[];
  /** Runtime-owned directory containing the immutable actual tool-UUID.json observations. */
  receiptDirectory: string; requests: readonly GitDeliveryReference[];
}
export interface ExportTeacherDeliverablesOptions {
  repositoryRoot: string; suiteId: string; freeze: TeacherFullFreeze; stages: readonly AcceptedDeliveryStage[]; secrets?: readonly string[];
}
export interface TeacherDeliveryExport {
  kind: 'teacher-mid-delivery-export'; suiteId: string; directory: string; relativeDirectory: string;
  sha256: string; files: ArtifactFile[]; provenanceFile: string;
}
function receiptDetails(receipt: AgentToolReceipt): Record<string, unknown> | undefined {
  const result = receipt.result as { details?: Record<string, unknown> } | undefined;
  return result?.details;
}
/** Exact bytes only: never creates answers, test results, missing files or acceptance claims. */
export function exportTeacherDeliverables(options: ExportTeacherDeliverablesOptions): TeacherDeliveryExport {
  if (!safeId(options.suiteId) || options.stages.length !== 6 || !/^[a-f0-9]{40}$/u.test(options.freeze.candidateCommit)
    || ['executionSha256','configurationSha256','taskPackSha256','modelConfigurationSha256','acceptanceSha256'].some(key => !sha(options.freeze[key] ?? ''))
    || Object.entries(options.freeze).some(([key,value]) => key !== 'candidateCommit' && !sha(value)))
    throw new Error('Delivery requires a complete frozen final suite with all six stages');
  const keys = options.stages.map(stage => stage.scenarioId + '/' + stage.stageId);
  if (new Set(keys).size !== 6 || Object.keys(roles).some(scenario => ['task-1','task-2'].some(stage => !keys.includes(scenario + '/' + stage)))) throw new Error('Every original scenario/stage must be accepted exactly once');
  const repository = resolve(options.repositoryRoot); assertArtifactPathNoLinks(repository);
  const relativeDirectory = 'deliverables/teacher-mid/' + options.suiteId;
  const directory = resolve(repository, ...relativeDirectory.split('/'));
  if (!within(repository, directory) || existsSync(directory)) throw new Error('Delivery destination must be a fresh directory inside the existing repository');
  assertArtifactPathNoLinks(directory);
  const copies: { target: string; bytes: Buffer; provenance: object }[] = [];
  const proof: object[] = [];
  for (const stage of options.stages) {
    const required = currentRequirements(stage.scenarioId, stage.stageId);
    const acceptance = stage.acceptance;
    if (!acceptance.passed || acceptance.status !== 'passed' || acceptance.source !== 'independent-audit' || !acceptance.auditId
      || acceptance.snapshotSha256 !== stage.snapshotSha256 || acceptance.missingAgentTestActions.length
      || !acceptance.checks.length || acceptance.checks.some(check => check.status !== 'passed')
      || required.some(requirement => !acceptance.checks.some(check => check.id === requirement.id && check.status === 'passed'))
      || !stage.requests.length) throw new Error('Only independently passed frozen final stages with actual Agent delivery requests may export');
    assertArtifactPathNoLinks(acceptance.evidenceFile);
    if (!same(JSON.parse(readFileSync(acceptance.evidenceFile, 'utf8')), acceptance)) throw new Error('Stored acceptance evidence differs from the supplied final result');
    if (!safeId(acceptance.auditId)) throw new Error('Invalid independently frozen audit identity');
    const auditPath = resolve(dirname(acceptance.evidenceFile),'..','..','requests',acceptance.auditId+'.json');
    assertArtifactPathNoLinks(auditPath);
    const auditBytes = readFileSync(auditPath); const auditSha256 = readFileSync(auditPath+'.sha256','utf8').trim();
    const audit = JSON.parse(auditBytes.toString('utf8')) as AcceptanceAuditRequest;
    if (hash(auditBytes)!==auditSha256 || audit.scenarioId!==stage.scenarioId || audit.stageId!==stage.stageId
      || audit.snapshotSha256!==stage.snapshotSha256 || !Array.isArray(audit.receipts) || hash(encoded(audit.receipts))!==audit.receiptSha256)
      throw new Error('Independent frozen audit snapshot or Agent receipt set changed');
    const replyPath = resolve(dirname(auditPath),'..','replies',acceptance.auditId+'.json');
    assertArtifactPathNoLinks(replyPath);
    const reply = JSON.parse(readFileSync(replyPath,'utf8')) as AcceptanceAuditReply;
    const manifest = acceptance.requiredDeliveryPaths;
    if (audit.schemaVersion !== 1 || audit.id !== acceptance.auditId || audit.requireDeliveryManifest !== true || !Array.isArray(manifest) || !manifest.length || manifest.some(path => typeof path !== 'string' || !path.length)
      || new Set(manifest).size !== manifest.length || !same(reply.requiredDeliveryPaths,manifest)
      || reply.schemaVersion!==1 || reply.id!==acceptance.auditId || reply.requestSha256!==auditSha256 || reply.snapshotSha256!==stage.snapshotSha256
      || !Array.isArray(reply.checks) || reply.checks.some(check=>check.snapshotSha256!==stage.snapshotSha256)
      || !same(reply.checks,acceptance.checks)) throw new Error('Independent final delivery manifest or reply changed');
    const workspace = new ArtifactWorkspace(stage.snapshotRoot);
    const artifacts = workspace.list();
    if (!sha(stage.snapshotSha256) || teacherSnapshotSha256(artifacts) !== stage.snapshotSha256
      || teacherSnapshotSha256(acceptance.artifacts) !== stage.snapshotSha256) throw new Error('Accepted frozen snapshot SHA changed');
    if (!same(audit.artifacts, acceptance.artifacts) || manifest.some(path=>!artifacts.some(file=>file.path===path))) throw new Error('Required delivery manifest file is absent from frozen artifacts');
    const exported = new Set<string>();
    const requests: object[] = [];
    for (const reference of stage.requests) {
      const queued = readQueued(reference.brokerRoot, reference.requestId, reference.requestSha256);
      const request = queued.request;
      if (request.phase !== 'final' || request.suiteId !== options.suiteId || request.scenarioId !== stage.scenarioId || request.scope.stageId !== stage.stageId)
        throw new Error('Delivery request does not belong to this accepted final suite and stage');
      const receipt = stage.receipts.find(receipt => receipt.toolName === 'request_github_delivery' && receipt.agentId === request.agentId
        && receipt.stageId === request.scope.stageId && receipt.taskId === request.scope.taskId && receipt.orderId === request.scope.orderId
        && receipt.mode === 'work' && !receipt.error && receiptDetails(receipt)?.requestId === request.id
        && receiptDetails(receipt)?.requestSha256 === queued.requestSha256 && receiptDetails(receipt)?.status === 'pending-not-pushed');
      if (!receipt || !/^tool-[a-f0-9-]{36}$/u.test(receipt.id)) throw new Error('Delivery has no actual matching system-Agent tool receipt');
      if ((receipt.result as {isError?:boolean}|undefined)?.isError===true || !audit.receipts.some(actual=>same(actual,receipt)))
        throw new Error('Delivery tool action was not part of the independently frozen Agent evidence');
      const receiptFile = join(resolve(stage.receiptDirectory), receipt.id + '.json'); assertArtifactPathNoLinks(receiptFile);
      if (!same(JSON.parse(readFileSync(receiptFile, 'utf8')), receipt)) throw new Error('Actual delivery tool receipt changed');
      const args = receipt.arguments as { paths?: unknown; message?: unknown };
      if (!same(args.paths, request.artifacts.map(file => file.path)) || args.message !== request.message) throw new Error('Queued paths/message differ from the actual Agent tool invocation');
      for (const file of request.artifacts) {
        if (!artifacts.some(actual => same(actual, file))) throw new Error('Queued delivery bytes are absent or changed in the accepted snapshot');
        if (exported.has(file.path)) continue;
        exported.add(file.path);
        const bytes = textBytes(workspace, file, options.secrets ?? []);
        copies.push({ target: `${stage.scenarioId}/${stage.stageId}/${file.path}`, bytes,
          provenance: { scenarioId: stage.scenarioId, stageId: stage.stageId, source: file, requestId: request.id, requestSha256: queued.requestSha256, agentId: request.agentId, toolReceiptId: receipt.id, privateCommit: request.privateCommit } });
      }
      requests.push({ requestId: request.id, requestSha256: queued.requestSha256, agentId: request.agentId, toolReceiptId: receipt.id, privateCommit: request.privateCommit });
    }
    if (manifest.some(path=>!exported.has(path))) throw new Error('Required delivery manifest is not covered by actual queued Agent requests');
    proof.push({ scenarioId: stage.scenarioId, stageId: stage.stageId, snapshotSha256: stage.snapshotSha256, auditId: acceptance.auditId,
      acceptanceSha256: hash(readFileSync(acceptance.evidenceFile)), requiredChecks: required.map(requirement => requirement.id), requiredDeliveryPaths: manifest, requests });
  }
  if (copies.length > 1200 || copies.reduce((n, copy) => n + copy.bytes.length, 0) > 60 * 1024 * 1024) throw new Error('Delivery exceeds the six-stage artifact limits');
  try {
    mkdirSync(directory, { recursive: true });
    for (const copy of copies) {
      const target = resolve(directory, ...copy.target.split('/'));
      if (!within(directory, target)) throw new Error('Delivery output escapes its own directory');
      assertArtifactPathNoLinks(target); mkdirSync(dirname(target), { recursive: true }); writeFileSync(target, copy.bytes, { flag: 'wx' });
    }
    const provenance = { schemaVersion: 1, kind: 'teacher-mid-delivery-export', suiteId: options.suiteId, freeze: options.freeze,
      status: 'exported-not-pushed', stages: proof, files: copies.map(copy => ({ path: copy.target, ...copy.provenance })) };
    const provenanceText=encoded(provenance);safeText('provenance.json',provenanceText,options.secrets??[]);
    const provenanceFile = join(directory, 'provenance.json'); writeFileSync(provenanceFile, provenanceText, { flag: 'wx' });
    const files = exportedFiles(directory);
    return { kind: 'teacher-mid-delivery-export', suiteId: options.suiteId, directory, relativeDirectory,
      sha256: teacherSnapshotSha256(files), files, provenanceFile };
  } catch (error) {
    // Only this freshly created, resolved and checked delivery directory is removed.
    if (within(repository, directory) && relative(repository, directory).replaceAll('\\','/').startsWith('deliverables/teacher-mid/')) rmSync(directory, { recursive: true, force: true });
    throw error;
  }
}

export type DeliveryGitRunner = (args: readonly string[], cwd: string) => Promise<{ stdout: string; stderr: string }>;
const runGit: DeliveryGitRunner = (args, cwd) => new Promise((resolvePromise, reject) => {
  execFile('git', ['-c','core.hooksPath=/dev/null','-c','core.fsmonitor=false','-c','core.quotePath=false',...args], { cwd, shell: false, windowsHide: true, timeout: 120000, maxBuffer: 10 * 1024 * 1024 },
    (error, stdout, stderr) => error ? reject(error) : resolvePromise({ stdout, stderr }));
});
export interface CommitTeacherDeliverablesOptions {
  repositoryRoot: string; exportDirectory: string; expectedExportSha256: string; expectedOriginUrl: string; message: string; push: boolean;
  /** Tests only; injected commands can never report a real push. */
  mock?: { protocol: 'mock-plumbing'; runGit: DeliveryGitRunner };
}
/** Existing origin/JiongleHe only; no shells, force push, reset, branch creation or unrelated staging. */
export async function commitTeacherDeliverables(options: CommitTeacherDeliverablesOptions) {
  const repository = resolve(options.repositoryRoot); const directory = resolve(options.exportDirectory);
  const relativeDirectory = relative(repository, directory).replaceAll('\\','/');
  if (!/^deliverables\/teacher-mid\/[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(relativeDirectory)
    || !within(repository, directory) || !sha(options.expectedExportSha256) || !options.message.trim() || options.message.length > 4000 || options.message.includes('\0')
    || !/^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+(?:\.git)?$/u.test(options.expectedOriginUrl)) throw new Error('Controlled delivery requires an existing GitHub origin and a safe exported suite');
  assertArtifactPathNoLinks(directory);
  const files = exportedFiles(directory);
  if (teacherSnapshotSha256(files) !== options.expectedExportSha256) throw new Error('Export changed before Git delivery');
  const provenance = JSON.parse(readFileSync(join(directory, 'provenance.json'), 'utf8')) as { kind: string; suiteId: string; freeze: TeacherFullFreeze; stages: unknown[] };
  if (provenance.kind !== 'teacher-mid-delivery-export' || provenance.suiteId !== relativeDirectory.split('/').at(-1) || provenance.stages.length !== 6) throw new Error('A complete final-suite export is required');
  const git = options.mock?.runGit ?? runGit;
  const get = async (args: readonly string[]) => (await git(args, repository)).stdout.trim();
  if (realpathSync.native(resolve(await get(['rev-parse','--show-toplevel']))) !== realpathSync.native(repository) || await get(['branch','--show-current']) !== 'JiongleHe'
    || await get(['remote','get-url','origin']) !== options.expectedOriginUrl) throw new Error('Git repository, existing origin or JiongleHe branch differs from the controlled target');
  // NUL-delimited status retains literal Unicode/space-containing paths. A rename
  // or copy supplies its second path separately; both must stay in this export.
  const status = (await git(['status','--porcelain=v1','-z','--untracked-files=all'],repository)).stdout;
  const entries = status.split('\0').filter(Boolean);
  let unrelated = false;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    const paths = [entry.slice(3)];
    if (/[RC]/u.test(entry.slice(0,2))) paths.push(entries[++index] ?? '');
    if (entry.length < 4 || entry[2] !== ' ' || paths.some(path => !path.replaceAll('\\','/').startsWith(relativeDirectory + '/'))) unrelated = true;
  }
  if (unrelated) throw new Error('Unrelated working-tree/index changes must be committed separately before delivery');
  let commit = await get(['rev-parse','HEAD']);
  if (status) {
    if (commit !== provenance.freeze.candidateCommit) throw new Error('Source HEAD differs from the frozen final candidate');
    await git(['add','--',relativeDirectory], repository);
    await git(['commit','--message',options.message,'--',relativeDirectory], repository);
    commit = await get(['rev-parse','HEAD']);
  } else if (await get(['rev-parse','HEAD^']) !== provenance.freeze.candidateCommit
    || (await get(['diff-tree','--no-commit-id','--name-only','-z','-r','HEAD'])).split('\0').filter(Boolean).some(path => !path.startsWith(relativeDirectory + '/'))) {
    throw new Error('A clean retry must point to the exact delivery commit immediately after the frozen candidate');
  }
  if (!/^[a-f0-9]{40}$/u.test(commit)) throw new Error('Git did not return an actual commit identity');
  if (teacherSnapshotSha256(exportedFiles(directory)) !== options.expectedExportSha256) throw new Error('Export changed during Git commit');
  const tree = (await git(['ls-tree','-rz','--full-tree',commit,'--',relativeDirectory],repository)).stdout.split('\0').filter(Boolean);
  const expected = new Map(files.map(file => {
    const bytes=readFileSync(resolve(directory,...file.path.split('/')));
    const blob=createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
    return [`${relativeDirectory}/${file.path}`,blob];
  }));
  if (tree.length!==expected.size || tree.some(record=>{
    const match=/^100(?:644|755) blob ([a-f0-9]{40})\t([\s\S]+)$/u.exec(record);
    return !match||expected.get(match[2]!)!==match[1];
  })) throw new Error('Delivery Git tree does not contain the exact exported file bytes');
  if (options.push) await git(['push','origin','HEAD:refs/heads/JiongleHe'], repository);
  return { status: options.mock ? 'mock-plumbing' as const : options.push ? 'pushed' as const : 'committed-not-pushed' as const,
    commit, pushed: options.push && !options.mock, origin: 'origin', branch: 'JiongleHe', exportSha256: options.expectedExportSha256 };
}
