import { createHash } from 'node:crypto';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { EmitEvent } from '../core/contracts.js';
import { readArtifact } from '../strategies/soleil/raft-workspace/artifacts.js';
import { createBrowserTool } from './browser-check.js';
import { fileExcerpt } from './workspace-read.js';
import { FusionReviewLedger } from './fusion-review.js';
import { createVerifiedCalculationTool, type CalculationReceipt } from './verified-calculation.js';

const digest = (value: Buffer | string) => createHash('sha256').update(value).digest('hex');
const artifactTools = new Set(['workspace_read', 'workspace_write', 'workspace_replace', 'artifact_check']);
const message = (error: unknown) => String(error instanceof Error ? error.message : error).slice(0, 1000);
type Result = Awaited<ReturnType<AgentTool['execute']>>;
type Step = { action?: string; matched?: boolean };
type ReadOccurrence = { firstToolCallId: string; count: number; readsWithoutProgress: number; progress: number };
const checkArgs = Type.Object({
  check: Type.String({ minLength: 1, maxLength: 280, pattern: '\\S' }),
  evidenceCallId: Type.String({ minLength: 1, maxLength: 500 }),
  outcome: Type.Union([Type.Literal('supported'), Type.Literal('contradicted'), Type.Literal('inconclusive')]),
  finding: Type.String({ minLength: 1, maxLength: 600, pattern: '\\S' }),
}, { additionalProperties: false });

function output(result: Result): Record<string, unknown> {
  const text = result.content.find(part => part.type === 'text');
  if (!text || text.type !== 'text') throw Error('Artifact tool did not return its structured output.');
  const data: unknown = JSON.parse(text.text);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Expected a structured tool result.');
  return data as Record<string, unknown>;
}

function annotate(result: Result, data: Record<string, unknown>, extra: object): Result {
  const index = result.content.findIndex(part => part.type === 'text');
  const content = result.content.slice();
  content[index] = { type: 'text', text: JSON.stringify({ ...data, ...extra }) };
  return { ...result, content };
}

/** Existing parents and the final file must remain inside the same regular workspace. */
function validatePath(root: string, input: unknown) {
  if (typeof input !== 'string' || !input || input.length > 500 || /[:\\\x00-\x1f]/.test(input)) throw Error('Expected a relative workspace path.');
  const parts = input.split('/');
  if (parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part))) throw Error('Invalid workspace path segment.');
  let cursor = root;
  for (const part of ['', ...parts]) {
    cursor = resolve(cursor, part);
    const stat = lstatSync(cursor, { throwIfNoEntry: false });
    if (stat?.isSymbolicLink() || (stat?.isFile() && stat.nlink !== 1)) throw Error('Linked workspace paths are unavailable.');
  }
  return input;
}

export function createFusionTools(workspaceRoot: string, runDirectory: string, emit: EmitEvent) {
  const root = resolve(workspaceRoot);
  const read = (artifact: string) => readArtifact(root, validatePath(root, artifact));
  const browser = createBrowserTool(root, runDirectory);
  const ledger = new FusionReviewLedger(read, event => {
    const { agentId, taskId, toolCallId } = event;
    emit('member.soleil.fusion.review', { toolCallId, receipt: { ...event, status: event.finding.status } }, { agentId, taskId });
  });
  const reads = new Map<string, string>();
  const locks = new Map<string, Promise<void>>();
  async function withFile<T>(artifact: string, action: () => Promise<T>): Promise<T> {
    const key = process.platform === 'win32' ? artifact.toLowerCase() : artifact;
    const previous = locks.get(key);
    let release!: () => void;
    const current = new Promise<void>(done => { release = done; });
    locks.set(key, current);
    await previous;
    try { return await action(); }
    finally { release(); if (locks.get(key) === current) locks.delete(key); }
  }
  function forWorker(agentId: string, taskId: string, guardWork: () => void, tools: AgentTool[]): AgentTool[] {
    const actor = { agentId, taskId };
    const readKey = (artifact: string) => JSON.stringify([agentId, taskId, artifact]);
    const occurrences = new Map<string, ReadOccurrence>();
    const evidence = new Map<string, { tool: string; key: string }>();
    const checks = new Map<string, { check: string; outcome: string; evidenceCallId: string }>();
    let progress = 0;
    const log = (kind: string, toolCallId: string, receipt: object) =>
      emit('member.soleil.fusion.' + kind, { toolCallId, receipt }, actor);
    function withEvidence(result: Result, toolCallId: string, tool: string, identity: unknown, data?: Record<string, unknown>) {
      const key = digest(JSON.stringify(identity));
      evidence.set(toolCallId, { tool, key });
      const provenance = { evidenceCallId: toolCallId };
      return data ? annotate(result, data, provenance) : {
        ...result, content: [...result.content, { type: 'text' as const, text: JSON.stringify(provenance) }],
      };
    }
    function wrap(tool: Omit<AgentTool, 'execute'>, kind: string, execute: AgentTool['execute']): AgentTool {
      return { ...tool, async execute(id, args, signal, onUpdate) {
        try {
          guardWork(); signal?.throwIfAborted();
          return await execute(id, args, signal, onUpdate);
        } catch (error) {
          log(kind, id, { tool: tool.name, status: 'failed', error: message(error) });
          throw error;
        }
      } };
    }
    const wrapped = tools.map(tool => {
      if (tool.name === 'web_fetch') return wrap(tool, 'source', async (...params) => {
        const result = await tool.execute(...params), data = output(result);
        const ok = typeof data.url === 'string' && typeof data.text === 'string' && typeof data.retrievedAt === 'string';
        const textSha256 = typeof data.text === 'string' ? digest(data.text) : undefined;
        log('source', params[0], { tool: tool.name, status: ok ? 'retrieved' : 'unavailable', requestedUrl: (params[1] as { url: string }).url,
          url: data.url, retrievedAt: data.retrievedAt, title: data.title, excerpt: typeof data.text === 'string' ? data.text.slice(0, 900) : undefined,
          textSha256, reason: data.reason });
        return ok && typeof data.text === 'string' && data.text.trim()
          ? withEvidence(result, params[0], tool.name, [data.url, textSha256], data) : result;
      });
      if (!artifactTools.has(tool.name)) return tool;
      return wrap(tool, 'artifact', async (...params) => {
        const [toolCallId, , signal] = params;
        const args = params[1] as { path: string; content: string; find: string; replace: string; startLine?: number; endLine?: number };
        const artifact = validatePath(root, args.path);
        return withFile(artifact, async () => {
          guardWork(); signal?.throwIfAborted();
          const name = tool.name;
          const prior = (name === 'workspace_replace' || name === 'artifact_check') ? read(artifact) : undefined;
          const result = await tool.execute(...params), data = output(result);
          if (typeof data.path !== 'string' || data.path.replaceAll('\\', '/') !== artifact) throw Error('Artifact result path does not match request.');
          const bytes = read(artifact), sha256 = digest(bytes);
          const call = { ...actor, toolCallId, artifact };
          let registered = false;
          if (name === 'workspace_write' || name === 'workspace_replace') {
            const expected = name === 'workspace_write' ? args.content : prior!.toString('utf8').replace(args.find, () => args.replace);
            if (typeof expected !== 'string' || digest(expected) !== sha256 ||
                !(name === 'workspace_write' ? data.written : data.replaced)) throw Error('Write result does not match on-disk contents.');
            registered = ledger.recordWrite({ ...call, tool: name }, expected);
            if (registered) progress++;
          } else if (name === 'workspace_read') {
            const text = bytes.toString('utf8');
            if (typeof data.content !== 'string' || data.content !== fileExcerpt(text, args.startLine, args.endLine)) throw Error('Read result differs from the current version.');
            reads.set(readKey(artifact), sha256);
            registered = ledger.recordObservation({ ...call, tool: name, sha256, observed: data.content.slice(0, 1700) || '(empty file)' });
            const lineCount = text.split('\n').length;
            const range = { startLine: args.startLine ?? 1, endLine: Math.min(args.endLine ?? lineCount, lineCount) };
            const path = process.platform === 'win32' ? artifact.toLowerCase() : artifact;
            const key = JSON.stringify([path, sha256, range.startLine, range.endLine]);
            const priorRead = occurrences.get(key);
            const occurrence = {
              firstToolCallId: priorRead?.firstToolCallId ?? toolCallId,
              count: (priorRead?.count ?? 0) + 1,
              readsWithoutProgress: priorRead?.progress === progress ? priorRead.readsWithoutProgress + 1 : 1,
              progress,
            };
            occurrences.set(key, occurrence);
            const { firstToolCallId, count, readsWithoutProgress } = occurrence;
            const repeat = count > 1 ? { firstToolCallId, count, readsWithoutProgress } : undefined;
            log('artifact', toolCallId, { tool: name, artifact, sha256, status: 'executed', registered,
              range, contentSha256: digest(data.content), repeat });
            if (readsWithoutProgress < 2) return result;
            log('repeat_read', toolCallId, { artifact, sha256, range, ...repeat });
            return annotate(result, data, { repeatRead: { ...repeat, recentChecks: Array.from(checks.values()).slice(-2),
              note: 'You already read this file version and line range. Use this content now to address a specific remaining check, read a different range, obtain new evidence, or finish if the work is complete.' } });
          } else {
            if (digest(prior!) !== sha256 || !Array.isArray(data.syntaxErrors)) throw Error('Static check could not be bound to current file.');
            registered = ledger.recordObservation({ ...call, tool: 'artifact_check', sha256, observed: JSON.stringify(data),
              passed: data.syntaxErrors.length === 0 && Number(data.inlineScriptsChecked) > 0 });
          }
          log('artifact', toolCallId, { tool: name, artifact, sha256, status: 'executed', registered,
            syntaxErrors: data.syntaxErrors, inlineScriptsChecked: data.inlineScriptsChecked });
          return name === 'artifact_check' && Number(data.inlineScriptsChecked) > 0
            ? withEvidence(result, toolCallId, name, [artifact, sha256], data) : result;
        });
      });
    });
    const browserTool = wrap(browser, 'browser', async (...params) => {
      const [toolCallId, args] = params;
      if (!Value.Check(browser.parameters, args)) throw Error('Invalid browser arguments.');
      const entry = validatePath(root, args.entry);
      const artifact = args.reviewArtifact ? validatePath(root, args.reviewArtifact) : entry;
      const result = await browser.execute(toolCallId, args, params[2], params[3]);
      const receipt = result.details;
      const checks = receipt.observations.filter((s: Step) => s.action === 'expect') as Step[];
      const observed = JSON.stringify({ steps: receipt.observations, visibleText: receipt.page.visibleText, error: receipt.error });
      const registered = typeof receipt.reviewArtifactHash === 'string' &&
        ledger.recordObservation({ ...actor, toolCallId, tool: 'browser_check', artifact, resources: receipt.servedFiles,
        sha256: receipt.reviewArtifactHash, observed, checkKey: JSON.stringify([entry, artifact, args.steps, args.dialog ?? 'dismiss']),
        passed: receipt.status === 'failed' ? false : checks.length > 0 ? checks.every(s => s.matched === true) : undefined });
      log('browser', toolCallId, { ...receipt, registered });
      return checks.some(step => typeof step.matched === 'boolean')
        ? withEvidence(result, toolCallId, browser.name, [artifact, receipt.servedFiles, args.steps, observed], output(result)) : result;
    });
    const calculation = createVerifiedCalculationTool(guardWork, () => {});
    const calculationTool = wrap(calculation, 'calculation', async (...params) => {
      const [toolCallId] = params;
      const result = await calculation.execute(...params);
      const receipt = result.details as CalculationReceipt;
      let registered = false, sha256: string | undefined;
      if (typeof receipt.reviewArtifact === 'string') {
        try {
          const artifact = validatePath(root, receipt.reviewArtifact);
          sha256 = digest(read(artifact));
          if (reads.get(readKey(artifact)) === sha256) {
            const checkKey = JSON.stringify([receipt.inputs.map(({ name, source }) => [name, source]),
              receipt.steps.map(({ name, operation, operands }) => [name, operation, operands])]);
            registered = ledger.recordObservation({ ...actor, toolCallId, tool: 'verify_calculation', artifact, sha256, checkKey,
              observed: JSON.stringify(receipt.steps.map(({ name, value }) => ({ name, value }))) });
          }
        } catch { /* Arithmetic remains valid even if its requested artifact is missing or changed. */ }
      }
      log('calculation', toolCallId, { ...receipt, status: 'computed', registered, artifactSha256: registered ? sha256 : undefined });
      // The calculation returns an array to the caller. Add provenance without changing its result shape.
      return withEvidence(result, toolCallId, calculation.name, [receipt.inputs, receipt.steps]);
    });
    const review = ledger.toolsFor(agentId, taskId, guardWork).map(tool => wrap(tool, 'review', async (...params) => {
      const result = await tool.execute(...params);
      progress++;
      return result;
    }));
    const checkTool = wrap({
      name: 'review_record_check', label: 'Record a completed check',
      description: 'Track a specific claim or check with the evidenceCallId returned by your web_fetch, browser_check, artifact_check or verify_calculation. Record what the observation supports, contradicts or leaves inconclusive. A recorded observation does not approve the deliverable.',
      parameters: checkArgs,
    }, 'check', async (toolCallId, args) => {
      if (!Value.Check(checkArgs, args)) throw Error('Invalid check record.');
      const observation = evidence.get(args.evidenceCallId);
      if (!observation) throw Error('Use an evidenceCallId from an actual check in this worker execution.');
      const check = args.check.trim().replace(/\s+/g, ' ');
      const key = JSON.stringify([check.toLowerCase(), observation.tool, observation.key]);
      const recorded = !checks.has(key);
      if (recorded) progress++;
      checks.set(key, { check, outcome: args.outcome, evidenceCallId: args.evidenceCallId });
      const receipt = { check, outcome: args.outcome, finding: args.finding.trim(), evidenceCallId: args.evidenceCallId,
        evidenceTool: observation.tool, recorded, completedChecks: checks.size };
      log('check', toolCallId, receipt);
      return { content: [{ type: 'text', text: JSON.stringify(receipt) }], details: receipt };
    });
    return [...wrapped, browserTool, calculationTool, ...review, checkTool];
  }
  return { ledger, forWorker };
}
