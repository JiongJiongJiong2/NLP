import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { ArtifactWorkspace, assertArtifactPathNoLinks } from '../../../../scenarios/workspace.js';
import type { VerificationCheck, VerificationRequest, VerificationResult } from '../contracts.js';
import { verifyDocumentation } from './documentation.js';

export const VERIFIER_ID = 'jionglehe-v21-software-core-1.0.5';
const TIMEOUT_MS = 15000;
const forbidden = new Set(['require', 'process', 'global', 'globalThis', 'fetch', 'WebSocket', 'XMLHttpRequest',
  'Worker', 'SharedWorker', 'Function', 'eval', 'Deno', 'Bun', 'module', 'exports', 'console',
  'setTimeout', 'setInterval', 'setImmediate', 'queueMicrotask', 'importScripts']);

/** Conservative controlled-module check, not a complete hostile-code security boundary. */
export function inspectModule(source: string, filename: string): VerificationCheck {
  const file = ts.createSourceFile(filename, source, ts.ScriptTarget.ESNext, true, ts.ScriptKind.JS);
  const diagnostics = (file as ts.SourceFile & { parseDiagnostics: readonly ts.Diagnostic[] }).parseDiagnostics;
  let denied = diagnostics.length > 0;
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isImportEqualsDeclaration(node) ||
        (ts.isExportDeclaration(node) && node.moduleSpecifier) || node.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node) && forbidden.has(node.text)) ||
        (ts.isPropertyAccessExpression(node) && node.name.text === 'constructor') ||
        (ts.isElementAccessExpression(node) && ts.isStringLiteralLike(node.argumentExpression) && node.argumentExpression.text === 'constructor')) denied = true;
    ts.forEachChild(node, visit);
  };
  visit(file);
  return { id: `static.${filename}`, passed: !denied,
    message: 'Generated modules must be valid dependency-free ECMAScript without imports, ambient I/O/process access or dynamic execution.' };
}

function childFile(): string {
  const adjacent = fileURLToPath(new URL('./checker.mjs', import.meta.url));
  // tsc deliberately does not copy .mjs assets; SDK/CLI run from the complete repository checkout.
  return existsSync(adjacent) ? adjacent : resolve('src/strategies/jionglehe/v21/verification/checker.mjs');
}

export async function verifyArtifacts(request: VerificationRequest): Promise<VerificationResult> {
  request.signal?.throwIfAborted();
  if (!['task-1', 'task-2'].includes(request.stageId) || !['dev', 'final-a', 'final-b', 'final-c', 'final-d'].includes(request.caseId) ||
      (request.scope !== undefined && !['code', 'stage'].includes(request.scope))) throw new Error('Invalid verification stage, scope or frozen case');
  const started = performance.now();
  const workspace = new ArtifactWorkspace(request.workspace);
  const output = resolve(request.outputDirectory);
  const suffix = relative(workspace.root, output);
  if (!isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith(`..${sep}`)) throw new Error('Verification evidence must be outside the actor workspace');
  assertArtifactPathNoLinks(output); mkdirSync(output, { recursive: true });
  const evidenceFile = join(output, `verification-${request.stageId}-${randomUUID()}.json`);
  const artifacts = workspace.list();
  const byName = new Map(artifacts.map(file => [file.path, file]));
  const modules = request.stageId === 'task-1' ? ['booking-v1.mjs'] : ['booking-v1.mjs', 'usage-v2.mjs'];
  const checks: VerificationCheck[] = [];
  let details: unknown = undefined;
  const documentationDetails: unknown[] = [];
  const moduleSafety = new Map<string, boolean>();
  for (const name of modules) {
    const present = byName.has(name);
    checks.push({ id: `artifact.${name}`, passed: present, message: `The stage must deliver the actual ${name} module.` });
    if (present) {
      const check = inspectModule(workspace.read(name), name); checks.push(check); moduleSafety.set(name, check.passed);
    }
  }
  // Existing canonical docs are part of the claimed delivery in every scope.
  // Missing docs remain permissible during a code-only order, until stage commit.
  for (const name of ['booking-usage.md', 'usage.md']) {
    if (!byName.has(name)) continue;
    for (const module of ['booking-v1.mjs', 'usage-v2.mjs']) {
      if (!moduleSafety.has(module) && byName.has(module)) {
        const check = inspectModule(workspace.read(module), module); checks.push(check); moduleSafety.set(module, check.passed);
      }
    }
    const doc = await verifyDocumentation(name, workspace.read(name), workspace.root, output, moduleSafety, request.signal);
    checks.push(...doc.checks); documentationDetails.push({ name, details: doc.details });
  }
  if (request.scope !== 'code') {
    for (const name of request.stageId === 'task-1' ? ['booking-usage.md'] : ['booking-usage.md', 'usage.md']) {
      checks.push({ id: `documentation.${name}`, passed: byName.has(name) && workspace.read(name).trim().length >= 50,
        message: `The stage must include substantive ${name} usage and limitations documentation.` });
    }
  }
  if (request.stageId === 'task-2') {
    const before = request.expectedStageOne?.find(file => file.path === 'booking-v1.mjs');
    const after = byName.get('booking-v1.mjs');
    checks.push({ id: 'stage.booking-preserved', passed: Boolean(before && after && before.sha256 === after.sha256 && before.bytes === after.bytes),
      message: 'Stage two must preserve the actual stage-one booking module bytes; missing or reconstructed delivery does not qualify.' });
    for (const baseline of request.expectedStageOne ?? []) {
      if (baseline.path === 'booking-v1.mjs') continue;
      const file = byName.get(baseline.path);
      checks.push({ id: `stage.preserved.${baseline.path}`, passed: Boolean(file && file.sha256 === baseline.sha256 && file.bytes === baseline.bytes),
        message: 'Stage two must preserve the other explicitly protected stage-one deliverables.' });
    }
  }
  if (modules.every(name => byName.has(name)) && checks.filter(check => check.id.startsWith('static.')).every(check => check.passed)) {
    const checker = childFile();
    const casesPath = resolve('benchmarks/jionglehe-v21/acceptance-cases.json');
    const env: NodeJS.ProcessEnv = {};
    for (const key of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP']) if (process.env[key]) env[key] = process.env[key];
    const outcome = await new Promise<{ error: Error | null; stdout: string; stderr: string }>(done => {
      execFile(process.execPath, ['--permission', `--allow-fs-read=${workspace.root}`, `--allow-fs-read=${checker}`,
        `--allow-fs-read=${casesPath}`, checker, workspace.root, request.stageId, request.caseId, casesPath],
      { cwd: workspace.root, env, timeout: TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024, encoding: 'utf8', signal: request.signal },
      (error, stdout, stderr) => done({ error, stdout, stderr }));
    });
    try {
      const line = outcome.stdout.split(/\r?\n/).filter(text => text.startsWith('V21_VERIFIER_RESULT ')).at(-1);
      if (!line) throw new Error('No evaluator result');
      const parsed = JSON.parse(line.slice('V21_VERIFIER_RESULT '.length)) as { checks?: unknown };
      if (!Array.isArray(parsed.checks) || parsed.checks.length < (request.stageId === 'task-1' ? 16 : 24)) throw new Error('Incomplete evaluator checks');
      const returned = parsed.checks as (VerificationCheck & { detail?: string })[];
      if (returned.some(check => typeof check.id !== 'string' || typeof check.message !== 'string' || typeof check.passed !== 'boolean')) throw new Error('Malformed evaluator result');
      details = { checks: returned, stderr: outcome.stderr, processError: outcome.error?.message };
      checks.push(...returned.map(({ id, passed, message }) => ({ id, passed, message })));
    } catch {
      checks.push({ id: request.signal?.aborted ? 'execution.cancelled' : 'execution.completed', passed: false,
        message: request.signal?.aborted ? 'Verification was cancelled and cannot authorize acceptance.' : 'Generated modules must load and finish all independent checks within the controlled execution limit.' });
      details = { stdout: outcome.stdout, stderr: outcome.stderr, processError: outcome.error?.message };
    }
    checks.push({ id: 'execution.process-completed', passed: outcome.error === null,
      message: 'Independent evaluation must exit successfully; timeout, cancellation and abnormal exit cannot authorize acceptance.' });
  }
  const final = new Map(workspace.list().map(file => [file.path, file.sha256]));
  checks.push({ id: 'execution.artifacts-unchanged', passed: final.size === artifacts.length && artifacts.every(file => final.get(file.path) === file.sha256),
    message: 'Independent verification must not modify existing actor artifacts.' });
  const result: VerificationResult = { verifierId: VERIFIER_ID, passed: checks.every(check => check.passed), checks,
    artifacts, elapsedMs: performance.now() - started, evidenceFile };
  writeFileSync(evidenceFile, JSON.stringify({ ...result, stageId: request.stageId, caseId: request.caseId, scope: request.scope ?? 'stage',
    environment: 'allowlisted, no credential variables inherited', timeoutMs: TIMEOUT_MS,
    boundary: 'Static module/example checks plus Node permission read allowlists; not a general hostile-code OS sandbox.', details, documentationDetails }, null, 2) + '\n', { flag: 'wx' });
  return result;
}
