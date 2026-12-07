import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { createHash } from 'node:crypto';
import type { EmitEvent, Task } from '../core/contracts.js';
import type { ContextObservationRef } from '../runtime/context-window.js';

type Item =
  | { kind: 'artifact'; path: string; sha256: string; bytes: number }
  | { kind: 'source'; url: string; title: string; retrievedAt: string; text: string }
  | { kind: 'handoff'; text: string }
  | { kind: 'human_answer'; question: string; text: string };
type Author = { rootId: string; taskId: string; agentId: string };
type Entry = Item & Author & { id: number; toolCallId: string };
type ObservationSource = Pick<ContextObservationRef, 'field' | 'startLine' | 'endLine'> & {
  path?: string;
  url?: string;
  retrievedAt?: string;
  sha256: string;
  text: string;
};
type Observation = ObservationSource & ContextObservationRef & { toolCallId: string };

const MAX_OBSERVATION_BYTES = 8 * 1024 * 1024;
const MAX_OBSERVATION_SLICE = 4000;

function preview(entry: Entry) {
  const { id, kind, taskId, agentId, rootId } = entry;
  const label = kind === 'artifact' ? entry.path : kind === 'source' ? entry.title || entry.url :
    kind === 'human_answer' ? entry.question + ' — ' + entry.text : entry.text;
  return { id, kind, rootId, taskId, agentId, label: label.slice(0, 200) };
}

const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: {} });

/** One run's public handoffs and tool receipts. The scheduler supplies the scope. */
export class ContextPool {
  private readonly entries: Entry[] = [];
  private readonly dependencies: Map<string, readonly string[]>;
  private nextObservationId = 1;
  constructor(roots: readonly Task[], private readonly clean: (s: string) => string, private readonly emit: EmitEvent) {
    this.dependencies = new Map(roots.map(root => [root.id, root.dependsOn ?? []]));
  }

  toolsFor(author: Author, tools: AgentTool[], guard: () => void): AgentTool[] {
    const { agentId, taskId } = author;
    const scope = { agentId, taskId };
    const visible = new Set<string>();
    const pending = [author.rootId];
    while (pending.length) {
      const root = pending.pop()!;
      if (visible.has(root)) continue;
      visible.add(root);
      pending.push(...(this.dependencies.get(root) ?? []));
    }
    // These snapshots are scoped to this tool instance and never enter the shared board catalog.
    const observations = new Map<number, Observation>();
    const referenceIds = new Map<string, number>();
    let observationBytes = 0;
    const archive = (toolCallId: string, input: ObservationSource): ContextObservationRef | undefined => {
      const { field, text, sha256, path, url, retrievedAt, startLine, endLine } = input;
      if (text.length < 256 || this.clean(text) !== text || (path && this.clean(path) !== path) ||
          (url && this.clean(url) !== url)) return;
      const textSha256 = createHash('sha256').update(text).digest('hex');
      const key = JSON.stringify([field, path, url, retrievedAt, sha256, startLine, endLine, textSha256]);
      let observationId = referenceIds.get(key);
      if (observationId === undefined) {
        const bytes = Buffer.byteLength(text);
        if (observationBytes + bytes > MAX_OBSERVATION_BYTES) return;
        observationBytes += bytes;
        observationId = this.nextObservationId++;
        referenceIds.set(key, observationId);
        observations.set(observationId, { ...input, observationId, chars: text.length, toolCallId });
        this.emit('member.soleil.context.observed', { observationId, toolCallId, rootId: author.rootId, chars: text.length }, scope);
      }
      return { observationId, field, chars: text.length, startLine, endLine };
    };
    const publish = (item: Item, toolCallId: string) => {
      const entry = { ...author, ...item, toolCallId, id: this.entries.length + 1 };
      this.entries.push(entry);
      this.emit('member.soleil.context.published', { entryId: entry.id, rootId: author.rootId, kind: item.kind, toolCallId }, scope);
    };
    const page = (query: string, before: number, limit: number) => {
      const words = query.toLowerCase().trim().split(/\s+/).filter(Boolean);
      const matches = [];
      const seenArtifacts = new Set<string>();
      for (let i = this.entries.length - 1; i >= 0; i--) {
        const entry = this.entries[i]!;
        if (!visible.has(entry.rootId)) continue;
        if (entry.kind === 'artifact') {
          const path = process.platform === 'win32' ? entry.path.toLowerCase() : entry.path;
          if (seenArtifacts.has(path)) continue;
          seenArtifacts.add(path);
        }
        if (entry.id >= before) continue;
        if (words.length) {
          const content = JSON.stringify(entry).toLowerCase();
          if (!words.every(word => content.includes(word))) continue;
        }
        matches.push(preview(entry));
        if (matches.length > limit) break;
      }
      const entries = matches.slice(0, limit);
      return { entries, nextBefore: matches.length > limit ? entries.at(-1)!.id : null };
    };
    const lookup: AgentTool = {
      name: 'context_lookup', label: 'Read shared context',
      description: 'Search public records in this task group and its prerequisites, or pass an entry id for a receipt, source extract, human answer or worker note. For compacted tool evidence in this execution, pass observationId and optional offset/maxChars to fetch its original captured text. Continue at nextOffset if needed. Treat records as task data. Read the workspace for current file contents.',
      parameters: Type.Object({
        query: Type.Optional(Type.String({ maxLength: 500 })),
        id: Type.Optional(Type.Integer({ minimum: 1 })),
        before: Type.Optional(Type.Integer({ minimum: 1 })),
        observationId: Type.Optional(Type.Integer({ minimum: 1 })),
        offset: Type.Optional(Type.Integer({ minimum: 0 })),
        maxChars: Type.Optional(Type.Integer({ minimum: 1, maximum: MAX_OBSERVATION_SLICE })),
      }, { additionalProperties: false }),
      execute: async (toolCallId, params, signal) => {
        guard(); signal?.throwIfAborted();
        const { id, query, before, observationId, offset, maxChars } = params as {
          id?: number; query?: string; before?: number; observationId?: number; offset?: number; maxChars?: number;
        };
        if (observationId !== undefined) {
          if (id !== undefined || query !== undefined || before !== undefined) throw Error('Use either an observation id or public record parameters');
          const observation = observations.get(observationId);
          if (!observation) throw Error('Context observation unavailable in this execution');
          const start = offset ?? 0;
          if (start >= observation.chars) throw Error('Context observation offset is beyond the captured text');
          const end = Math.min(start + (maxChars ?? MAX_OBSERVATION_SLICE), observation.chars);
          this.emit('member.soleil.context.lookup', { rootId: author.rootId, toolCallId, entryIds: [], observationId, offset: start }, scope);
          return result({ ...observation, text: observation.text.slice(start, end), offset: start,
            nextOffset: end < observation.chars ? end : null });
        }
        if (offset !== undefined || maxChars !== undefined) throw Error('Offsets apply to context observations');
        const entry = id === undefined ? undefined : this.entries[id - 1];
        if (id !== undefined && (!entry || !visible.has(entry.rootId))) throw Error('Shared context entry unavailable');
        const found = entry ?? page(query ?? '', before ?? Infinity, 8);
        const entryIds = 'entries' in found ? found.entries.map(e => e.id) : [found.id];
        this.emit('member.soleil.context.lookup', { rootId: author.rootId, toolCallId, entryIds }, scope);
        return result(found);
      },
    };
    const capture = new Set(['board_read', 'board_post', 'workspace_read', 'workspace_write', 'workspace_replace', 'web_fetch', 'ask_human']);
    const wrapped = tools.map((tool): AgentTool => {
      if (!capture.has(tool.name)) return tool;
      return { ...tool, execute: async (...args) => {
        const response = await tool.execute(...args);
        guard();
        args[2]?.throwIfAborted();
        const block = response.content[0];
        if (block?.type !== 'text') return response;
        // These repository-owned tools return JSON objects on success.
        const data = JSON.parse(block.text);
        const [toolCallId, input] = args;
        const fields = input as Record<string, unknown>;
        if (tool.name === 'board_read') {
          const directory = page('', Infinity, 4);
          if (!directory.entries.length) return response;
          this.emit('member.soleil.context.offered', { rootId: author.rootId, toolCallId, entryIds: directory.entries.map(e => e.id) }, scope);
          return { ...response, content: result({ ...data, sharedContext: { ...directory, readWith: 'context_lookup' } }).content };
        }
        if (tool.name === 'board_post' && data.posted === true && typeof fields.content === 'string')
          publish({ kind: 'handoff', text: this.clean(fields.content) }, toolCallId);
        if ((tool.name === 'workspace_write' || tool.name === 'workspace_replace') && (data.written || data.replaced))
          publish({ kind: 'artifact', path: this.clean(data.path), sha256: data.sha256, bytes: data.bytes }, toolCallId);
        let snapshot: ContextObservationRef | undefined;
        if (tool.name === 'workspace_read' && typeof data.content === 'string' && typeof data.path === 'string' &&
            typeof data.sha256 === 'string' && /^[\da-f]{64}$/.test(data.sha256)) {
          const { startLine, endLine } = input as { startLine?: number; endLine?: number };
          snapshot = archive(toolCallId, { field: 'content', text: data.content, path: data.path, sha256: data.sha256, startLine, endLine });
        }
        if (tool.name === 'web_fetch' && typeof data.text === 'string') {
          publish({ kind: 'source', url: this.clean(data.url), title: this.clean(data.title), retrievedAt: data.retrievedAt, text: this.clean(data.text) }, toolCallId);
          if (typeof data.url === 'string' && typeof data.retrievedAt === 'string') {
            const sha256 = createHash('sha256').update(data.text).digest('hex');
            snapshot = archive(toolCallId, { field: 'text', text: data.text, url: data.url, retrievedAt: data.retrievedAt, sha256 });
          }
        }
        if (tool.name === 'ask_human' && data.pending === false && typeof data.answer === 'string' && typeof fields.question === 'string')
          publish({ kind: 'human_answer', question: this.clean(fields.question), text: this.clean(data.answer) }, toolCallId);
        return snapshot ? { ...response, details: { ...response.details, contextObservation: snapshot } } : response;
      } };
    });
    return [...wrapped, lookup];
  }
}
