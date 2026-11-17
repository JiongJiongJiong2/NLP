import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';

export interface DockerResult {
  exitCode: number; stdout: string; stderr: string; timedOut: boolean; truncated: boolean;
}
export interface DockerOptions { input?: string; timeoutMs?: number; outputLimit?: number; signal?: AbortSignal }
export type DockerRunner = (args: readonly string[], options?: DockerOptions) => Promise<DockerResult>;
export interface SandboxFile { path: string; content: string; bytes: number; sha256: string }
export interface SandboxFileInfo { path: string; bytes: number; sha256: string }
export interface SandboxService { id: string; url: string; port: number }
export interface ExecuteOptions { cwd?: string; timeoutMs?: number; signal?: AbortSignal }
export interface SandboxExecution extends DockerResult { argv: string[]; elapsedMs: number }
export interface SandboxOptions { runId: string; image?: string; runDocker?: DockerRunner }

const hash = (value: string) => createHash('sha256').update(value).digest('hex');
const LABEL = 'org.nlp.teacher-full.owner';
const MAX_FILE = 1024 * 1024;
const MAX_TOTAL = 10 * MAX_FILE;

export function sandboxPath(value: string, allowRoot = false): string {
  if (allowRoot && (value === '' || value === '.')) return '';
  if (typeof value !== 'string' || !value || value.startsWith('/') || /[:\0<>"|?*]/u.test(value)
      || value.split(/[\\/]/u).some(part => !part || part === '.' || part === '..' || /[. ]$/u.test(part))) {
    throw new Error('Sandbox paths must be canonical relative paths');
  }
  return value.replaceAll('\\', '/');
}

function hostEnvironment(): NodeJS.ProcessEnv {
  const result: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'USERPROFILE', 'LOCALAPPDATA',
    'APPDATA', 'TEMP', 'TMP', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG']) {
    if (process.env[key]) result[key] = process.env[key];
  }
  return result;
}

/** Docker receives an allowlisted host environment; model credentials never enter a container. */
export const runDocker: DockerRunner = (args, options = {}) => new Promise(resolve => {
  const limit = options.outputLimit ?? 2 * MAX_FILE;
  const child = spawn('docker', [...args], { windowsHide: true, env: hostEnvironment(), stdio: 'pipe' });
  const chunks: { stdout: Buffer[]; stderr: Buffer[] } = { stdout: [], stderr: [] };
  const sizes = { stdout: 0, stderr: 0 };
  let timedOut = false; let truncated = false; let finished = false;
  const capture = (name: 'stdout' | 'stderr', chunk: Buffer) => {
    const room = Math.max(0, limit - sizes[name]);
    if (chunk.length > room) truncated = true;
    if (room) { chunks[name].push(chunk.subarray(0, room)); sizes[name] += Math.min(chunk.length, room); }
  };
  child.stdout.on('data', chunk => capture('stdout', chunk));
  child.stderr.on('data', chunk => capture('stderr', chunk));
  const abort = () => { timedOut = true; child.kill(); };
  const timer = setTimeout(abort, options.timeoutMs ?? 45000);
  options.signal?.addEventListener('abort', abort, { once: true });
  const finish = (exitCode: number, error?: Error) => {
    if (finished) return; finished = true;
    clearTimeout(timer); options.signal?.removeEventListener('abort', abort);
    if (error) capture('stderr', Buffer.from(error.message));
    resolve({ exitCode, stdout: Buffer.concat(chunks.stdout).toString('utf8'),
      stderr: Buffer.concat(chunks.stderr).toString('utf8'), timedOut, truncated });
  };
  child.once('error', error => finish(-1, error));
  child.once('close', code => finish(code ?? -1));
  child.stdin.on('error', () => undefined);
  if (options.signal?.aborted) abort();
  child.stdin.end(options.input ?? '');
});

const FILE_OPERATION = String.raw`
import sys,json,os,hashlib,pathlib,tempfile
r=json.load(sys.stdin)
base=pathlib.Path('/workspace')
def target(name):
    p=base.joinpath(name)
    if p.is_absolute() and not p.resolve().is_relative_to(base): raise ValueError('Path escapes workspace')
    cursor=p
    while cursor!=base:
        if cursor.is_symlink(): raise ValueError('Links are not allowed in file tools')
        cursor=cursor.parent
    return p
def info(p):
    data=p.read_bytes()
    if len(data)>1048576: raise ValueError('File exceeds one MiB')
    return {'path':p.relative_to(base).as_posix(),'bytes':len(data),'sha256':hashlib.sha256(data).hexdigest()}
def listing():
    result=[]
    for folder,dirs,files in os.walk(base,followlinks=False):
        dirs[:]=[d for d in dirs if d not in ['.git','node_modules','__pycache__'] and not pathlib.Path(folder,d).is_symlink()]
        for name in files:
            p=pathlib.Path(folder,name)
            if not p.is_symlink(): result.append(info(p))
            if len(result)>200: raise ValueError('Workspace exceeds two hundred published files')
    return sorted(result,key=lambda f:f['path'])
op=r['op']
if op=='list': result=listing()
elif op=='read':
    p=target(r['path']); result=info(p); text=p.read_text(encoding='utf8')
    start=r.get('offset',0); end=start+r.get('maxChars',24000)
    result.update({'content':text[start:end],'truncated':end<len(text),'nextOffset':min(end,len(text))})
elif op=='write':
    p=target(r['path']); content=r['content'].encode('utf8')
    if len(content)>1048576: raise ValueError('File exceeds one MiB')
    before=listing(); previous=next((f['bytes'] for f in before if f['path']==r['path']),0)
    if sum(f['bytes'] for f in before)-previous+len(content)>10485760: raise ValueError('Workspace exceeds ten MiB')
    if not p.exists() and len(before)>=200: raise ValueError('Workspace exceeds two hundred files')
    p.parent.mkdir(parents=True,exist_ok=True)
    fd,tmp=tempfile.mkstemp(prefix='.sandbox-write-',dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f: f.write(content)
        os.replace(tmp,p)
    finally:
        if os.path.exists(tmp): os.unlink(tmp)
    result=info(p)
elif op=='delete':
    p=target(r['path'])
    if not p.is_file(): raise ValueError('Delete requires an existing regular file')
    p.unlink(); result={'deleted':r['path']}
elif op=='export':
    result=[]
    for name in r['paths']:
        p=target(name); item=info(p); item['content']=p.read_text(encoding='utf8'); result.append(item)
    if sum(f['bytes'] for f in result)>10485760: raise ValueError('Export exceeds ten MiB')
else: raise ValueError('Unknown file operation')
print(json.dumps(result,ensure_ascii=False))
`;

export class DockerSandboxManager {
  readonly image: string;
  readonly owner: string;
  private readonly run: DockerRunner;
  private readonly agents = new Map<string, Promise<AgentSandbox>>();
  private readonly volumes = new Set<string>();
  private readonly networks = new Set<string>();
  private readonly containers = new Set<string>();
  private readonly volumeAgents = new Map<string, string>();
  private readonly services = new Map<string, SandboxService & { agentId: string }>();
  private imageId?: string;
  private closed = false;

  constructor(options: SandboxOptions) {
    if (!options.runId?.trim()) throw new Error('Sandbox manager requires a run ID');
    this.image = options.image ?? 'nlp-teacher-full:1';
    if (!/^[a-zA-Z0-9_.:/@-]{1,220}$/u.test(this.image)) throw new Error('Invalid sandbox image');
    this.owner = `nlp-tf-${hash(options.runId).slice(0, 10)}-${randomUUID().slice(0, 8)}`;
    this.run = options.runDocker ?? runDocker;
  }

  async ensureReady(): Promise<{ image: string; imageId: string; dockerVersion: string }> {
    if (this.closed) throw new Error('Sandbox manager is closed');
    const version = await this.checked(['version', '--format', '{{.Server.Version}}']);
    const image = await this.checked(['image', 'inspect', '--format', '{{.Id}}', this.image]);
    if (!/^sha256:[a-f0-9]{64}$/u.test(image.stdout.trim())) throw new Error('Sandbox image inspection returned no immutable ID');
    if (this.imageId && this.imageId !== image.stdout.trim()) throw new Error('Sandbox image changed during this run');
    this.imageId = image.stdout.trim();
    return { image: this.image, imageId: this.imageId, dockerVersion: version.stdout.trim() };
  }

  async createAgent(agentId: string): Promise<AgentSandbox> {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(agentId)) throw new Error('Invalid sandbox agent ID');
    if (this.closed) throw new Error('Sandbox manager is closed');
    const existing = this.agents.get(agentId); if (existing) return existing;
    const pending = this.create(agentId); this.agents.set(agentId, pending);
    try { return await pending; } catch (error) { this.agents.delete(agentId); throw error; }
  }
  private async create(agentId: string): Promise<AgentSandbox> {
    if (!this.imageId) await this.ensureReady();
    if (this.closed) throw new Error('Sandbox manager closed during agent creation');
    const name = `${this.owner}-${hash(agentId).slice(0, 8)}`;
    await this.checked(['volume', 'create', '--label', `${LABEL}=${this.owner}`, name]);
    const label = await this.checked(['volume', 'inspect', '--format', `{{index .Labels "${LABEL}"}}`, name]);
    if (label.stdout.trim() !== this.owner) throw new Error('Sandbox volume ownership mismatch');
    this.volumes.add(name);
    if (this.closed) throw new Error('Sandbox manager closed during agent creation');
    await this.checked(['network', 'create', '--label', `${LABEL}=${this.owner}`, name]);
    this.networks.add(name);
    this.volumeAgents.set(name, agentId);
    return new AgentSandbox(this, agentId, name);
  }

  private async checked(args: string[], options?: DockerOptions): Promise<DockerResult> {
    const result = await this.run(args, options);
    if (result.exitCode !== 0 || result.timedOut) throw new Error(`Docker operation failed: ${result.stderr.slice(0, 1200) || result.stdout.slice(0, 1200)}`);
    return result;
  }
  private base(name: string, volume: string, cwd: string, network: string): string[] {
    return ['--name', name, '--label', `${LABEL}=${this.owner}`, '--init', '--user', '1000:1000', '--read-only',
      '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '128', '--memory', '512m', '--cpus', '1',
      '--tmpfs', '/tmp:rw,nosuid,nodev,size=64m', '--network', network,
      '--mount', `type=volume,source=${volume},target=/workspace`, '--workdir', '/workspace' + (cwd ? '/' + cwd : ''),
      '--env', 'HOME=/tmp', '--env', 'PYTHONDONTWRITEBYTECODE=1', '--env', 'TZ=UTC'];
  }
  async execute(volume: string, argv: readonly string[], options: ExecuteOptions = {}): Promise<SandboxExecution> {
    if (this.closed || !this.volumes.has(volume)) throw new Error('Unknown or closed private sandbox');
    if (!Array.isArray(argv) || !argv.length || argv.length > 100 || argv.some(value => typeof value !== 'string' || value.includes('\0'))
        || argv.join('').length > 100000) throw new Error('Execution requires a bounded argv array');
    const timeout = options.timeoutMs ?? 30000;
    if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 120000) throw new Error('Execution timeout must be between one and 120000 milliseconds');
    options.signal?.throwIfAborted();
    const cwd = sandboxPath(options.cwd ?? '', true);
    const name = `${this.owner}-exec-${randomUUID().slice(0, 8)}`;
    const started = performance.now(); this.containers.add(name);
    try {
      const result = await this.run(['run', '--rm', ...this.base(name, volume, cwd, 'none'), this.imageId!,
        'timeout', '--signal=TERM', '--kill-after=1s', `${Math.max(0.001, timeout / 1000)}s`, ...argv],
      { timeoutMs: timeout + 10000, signal: options.signal });
      return { ...result, timedOut: result.timedOut || result.exitCode === 124, argv: [...argv], elapsedMs: performance.now() - started };
    } finally {
      await this.run(['rm', '--force', name], { timeoutMs: 15000 }); this.containers.delete(name);
    }
  }
  async fileOperation(volume: string, request: object, signal?: AbortSignal): Promise<unknown> {
    if (this.closed || !this.volumes.has(volume)) throw new Error('Unknown or closed private sandbox');
    signal?.throwIfAborted();
    const name = `${this.owner}-files-${randomUUID().slice(0, 8)}`; this.containers.add(name);
    try {
      const result = await this.checked(['run', '--rm', '-i', ...this.base(name, volume, '', 'none'), this.imageId!, 'python3', '-c', FILE_OPERATION],
        { input: JSON.stringify(request), timeoutMs: 30000, outputLimit: 16 * MAX_FILE, signal });
      if (result.truncated) throw new Error('Sandbox file observation was truncated');
      return JSON.parse(result.stdout);
    } finally { await this.run(['rm', '--force', name], { timeoutMs: 15000 }); this.containers.delete(name); }
  }
  async startService(volume: string, argv: readonly string[], port: number, options: ExecuteOptions = {}): Promise<SandboxService> {
    if (this.closed || !this.volumes.has(volume) || !this.networks.has(volume)) throw new Error('Unknown or closed sandbox');
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535 || !Array.isArray(argv) || !argv.length || argv.length > 100
        || argv.some(arg => typeof arg !== 'string' || arg.includes('\0')) || argv.join('').length > 100000) throw new Error('Invalid service command or port');
    const cwd = sandboxPath(options.cwd ?? '', true);
    const name = `${this.owner}-service-${randomUUID().slice(0, 8)}`; this.containers.add(name);
    try {
      await this.checked(['run', '--detach', ...this.base(name, volume, cwd, volume),
        '--publish', `127.0.0.1::${port}`, '--log-driver', 'local', '--log-opt', 'max-size=1m', '--log-opt', 'max-file=2', this.imageId!, ...argv],
        { timeoutMs: 30000, signal: options.signal });
      const observed = await this.checked(['inspect', '--format', '{{json .NetworkSettings.Ports}}', name]);
      const ports = JSON.parse(observed.stdout) as Record<string, { HostIp: string; HostPort: string }[]>;
      const mapping = ports[`${port}/tcp`]?.find(item => item.HostIp === '127.0.0.1');
      if (!mapping || !/^\d+$/u.test(mapping.HostPort)) throw new Error('Service has no loopback-only port mapping');
      options.signal?.throwIfAborted();
      const service = { id: name, url: `http://127.0.0.1:${mapping.HostPort}`, port: Number(mapping.HostPort), agentId: this.volumeAgents.get(volume)! };
      this.services.set(name, service);
      return { ...service };
    } catch (error) { await this.stopService(name); throw error; }
  }
  async stopService(id: string): Promise<void> {
    if (!this.containers.has(id)) throw new Error('Service does not belong to this run');
    await this.run(['rm', '--force', id], { timeoutMs: 15000 }); this.containers.delete(id);
    this.services.delete(id);
  }
  listServices(): readonly (SandboxService & { agentId: string })[] { return [...this.services.values()].map(service => ({ ...service })); }
  async serviceLogs(id: string): Promise<DockerResult> {
    if (!this.containers.has(id)) throw new Error('Service does not belong to this run');
    return this.run(['logs', '--tail', '100', id], { timeoutMs: 15000 });
  }
  async destroy(): Promise<void> {
    this.closed = true;
    await Promise.allSettled([...this.agents.values()]);
    await Promise.allSettled([...this.containers].map(name => this.run(['rm', '--force', name], { timeoutMs: 15000 })));
    for (const name of this.volumes) await this.checked(['volume', 'rm', name]);
    for (const name of this.networks) await this.checked(['network', 'rm', name]);
    this.containers.clear(); this.volumes.clear(); this.networks.clear(); this.services.clear(); this.volumeAgents.clear();
  }
}

export class AgentSandbox {
  private readonly services = new Set<string>();
  constructor(private readonly manager: DockerSandboxManager, readonly id: string, private readonly volume: string) {}
  execute(argv: readonly string[], options?: ExecuteOptions) { return this.manager.execute(this.volume, argv, options); }
  async listFiles(signal?: AbortSignal): Promise<SandboxFileInfo[]> { return await this.manager.fileOperation(this.volume, { op: 'list' }, signal) as SandboxFileInfo[]; }
  async readFile(path: string, options: { offset?: number; maxChars?: number; signal?: AbortSignal } = {}) {
    const offset = options.offset ?? 0; const maxChars = options.maxChars ?? 24000;
    if (!Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(maxChars) || maxChars < 1 || maxChars > 100000) throw new Error('Invalid file pagination');
    return await this.manager.fileOperation(this.volume, { op: 'read', path: sandboxPath(path), offset, maxChars }, options.signal) as SandboxFileInfo & { content: string; truncated: boolean; nextOffset: number };
  }
  async writeFile(path: string, content: string, signal?: AbortSignal): Promise<SandboxFileInfo> {
    if (typeof content !== 'string' || Buffer.byteLength(content, 'utf8') > MAX_FILE) throw new Error('File content exceeds one MiB');
    return await this.manager.fileOperation(this.volume, { op: 'write', path: sandboxPath(path), content }, signal) as SandboxFileInfo;
  }
  async deleteFile(path: string, signal?: AbortSignal) { return this.manager.fileOperation(this.volume, { op: 'delete', path: sandboxPath(path) }, signal); }
  async exportFiles(paths: readonly string[], signal?: AbortSignal): Promise<SandboxFile[]> {
    if (!Array.isArray(paths) || paths.length > 200 || new Set(paths).size !== paths.length) throw new Error('Export requires up to two hundred unique paths');
    const files = await this.manager.fileOperation(this.volume, { op: 'export', paths: paths.map(path => sandboxPath(path)) }, signal) as SandboxFile[];
    if (files.reduce((total, file) => total + file.bytes, 0) > MAX_TOTAL) throw new Error('Export exceeds ten MiB');
    return files;
  }
  async importFiles(files: readonly { path: string; content: string }[], signal?: AbortSignal): Promise<SandboxFileInfo[]> {
    if (files.length > 200 || files.reduce((n, file) => n + Buffer.byteLength(file.content, 'utf8'), 0) > MAX_TOTAL) throw new Error('Import exceeds workspace limits');
    const names = files.map(file => sandboxPath(file.path));
    if (new Set(names).size !== files.length || files.some(file => typeof file.content !== 'string' || Buffer.byteLength(file.content, 'utf8') > MAX_FILE)) throw new Error('Invalid or duplicate import files');
    const results: SandboxFileInfo[] = [];
    for (const file of files) results.push(await this.writeFile(file.path, file.content, signal));
    return results;
  }
  async startService(argv: readonly string[], port: number, options?: ExecuteOptions) {
    const service = await this.manager.startService(this.volume, argv, port, options); this.services.add(service.id); return service;
  }
  async stopService(id: string) {
    if (!this.services.has(id)) throw new Error('Service belongs to a different agent');
    await this.manager.stopService(id); this.services.delete(id);
  }
  serviceLogs(id: string) {
    if (!this.services.has(id)) throw new Error('Service belongs to a different agent');
    return this.manager.serviceLogs(id);
  }
  async gitStatus(signal?: AbortSignal) { return this.execute(['git', 'status', '--short', '--branch'], { signal }); }
  async gitDiff(signal?: AbortSignal) { return this.execute(['git', 'diff', '--no-ext-diff'], { signal }); }
  async gitCommit(message: string, signal?: AbortSignal) {
    if (!message.trim() || message.length > 4000 || message.includes('\0')) throw new Error('Invalid commit message');
    const init = await this.execute(['git', 'init'], { signal }); if (init.exitCode) return init;
    const add = await this.execute(['git', 'add', '--all'], { signal }); if (add.exitCode) return add;
    return this.execute(['git', '-c', `user.name=Agent ${this.id}`, '-c', 'user.email=agent@local.invalid',
      '-c', 'core.hooksPath=/dev/null', 'commit', '--message', message], { signal });
  }
}
