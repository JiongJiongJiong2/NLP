import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, symlinkSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { RoleState } from '../src/strategies/bounty/performance-pipeline/state.js';
import { RoleGit } from '../src/strategies/bounty/performance-pipeline/git.js';
import { RfcNetwork } from '../src/strategies/bounty/performance-pipeline/network.js';
import { PipelineSession } from '../src/strategies/bounty/performance-pipeline/session.js';
import { fixtureTask, fixtureCorpus } from '../evaluation/performance-pipeline/fixture.js';

test('network tools use official fixed URLs, bound reads, authorize only actual actor/unit citation and never retry', async () => {
  let requests = 0;
  const urls: string[] = [];
  const network = new RfcNetwork(async (url, options) => {
    requests++; urls.push(String(url)); assert.equal(options?.redirect, 'error'); assert.equal(options?.credentials, 'omit');
    return new Response(String(url).endsWith('rfc-index.txt') ? 'RFC INDEX\n8259 The JavaScript Object Notation JSON Data Interchange Format.\n8446 TLS Protocol.' : 'Request for Comments: 8259\nA JSON text is a serialized value.');
  });
  const search = await network.search('JSON'); assert.equal(search.results[0]!.number, 8259);
  const session = new PipelineSession(fixtureTask('easy'), fixtureCorpus(), () => {});
  const fetchTool = network.tools(session, 'researcher', 'read-unit')[1]!;
  const result = await fetchTool.execute('read', { number: 8259, length: 6000 });
  const part = result.content[0]; if (part?.type !== 'text') throw Error('missing text');
  const row = JSON.parse(part.text), claim = { targetId: 't1', verdict: 'supported' as const, explanation: 'Scoped source.', citations: [row.reference] };
  session.validateClaims('researcher', 'read-unit', [claim]);
  assert.throws(() => session.validateClaims('verifier', 'other-unit', [claim]), /NOT_READ/);
  const packet = session.publish('researcher', 'read-unit', { claims: [claim], unresolved: [] }, ['t1'], []);
  session.validateClaims('owner', session.task.id, [claim], [packet]);
  assert.equal(requests, 2); assert.ok(urls.every(url => url.startsWith('https://www.rfc-editor.org/')));
  await assert.rejects(network.read(-1), /RFC_RANGE/); assert.equal(requests, 2);
  let failed = 0; const unavailable = new RfcNetwork(async () => { failed++; return new Response('temporary failure', { status: 503 }); });
  await assert.rejects(unavailable.read(8259), /RFC_HTTP_503/); assert.equal(failed, 1);
  await assert.rejects(new RfcNetwork(async () => new Response('<html>not an RFC</html>')).read(8259), /RFC_DOCUMENT_IDENTITY/);
});

test('role Git commits real private files and pushes only to an explicit temporary local bare repository', async () => {
  const base = mkdtempSync(join(tmpdir(), 'pipeline-git-')), state = new RoleState(join(base, 'state'), 'git-root', () => {});
  state.write('researcher', 'evidence.md', 'Role-private, explicit agent test content.');
  const bare = join(base, 'bare'); mkdirSync(bare); execFileSync('git', ['init', '--bare', bare], { stdio: 'pipe' });
  const git = new RoleGit(state, 'researcher', bare), commit = await git.commit(['evidence.md'], 'Record local test evidence');
  assert.match(commit.commit, /^[a-f0-9]{40,64}$/); assert.equal(await git.status(), '');
  const push = await git.pushLocal(); assert.equal(push.externalNetworkPush, false);
  const content = execFileSync('git', ['--git-dir', bare, 'show', 'refs/heads/codex/researcher:evidence.md'], { encoding: 'utf8' });
  assert.equal(content, 'Role-private, explicit agent test content.');
  await assert.rejects(new RoleGit(state, 'owner').commit(['evidence.md'], 'cross-role read'));
  await assert.rejects(git.commit(['../other.md'], 'escape'));
  await assert.rejects(new RoleGit(state, 'researcher').pushLocal(), /NOT_AUTHORIZED/);
  await assert.rejects(new RoleGit(state, 'researcher', 'https://example.invalid/repo.git').pushLocal(), /NOT_AUTHORIZED/);
  const directory = state.gitDirectory('researcher');
  symlinkSync(join(directory, 'evidence.md'), join(directory, 'link.md')); state.write('researcher', 'link.md', 'do not follow repository symlinks');
  await assert.rejects(git.commit(['link.md'], 'reject symlink'), /GIT_FILE_ESCAPE/);
  assert.equal(readFileSync(join(directory, 'evidence.md'), 'utf8'), content);
});

test('actual Pi loop wires network provenance and private Git through the same root runtime', async () => {
  const { createAssistantMessageEventStream } = await import('@mariozechner/pi-ai');
  const { runPipeline, roleDefinitions } = await import('../src/strategies/bounty/performance-pipeline/pipeline.js');
  const base = mkdtempSync(join(tmpdir(), 'pipeline-action-loop-')), bare = join(base, 'bare.git');
  mkdirSync(bare); execFileSync('git', ['init', '--bare', bare], { stdio: 'pipe' });
  const network = new RfcNetwork(async () => new Response('Request for Comments: 8259\nThe JSON data interchange format.'));
  const task = { ...fixtureTask('easy'), prompt: 'Identify RFC8259 document scope.', targets: [{ id: 't1', question: 'Does RFC8259 describe JSON?' }] };
  let calls = 0;
  const result = await runPipeline({ config: { name: 'wired-actions', strategy: 'single', agents: roleDefinitions, maxTasks: 12, maxModelCalls: 24, outputDir: 'unused',
    runtime: { provider: 'mock', model: 'mock', maxTurns: 24, maxOutputTokens: 4096, timeoutMs: 10000, contextWindow: 32768, temperature: 0 } },
    task, corpus: fixtureCorpus(), method: 'S', width: 1, emit: () => {}, actions: { network, git: true, localBareGrants: { owner: bare } },
    runtimeOptions: { createMockStream: () => (model, context) => {
      const first = ++calls === 1;
      const networkResult = context.messages.find(m => m.role === 'toolResult' && m.toolName === 'fetch_internet_rfc');
      let reference: unknown;
      if (networkResult?.role === 'toolResult') { const block = networkResult.content[0]; if (block?.type === 'text') reference = JSON.parse(block.text).reference; }
      const message: import('@mariozechner/pi-ai').AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: first ? 'toolUse' : 'stop',
        content: first ? [
          { type: 'toolCall', id: 'write', name: 'private_write', arguments: { filename: 'evidence.md', content: 'Explicit local actor fixture.' } },
          { type: 'toolCall', id: 'commit', name: 'git_commit', arguments: { filenames: ['evidence.md'], message: 'Local actor fixture' } },
          { type: 'toolCall', id: 'push', name: 'git_push_local', arguments: {} },
          { type: 'toolCall', id: 'read', name: 'fetch_internet_rfc', arguments: { number: 8259 } },
        ] : [{ type: 'text', text: JSON.stringify({ taskId: task.id, claims: [{ targetId: 't1', verdict: 'supported', explanation: 'The synthetic transport returned the JSON RFC heading.', citations: [reference] }], markdown: 'RFC8259 describes JSON. Synthetic integration fixture.' }) }],
        usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
      const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: first ? 'toolUse' : 'stop', message }); stream.end(); return stream;
    } } });
  assert.equal(result.report.status, 'success', result.report.results[0]?.error);
  assert.equal(result.validationError, null); assert.equal(result.report.usage.modelCalls, 2);
  assert.equal(result.telemetry.networkHttpAttempts, 1); assert.equal(result.telemetry.httpAttempts, 0);
  assert.equal(execFileSync('git', ['--git-dir', bare, 'show', 'refs/heads/codex/owner:evidence.md'], { encoding: 'utf8' }), 'Explicit local actor fixture.');
});
