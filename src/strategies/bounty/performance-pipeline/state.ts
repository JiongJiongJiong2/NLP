import { validateExperiences, observe, retrieve, type Experience, type Observation } from './memory.js';
import { mkdirSync, lstatSync, readFileSync, writeFileSync, unlinkSync, readdirSync, realpathSync, existsSync, renameSync } from 'node:fs';
import { join } from 'node:path';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import { parse } from '../text-evidence/contracts.js';
import { actors, type Actor } from './contracts.js';
import type { EmitEvent } from '../../../core/contracts.js';

/** Trusted host chooses storage root. Model receives only flat role-owned Markdown/TXT names. */
export class RoleState {
  readonly base: string;
  constructor(directory: string, readonly rootId: string, readonly emit: EmitEvent, readonly memoryUpdates = true) {
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/.test(rootId)) throw Error('STATE_ROOT_ID');
    mkdirSync(directory, { recursive: true });
    if (lstatSync(directory).isSymbolicLink()) throw Error('STATE_SYMLINK');
    this.base = realpathSync(directory);
    for (const actor of actors) { this.directory(['memory', actor]); this.directory(['workspace', rootId, actor]); }
  }
  private directory(parts: string[]) {
    let path = this.base;
    for (const part of parts) {
      path = join(path, part);
      if (!existsSync(path)) mkdirSync(path);
      const stat = lstatSync(path);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw Error('STATE_DIRECTORY_ESCAPE');
    }
    return path;
  }
  gitDirectory(actor: Actor) { if (!actors.includes(actor)) throw Error('GIT_ACTOR'); return this.directory(['repositories', this.rootId, actor]); }
  private file(actor: Actor, filename: string) {
    if (!actors.includes(actor) || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\.(md|txt)$/.test(filename)) throw Error('PRIVATE_FILENAME');
    const path = join(this.directory(['workspace', this.rootId, actor]), filename);
    if (existsSync(path) && (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink())) throw Error('PRIVATE_FILE_ESCAPE');
    return path;
  }
  read(actor: Actor, filename: string) { return readFileSync(this.file(actor, filename), 'utf8'); }
  write(actor: Actor, filename: string, content: string) {
    if (Buffer.byteLength(content) > 64000) throw Error('PRIVATE_FILE_SIZE');
    const path = this.file(actor, filename), tmp = `${path}.pending`;
    // Exclusive temporary creation rejects pre-existing symlinks and concurrent mutation.
    writeFileSync(tmp, content, { flag: 'wx', mode: 0o600 }); renameSync(tmp, path);
    this.emit('member.bounty.performance.file_write', { filename, bytes: Buffer.byteLength(content) }, { taskId: this.rootId, agentId: actor });
    return { written: filename };
  }
  remove(actor: Actor, filename: string) { unlinkSync(this.file(actor, filename)); return { deleted: filename }; }
  list(actor: Actor) { return readdirSync(this.directory(['workspace', this.rootId, actor])).filter(x => /\.(md|txt)$/.test(x)); }
  private memoryRows(actor: Actor): Experience[] {
    const path = join(this.directory(['memory', actor]), 'procedures.json');
    if (!existsSync(path)) return [];
    if (!lstatSync(path).isFile() || lstatSync(path).isSymbolicLink()) throw Error('MEMORY_ESCAPE');
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return validateExperiences(value);
  }
  memory(actor: Actor, query = '') { return retrieve(this.memoryRows(actor), query); }
  snapshotMemory() { return Object.fromEntries(actors.map(actor => [actor, this.memoryRows(actor)])) as Record<Actor, Experience[]>; }
  restoreMemory(snapshot: Record<Actor, Experience[]>) {
    if (Object.keys(snapshot).length !== actors.length || actors.some(actor => !Object.hasOwn(snapshot, actor))) throw Error('MEMORY_SNAPSHOT_ROLES');
    const validated = Object.fromEntries(actors.map(actor => [actor, validateExperiences(snapshot[actor])]));
    for (const actor of actors) if (existsSync(join(this.directory(['memory', actor]), 'procedures.json'))) throw Error('MEMORY_RESTORE_REQUIRES_FRESH_STATE');
    for (const actor of actors) {
      const rows = validated[actor];
      const path = join(this.directory(['memory', actor]), 'procedures.json');
      if (existsSync(path)) throw Error('MEMORY_RESTORE_REQUIRES_FRESH_STATE');
      writeFileSync(path, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
    }
  }
  update(actor: Actor, unitId: string, success: boolean, observation: Observation = {}) {
    if (!this.memoryUpdates) return;
    const rows = observe(this.memoryRows(actor), unitId, success, observation);
    const path = join(this.directory(['memory', actor]), 'procedures.json');
    writeFileSync(`${path}.pending`, JSON.stringify(rows, null, 2) + '\n', { flag: 'wx', mode: 0o600 }); renameSync(`${path}.pending`, path);
    this.emit('member.bounty.performance.memory_update', { procedureIds: rows.filter(r => r.sourceRunIds.includes(unitId)).map(r => r.id), executionSuccess: success,
      semanticSuccess: 'not_evaluated', sourceRunId: unitId }, { taskId: this.rootId, agentId: actor });
  }

  tools(actor: Actor): AgentTool[] {
    const make = (name: string, schema: any, fn: (p: any) => unknown): AgentTool => ({ name, label: name, parameters: schema,
      description: 'Role-private Markdown/TXT file operation. No other actor paths, host commands or hidden evaluator access.',
      execute: async (_id, input, signal) => { signal?.throwIfAborted(); return { content: [{ type: 'text', text: JSON.stringify(fn(parse(schema, input))) }], details: {} }; } });
    const filename = Type.String({ pattern: '^[A-Za-z0-9][A-Za-z0-9._-]{0,79}\\.(md|txt)$' });
    return [make('private_read', Type.Object({ filename }, { additionalProperties: false }), p => this.read(actor, p.filename)),
      make('private_write', Type.Object({ filename, content: Type.String({ maxLength: 64000 }) }, { additionalProperties: false }), p => this.write(actor, p.filename, p.content)),
      make('private_delete', Type.Object({ filename }, { additionalProperties: false }), p => this.remove(actor, p.filename)),
      make('private_list', Type.Object({}, { additionalProperties: false }), () => this.list(actor))];
  }
}
