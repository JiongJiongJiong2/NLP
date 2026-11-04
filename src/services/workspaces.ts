import { createHash } from 'node:crypto';
import { constants, lstatSync, mkdirSync, openSync, closeSync, readFileSync, writeFileSync, renameSync, unlinkSync, fsyncSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { executeCode, type Execution } from './code-executor.js';

export const contentHash = (text: string): string => createHash('sha256').update(text).digest('hex');
export interface PublicCase { input: unknown; expected: unknown }
export interface ExportedArtifact { ref: string; sha256: string; producers: string[] }

/** Capability-scoped files; guest code receives JSON only, never these paths. */
export class WorkspaceStore {
  readonly publicCases: readonly PublicCase[];
  private readonly roots = new Map<string, string>();
  private readonly artifacts = new Map<string, { code: string; producers: Set<string> }>();
  private readonly controller = new AbortController();
  private readonly active = new Set<Promise<unknown>>();
  private closed = false;
  private toolCalls = 0;
  private publicExecutions = 0;

  constructor(readonly directory: string, agentIds: readonly string[], initialCode: string, publicCases: readonly PublicCase[], readonly toolLimit = 64) {
    if (!agentIds.length || new Set(agentIds).size !== agentIds.length || agentIds.some((id) => !id.trim())) throw new Error('Unique agent identities required.');
    if (!Number.isSafeInteger(toolLimit) || toolLimit < 1 || Buffer.byteLength(initialCode) > 65536) throw new Error('Invalid workspace limits.');
    const freeze = (value: unknown): void => {
      if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
    };
    this.publicCases = structuredClone(publicCases);
    freeze(this.publicCases);
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    mkdirSync(join(directory, 'published'), { mode: 0o700 });
    agentIds.forEach((agent, index) => {
      const root = join(directory, `private-${index}`);
      mkdirSync(root, { mode: 0o700 });
      this.roots.set(agent, root);
      writeFileSync(join(root, 'candidate.js'), initialCode, { mode: 0o600, flag: 'wx' });
      writeFileSync(join(root, 'notes.md'), '', { mode: 0o600, flag: 'wx' });
      writeFileSync(join(root, 'public-cases.json'), JSON.stringify(publicCases), { mode: 0o600, flag: 'wx' });
    });
  }
  private path(actor: string, name: string): string {
    const root = this.roots.get(actor);
    if (!root || !['candidate.js', 'notes.md', 'public-cases.json'].includes(name)) throw new Error('File capability denied.');
    const path = join(root, name);
    if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw new Error('Non-regular files are forbidden.');
    return path;
  }
  private live(): void { if (this.closed) throw new Error('Workspace is sealed.'); }
  consumeTool(signal?: AbortSignal): void {
    this.live();
    if (signal?.aborted || this.controller.signal.aborted) throw new Error('Tool cancelled.');
    if (++this.toolCalls > this.toolLimit) throw new Error('Episode tool budget exhausted.');
  }
  track<T>(action: () => Promise<T>): Promise<T> {
    this.live();
    const promise = action();
    this.active.add(promise);
    return promise.finally(() => this.active.delete(promise));
  }
  read(actor: string, name = 'candidate.js'): string {
    this.live();
    const fd = openSync(this.path(actor, name), constants.O_RDONLY | constants.O_NOFOLLOW);
    try { return readFileSync(fd, 'utf8'); } finally { closeSync(fd); }
  }
  write(actor: string, name: string, text: string): void {
    this.live();
    if (name === 'public-cases.json' || Buffer.byteLength(text) > 65536) throw new Error('File is read-only or too large.');
    const target = this.path(actor, name); const temp = `${target}.${randomUUID()}.tmp`;
    const fd = openSync(temp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try { writeFileSync(fd, text); fsyncSync(fd); } catch (error) { closeSync(fd); unlinkSync(temp); throw error; }
    closeSync(fd);
    try { this.path(actor, name); renameSync(temp, target); } catch (error) { unlinkSync(temp); throw error; }
  }
  export(actor: string): ExportedArtifact {
    const code = this.read(actor);
    const sha256 = contentHash(code);
    const ref = `sha256:${sha256}`;
    const item = this.artifacts.get(ref) ?? { code, producers: new Set<string>() };
    if (!this.artifacts.has(ref)) writeFileSync(join(this.directory, 'published', `${sha256}.js`), code, { mode: 0o444, flag: 'wx' });
    item.producers.add(actor);
    this.artifacts.set(ref, item);
    return { ref, sha256, producers: [...item.producers] };
  }
  list(): ExportedArtifact[] {
    this.live();
    return [...this.artifacts].map(([ref, item]) => ({ ref, sha256: ref.slice(7), producers: [...item.producers] }));
  }
  artifact(ref: string): string {
    this.live();
    const item = this.artifacts.get(ref);
    if (!item) throw new Error('Unknown or corrupt published artifact.');
    const fd = openSync(join(this.directory, 'published', `${ref.slice(7)}.js`), constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const code = readFileSync(fd, 'utf8');
      if (contentHash(code) !== ref.slice(7) || item.code !== code) throw new Error('Unknown or corrupt published artifact.');
      return code;
    } finally { closeSync(fd); }
  }
  import(actor: string, ref: string): void { this.write(actor, 'candidate.js', this.artifact(ref)); }
  async checkCode(code: string, signal?: AbortSignal): Promise<{ passed: boolean; artifactHash: string; execution: Execution; checks: boolean[] }> {
    this.live();
    this.publicExecutions++;
    const running = executeCode(code, this.publicCases.map((test) => test.input), { signal: signal ? AbortSignal.any([signal, this.controller.signal]) : this.controller.signal });
    this.active.add(running);
    try {
      const execution = await running;
      const checks = this.publicCases.map((test, i) => execution.cases[i]?.ok === true && isDeepStrictEqual(execution.cases[i]!.value, test.expected));
      return { passed: execution.status === 'completed' && checks.every(Boolean), artifactHash: contentHash(code), execution, checks };
    } finally { this.active.delete(running); }
  }
  async check(actor: string, signal?: AbortSignal) { return this.checkCode(this.read(actor), signal); }
  get countedToolCalls(): number { return this.toolCalls; }
  get executionCount(): number { return this.publicExecutions; }
  async close(): Promise<void> {
    this.closed = true;
    this.controller.abort();
    await Promise.allSettled([...this.active]);
  }
}
