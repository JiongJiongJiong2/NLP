import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { DockerSandboxManager, sandboxPath, type DockerRunner, type DockerOptions, type DockerResult } from '../src/strategies/jionglehe/teacher-full/sandbox.js';
import { createSandboxTools } from '../src/strategies/jionglehe/teacher-full/sandbox-tools.js';

const hash = (text: string) => createHash('sha256').update(text).digest('hex');
const ok = (stdout = ''): DockerResult => ({ exitCode: 0, stdout, stderr: '', timedOut: false, truncated: false });
function fixture() {
  const calls: { args: readonly string[]; options?: DockerOptions }[] = [];
  const files = new Map<string, Map<string, string>>();
  const labels = new Map<string, string>();
  let execResult = ok('actual fixture process output');
  let hostIp = '127.0.0.1';
  const run: DockerRunner = async (args, options) => {
    calls.push({ args: [...args], options });
    if (args[0] === 'version') return ok('29.7.2');
    if (args[0] === 'image') return ok('sha256:' + 'a'.repeat(64));
    if (args[0] === 'volume' && args[1] === 'create') {
      const name = args.at(-1)!; labels.set(name, args[args.indexOf('--label') + 1]!.split('=')[1]!); files.set(name, new Map()); return ok(name);
    }
    if (args[0] === 'volume' && args[1] === 'inspect') return ok(labels.get(args.at(-1)!)!);
    if (args[0] === 'inspect') return ok(JSON.stringify({ '8000/tcp': [{ HostIp: hostIp, HostPort: '41000' }] }));
    if (args[0] === 'run' && options?.input) {
      const volume = /source=([^,]+)/u.exec(args[args.indexOf('--mount') + 1]!)![1]!;
      const own = files.get(volume)!; const request = JSON.parse(options.input);
      if (request.op === 'write') {
        own.set(request.path, request.content);
        return ok(JSON.stringify({ path: request.path, bytes: Buffer.byteLength(request.content), sha256: hash(request.content) }));
      }
      if (request.op === 'read') {
        const content = own.get(request.path);
        if (content === undefined) return { ...ok(), exitCode: 1, stderr: 'No such private file' };
        return ok(JSON.stringify({ path: request.path, content, bytes: Buffer.byteLength(content), sha256: hash(content), truncated: false, nextOffset: content.length }));
      }
      return ok('[]');
    }
    if (args[0] === 'run' && !args.includes('--detach')) return execResult;
    return ok();
  };
  return { calls, files, manager: new DockerSandboxManager({ runId: 'offline-unit', runDocker: run }),
    setExec: (value: DockerResult) => { execResult = value; }, setHostIp: (value: string) => { hostIp = value; } };
}

test('private sandbox paths reject absolute, parent and ambiguous names before Docker execution', () => {
  assert.equal(sandboxPath('src/app.py'), 'src/app.py');
  assert.equal(sandboxPath('src\\app.py'), 'src/app.py');
  for (const path of ['../other/file', '/etc/passwd', 'E:\\repo\\.env', 'a/./file', 'a//file', 'name. ', 'a\0b', '']) {
    assert.throws(() => sandboxPath(path));
  }
  assert.equal(sandboxPath('', true), '');
});

test('each role gets one distinct private volume; commands have no host bind mounts, credentials or network', async () => {
  const f = fixture(); const a = await f.manager.createAgent('dev'); const b = await f.manager.createAgent('qa');
  assert.equal(await f.manager.createAgent('dev'), a);
  await a.writeFile('app.py', 'private dev');
  await assert.rejects(b.readFile('app.py'), /No such private file/);
  const result = await a.execute(['python3', '-c', 'print("actual")']);
  assert.equal(result.stdout, 'actual fixture process output');
  const runs = f.calls.filter(call => call.args[0] === 'run');
  const mounts = runs.map(call => call.args[call.args.indexOf('--mount') + 1]!);
  assert.equal(new Set(mounts).size, 2);
  for (const { args } of runs) {
    assert.match(args[args.indexOf('--mount') + 1]!, /^type=volume,source=nlp-tf-/);
    assert.equal(args[args.indexOf('--network') + 1], 'none');
    assert.ok(args.includes('--read-only'));
    assert.equal(args[args.indexOf('--user') + 1], '1000:1000');
    assert.ok(!args.some(arg => /UST_API_KEY|\.env|docker\.sock|type=bind|privileged/u.test(arg)));
  }
  await f.manager.destroy();
  const removals = f.calls.filter(call => call.args[0] === 'volume' && call.args[1] === 'rm');
  assert.equal(removals.length, 2);
  assert.ok(removals.every(call => call.args.at(-1)!.startsWith(f.manager.owner)));
});

test('invalid imports are preflighted before any write and closed managers refuse further execution', async () => {
  const f = fixture(); const a = await f.manager.createAgent('dev');
  const before = f.calls.length;
  await assert.rejects(a.importFiles([{ path: 'good.txt', content: 'good' }, { path: '../bad.txt', content: 'bad' }]));
  await assert.rejects(a.importFiles([{ path: 'same.txt', content: 'one' }, { path: 'same.txt', content: 'two' }]));
  await assert.rejects(a.writeFile('large.txt', 'x'.repeat(1024 * 1024 + 1)));
  assert.equal(f.calls.length, before);
  await f.manager.destroy();
  await assert.rejects(a.execute(['python3', '--version']), /closed/);
});

test('execution timeouts preserve real status and always remove only their owned container', async () => {
  const f = fixture(); const a = await f.manager.createAgent('dev');
  f.setExec({ ...ok(), exitCode: 124 });
  const result = await a.execute(['python3', '-c', 'while True: pass'], { timeoutMs: 250 });
  assert.equal(result.exitCode, 124); assert.equal(result.timedOut, true);
  const run = f.calls.find(call => call.args[0] === 'run' && call.args.includes('timeout'))!;
  assert.ok(run.args.includes('0.25s'));
  const name = run.args[run.args.indexOf('--name') + 1];
  assert.ok(f.calls.some(call => call.args[0] === 'rm' && call.args.at(-1) === name));
  await assert.rejects(a.execute(['python3'], { signal: AbortSignal.abort() }));
  await f.manager.destroy();
});

test('only loopback services are registered; another agent cannot stop them or mutate registry entries', async () => {
  const f = fixture(); const a = await f.manager.createAgent('dev'); const b = await f.manager.createAgent('qa');
  const service = await a.startService(['python3', '-m', 'http.server', '8000', '--bind', '0.0.0.0'], 8000);
  assert.equal(service.url, 'http://127.0.0.1:41000');
  const registered = f.manager.listServices(); registered[0]!.url = 'http://attacker.invalid';
  assert.equal(f.manager.listServices()[0]!.url, service.url);
  await assert.rejects(b.stopService(service.id), /different agent/);
  await a.stopService(service.id); assert.equal(f.manager.listServices().length, 0);
  f.setHostIp('0.0.0.0');
  await assert.rejects(a.startService(['python3', '-m', 'http.server', '8000'], 8000), /loopback/);
  assert.equal(f.manager.listServices().length, 0);
  await f.manager.destroy();
});

test('agent execution and Git tools return backend observations rather than invented test claims', async () => {
  const f = fixture(); const a = await f.manager.createAgent('qa');
  const tools = createSandboxTools(a);
  const execute = tools.find(tool => tool.name === 'sandbox_exec')!;
  const result = await execute.execute('test-selected-by-agent', { argv: ['python3', '-m', 'unittest'] });
  assert.equal(JSON.parse((result.content[0] as { text: string }).text).stdout, 'actual fixture process output');
  const commit = tools.find(tool => tool.name === 'sandbox_git_commit')!;
  await commit.execute('agent-chosen-commit', { message: 'Record reviewed changes' });
  const commitCall = f.calls.find(call => call.args.includes('commit'))!;
  assert.ok(commitCall.args.includes('Record reviewed changes'));
  assert.ok(commitCall.args.includes('user.name=Agent qa'));
  await f.manager.destroy();
});

test('closing during preflight prevents late creation of untracked agent resources', async () => {
  let release!: () => void;
  const ready = new Promise<void>(resolve => { release = resolve; });
  const calls: string[][] = [];
  const manager = new DockerSandboxManager({ runId: 'close-race', runDocker: async args => {
    calls.push([...args]);
    if (args[0] === 'version') { await ready; return ok('29.7.2'); }
    if (args[0] === 'image') return ok('sha256:' + 'a'.repeat(64));
    return ok();
  } });
  const creation = manager.createAgent('dev');
  const closing = manager.destroy();
  release();
  await assert.rejects(creation, /closed during agent creation/);
  await closing;
  assert.ok(!calls.some(args => args[0] === 'volume' || args[0] === 'network'));
});
