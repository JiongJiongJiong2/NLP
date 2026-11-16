import { createHash } from 'node:crypto';
import { isAbsolute, win32 } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';

export interface EditingPolicy {
  mode: string;
  protectedPaths: string[];
  editableDraftPaths: string[];
  writablePaths: string[];
}
export interface Replacement { oldText: string; newText: string }

export const sha256 = (content: string): string => createHash('sha256').update(content, 'utf8').digest('hex');

function canonical(path: string): string {
  if (!path || isAbsolute(path) || win32.isAbsolute(path) || /[:\0<>"|?*]/u.test(path)
      || path.split(/[\\/]/u).some(part => !part || part === '.' || part === '..' || /[. ]$/u.test(part))) {
    throw new Error('Editing requires a canonical relative artifact path');
  }
  return path.replaceAll('\\', '/');
}

/** All matches are resolved against the original draft before any bytes are changed. */
export function applyReplacements(content: string, baseSha256: string, replacements: readonly Replacement[]): string {
  if (!/^[a-f0-9]{64}$/u.test(baseSha256) || sha256(content) !== baseSha256) throw new Error('Draft changed since baseSha256; use the current observed draft hash');
  if (!Array.isArray(replacements) || replacements.length < 1 || replacements.length > 20) throw new Error('Supply between one and twenty replacements');
  const edits = replacements.map(replacement => {
    if (!replacement || typeof replacement.oldText !== 'string' || !replacement.oldText || typeof replacement.newText !== 'string') {
      throw new Error('Each replacement needs a nonempty oldText and a newText string');
    }
    const start = content.indexOf(replacement.oldText);
    if (start < 0 || content.indexOf(replacement.oldText, start + 1) >= 0) throw new Error('oldText must match exactly once in the original draft');
    return { start, end: start + replacement.oldText.length, text: replacement.newText };
  }).sort((a, b) => a.start - b.start);
  for (let index = 1; index < edits.length; index++) {
    if (edits[index]!.start < edits[index - 1]!.end) throw new Error('Replacement matches must not overlap');
  }
  let result = content;
  for (const edit of edits.reverse()) result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  if (Buffer.byteLength(result, 'utf8') > 1024 * 1024) throw new Error('Patched artifact exceeds the file limit');
  return result;
}

function excerpt(value: string): string {
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/gu, '')
    .replace(/sk-[A-Za-z0-9_-]{8,}/g, '[REDACTED]')
    .replace(/Bearer\s+[^\s"']+/gi, 'Bearer [REDACTED]')
    .replace(/file:\/\/\/[^\s"'`<>]+/gi, '[PATH]')
    .replace(/\b[A-Za-z]:[\\/][^\s"'`<>]*/g, '[PATH]')
    .replace(/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .slice(0, 200);
}

function receipt(path: string, before: string | undefined, after: string) {
  const oldLines = before?.split(/\r?\n/) ?? [];
  const newLines = after.split(/\r?\n/);
  let line = 0;
  while (line < oldLines.length && line < newLines.length && oldLines[line] === newLines[line]) line++;
  const changed = before !== after;
  return { written: path, beforeSha256: before === undefined ? null : sha256(before), afterSha256: sha256(after), changed,
    change: changed ? { line: line + 1, before: excerpt(oldLines.slice(line, line + 3).join('\n')), after: excerpt(newLines.slice(line, line + 3).join('\n')) } : null,
    validation: 'File contents observed after writing; independent checks determine whether the repair is correct.' };
}

function decoded(result: Awaited<ReturnType<AgentTool['execute']>>): Record<string, unknown> {
  const text = result.content.find(item => item.type === 'text');
  if (!text || text.type !== 'text') throw new Error('Artifact tool returned no structured observation');
  return JSON.parse(text.text) as Record<string, unknown>;
}

/** Delegation preserves the scenario's file visibility, secret checks and atomic writer. */
export function createArtifactEditingTools(tools: AgentTool[], policy: EditingPolicy): AgentTool[] {
  const writer = tools.find(tool => tool.name === 'write_artifact');
  const reader = tools.find(tool => tool.name === 'read_artifact');
  if (!writer || !reader) throw new Error('v2.2 editing requires scenario artifact read and write tools');
  const protectedPaths = new Set(policy.protectedPaths.map(path => canonical(path).toLowerCase()));
  const writablePaths = new Set(policy.writablePaths.map(canonical));
  const drafts = new Set(policy.editableDraftPaths.map(canonical));
  let queue: Promise<unknown> = Promise.resolve();
  const serialize = <T>(operation: () => Promise<T>): Promise<T> => {
    const pending = queue.then(operation);
    queue = pending.catch(() => undefined);
    return pending;
  };
  const allowed = (path: string, patch: boolean): string => {
    const name = canonical(path);
    if (policy.mode !== 'work' || !writablePaths.has(name) || protectedPaths.has(name.toLowerCase()) || (patch && !drafts.has(name))) {
      throw new Error('Only this work order\'s writable unaccepted drafts may be changed');
    }
    return name;
  };
  const read = async (id: string, path: string, signal?: AbortSignal): Promise<string> => {
    let offset = 0;
    let content = '';
    for (;;) {
      signal?.throwIfAborted();
      const page = decoded(await reader.execute(id, { path, offset }, signal));
      if (typeof page.content !== 'string') throw new Error('Artifact read returned invalid content');
      content += page.content;
      if (Buffer.byteLength(content, 'utf8') > 1024 * 1024) throw new Error('Artifact read exceeds the file limit');
      if (page.truncated !== true) return content;
      if (!Number.isSafeInteger(page.nextOffset) || (page.nextOffset as number) <= offset) throw new Error('Artifact pagination failed to advance');
      offset = page.nextOffset as number;
    }
  };
  const write = async (id: string, path: string, content: string, before: string | undefined, signal?: AbortSignal) => {
    signal?.throwIfAborted();
    await writer.execute(id, { path, content }, signal);
    const after = await read(id, path, signal);
    if (after !== content) throw new Error('Actual artifact contents differ from the requested write; inspect the current draft');
    const value = receipt(path, before, after);
    return { content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: value };
  };
  const wholeFile: AgentTool = { ...writer,
    description: writer.description + ' Returns the actual before/after SHA, whether bytes changed, and a bounded change excerpt.',
    execute: (id, params, signal) => serialize(async () => {
      const request = params as { path: string; content: string };
      const path = allowed(request.path, false);
      let before: string | undefined;
      if (drafts.has(path)) before = await read(id, path, signal);
      else {
        // An existing visible file is observed even when the controller forgot to mark it editable.
        const listing = tools.find(tool => tool.name === 'list_artifacts');
        if (!listing) throw new Error('v2.2 editing requires artifact listing');
        const observed = decoded(await listing.execute(id, {}, signal));
        if (!Array.isArray(observed)) throw new Error('Artifact listing returned invalid content');
        if (observed.some(file => file?.path?.toLowerCase() === path.toLowerCase())) {
          throw new Error('Existing files require an explicit editableDraftPaths grant');
        }
      }
      return write(id, path, request.content, before, signal);
    }),
  };
  const patch: AgentTool = {
    name: 'patch_artifact', label: 'Patch draft artifact',
    description: 'Apply unique nonoverlapping literal replacements to your listed editable draft. Supply its current SHA-256 as baseSha256. All replacements validate before one atomic write. Returns observed hashes and a bounded change excerpt; independent validation remains required.',
    parameters: Type.Object({ path: Type.String(), baseSha256: Type.String({ pattern: '^[a-f0-9]{64}$' }),
      replacements: Type.Array(Type.Object({ oldText: Type.String({ minLength: 1 }), newText: Type.String() }, { additionalProperties: false }), { minItems: 1, maxItems: 20 }) }, { additionalProperties: false }),
    execute: (id, params, signal) => serialize(async () => {
      const request = params as { path: string; baseSha256: string; replacements: Replacement[] };
      const path = allowed(request.path, true);
      const before = await read(id, path, signal);
      const after = applyReplacements(before, request.baseSha256, request.replacements);
      return write(id, path, after, before, signal);
    }),
  };
  return [...tools.filter(tool => tool.name !== 'ask_human').map(tool => tool.name === 'write_artifact' ? wholeFile : tool), patch];
}
