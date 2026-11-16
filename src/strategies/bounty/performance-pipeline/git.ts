import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, lstatSync, writeFileSync, renameSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { parse } from '../text-evidence/contracts.js';
import type { Actor } from './contracts.js';
import type { RoleState } from './state.js';
const execute = promisify(execFile);
const gitEnvironment = () => ({ ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))), GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0' });
/** Only role-private repositories; external push is deliberately unavailable in this goal. */
export class RoleGit {
  private readonly directory: string;
  constructor(readonly state: RoleState, readonly actor: Actor, readonly localBareGrant?: string) { this.directory = state.gitDirectory(actor); }
  private async git(args: string[], signal?: AbortSignal) {
    const result = await execute('git', ['-C', this.directory, '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgSign=false', '-c', 'core.sshCommand=false', '-c', 'credential.helper=', ...args],
      { signal, timeout: 10000, maxBuffer: 256000, env: gitEnvironment() });
    return result.stdout.trim();
  }
  private async ready(signal?: AbortSignal) {
    const metadata = join(this.directory, '.git');
    if (existsSync(metadata) && (lstatSync(metadata).isSymbolicLink() || !lstatSync(metadata).isDirectory())) throw Error('GIT_METADATA_ESCAPE');
    if (!existsSync(metadata)) await this.git(['init', '--initial-branch', `codex/${this.actor}`], signal);
  }
  async status(signal?: AbortSignal) { await this.ready(signal); return this.git(['status', '--porcelain=v1', '--untracked-files=all'], signal); }
  async commit(filenames: string[], message: string, signal?: AbortSignal) {
    if (!filenames.length || filenames.length > 8 || !message.trim() || message.length > 1000) throw Error('GIT_COMMIT_SCOPE');
    const content = filenames.map(filename => ({ filename, content: this.state.read(this.actor, filename) }));
    await this.ready(signal);
    for (const row of content) {
      signal?.throwIfAborted(); const destination = join(this.directory, row.filename);
      if (existsSync(destination) && (lstatSync(destination).isSymbolicLink() || !lstatSync(destination).isFile())) throw Error('GIT_FILE_ESCAPE');
      writeFileSync(`${destination}.pending`, row.content, { flag: 'wx', mode: 0o600 }); renameSync(`${destination}.pending`, destination);
    }
    await this.git(['--literal-pathspecs', 'add', '--', ...filenames], signal);
    await this.git(['-c', `user.name=Course Agent ${this.actor}`, '-c', `user.email=${this.actor}@course-agent.invalid`, 'commit', '--no-gpg-sign', '-m', message, '--', ...filenames], signal);
    return { commit: await this.git(['rev-parse', 'HEAD'], signal), actor: this.actor, authorKind: 'explicit_agent_identity_not_human_contribution', files: filenames };
  }
  async pushLocal(signal?: AbortSignal) {
    if (!this.localBareGrant || !isAbsolute(this.localBareGrant) || lstatSync(this.localBareGrant).isSymbolicLink()) throw Error('EXTERNAL_PUSH_NOT_AUTHORIZED');
    const target = realpathSync(this.localBareGrant);
    const check = await execute('git', ['-C', target, 'rev-parse', '--is-bare-repository'], { signal, timeout: 10000, env: gitEnvironment() });
    if (check.stdout.trim() !== 'true') throw Error('PUSH_REQUIRES_LOCAL_BARE_GRANT');
    await this.ready(signal);
    return { output: await this.git(['-c', 'protocol.file.allow=always', 'push', '--', target, `HEAD:refs/heads/codex/${this.actor}`], signal), destination: 'operator-granted local bare repository', externalNetworkPush: false };
  }
  tools(): AgentTool[] {
    const schema = Type.Object({ filenames: Type.Array(Type.String({ minLength: 1, maxLength: 84 }), { minItems: 1, maxItems: 8, uniqueItems: true }), message: Type.String({ minLength: 1, maxLength: 1000 }) }, { additionalProperties: false });
    return [{ name: 'git_status', label: 'git_status', parameters: Type.Object({}, { additionalProperties: false }), description: 'Status of your isolated local role repository only.', execute: async (_id, _p, signal) => ({ content: [{ type: 'text', text: await this.status(signal) }], details: {} }) },
      { name: 'git_commit', label: 'git_commit', parameters: schema, description: 'Snapshot named files from your private MD/TXT workspace into your isolated repository and commit under an explicit agent identity. No host repo, hooks, signing, shell or human-contribution impersonation.',
        execute: async (_id, input, signal) => { const p = parse(schema, input); return { content: [{ type: 'text', text: JSON.stringify(await this.commit(p.filenames, p.message, signal)) }], details: {} }; } },
      { name: 'git_push_local', label: 'git_push_local', parameters: Type.Object({}, { additionalProperties: false }), description: 'Push only to an operator-granted local bare test repository. Remote URLs and external publication are not authorized by this goal.', execute: async (_id, _p, signal) => ({ content: [{ type: 'text', text: JSON.stringify(await this.pushLocal(signal)) }], details: {} }) }];
  }
}
