import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { emptyUsage, parseConfig, readJson, type AgentRuntime, type TaskResult } from '../src/index.js';
import { parseTaskPackages, type SystemOutput } from '../evaluation/contracts.js';
import { runTaskPackage } from '../evaluation/run-suite.js';
import { scoreFrozenAttempt } from '../evaluation/score.js';
import { localScorerVersion, scoreLocal } from '../evaluation/scorers/local.js';
import { freezeJson, readFrozenJson, sha256 } from '../evaluation/io.js';

const publicTasks = () => parseTaskPackages(readJson(fileURLToPath(new URL('../evaluation/fixtures/local-v1/tasks.json', import.meta.url))));
const config = () => parseConfig(readJson(fileURLToPath(new URL('../configs/bounty/mock.json', import.meta.url))), {});
const answer = (taskId: string, finalAnswer: string): SystemOutput => ({ taskId, finalAnswer, artifactRefs: [], executionStatus: 'completed' });
const temporary = (t: { after(fn: () => void): void }): string => {
  const path = mkdtempSync(join(tmpdir(), 'bounty-evaluation-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
};
function fixtureRuntime(finalAnswer: string): AgentRuntime {
  return { async execute(agent, task, context): Promise<TaskResult> {
    assert.deepEqual(Object.keys(task).sort(), ['id', 'prompt']);
    assert.equal(JSON.stringify(context.shared), '{}');
    assert.equal('gold' in context, false);
    return { taskId: task.id, agentId: agent.id, status: 'success', answer: finalAnswer,
      elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
  } };
}

test('task packages reject answer-bearing fields, duplicate IDs, unsupported files and cross-split families', () => {
  const task = publicTasks()[0]!;
  assert.throws(() => parseTaskPackages([{ ...task, gold: 'secret' }]), /Invalid public/);
  assert.throws(() => parseTaskPackages([task, task]), /Duplicate/);
  assert.throws(() => parseTaskPackages([task, { ...task, id: 'other', split: 'test' }]), /crosses splits/);
  assert.throws(() => parseTaskPackages([{ ...task, inputArtifacts: [{ id: 'file', sha256: 'a'.repeat(64) }] }]), /Invalid public/);
});

test('local scoring checks all five tasks and preserves JSON types and array ordering', () => {
  const correct = [
    '["apricot","kiwi","pear"]', '{"owner":"Lin","date":"2026-10-28","city":"Harbour"}',
    '{"source":"memo-b","deadline":"2026-11-08"}', '{"u2":1,"u1":2}',
    '["fetch","lint","parse","test","ship"]',
  ];
  publicTasks().forEach((task, index) => assert.equal(scoreLocal(task, answer(task.id, correct[index]!)).passed, true));
  const [sort, , , aggregate] = publicTasks();
  assert.equal(scoreLocal(sort!, answer(sort!.id, '["pear","kiwi","apricot"]')).passed, false);
  assert.equal(scoreLocal(aggregate!, answer(aggregate!.id, '{"u1":"2","u2":1}')).passed, false);
  assert.equal(scoreLocal(sort!, answer(sort!.id, '```json\n["apricot","kiwi","pear"]\n```')).passed, false);
  assert.equal(scoreLocal(sort!, { ...answer(sort!.id, correct[0]!), executionStatus: 'failed' }).passed, false);
  assert.throws(() => scoreLocal({ ...sort!, prompt: 'Changed task' }, answer(sort!.id, correct[0]!)), /exact task/);
});

test('runtime success can fail independent correctness; no grading occurs during execution', async (t) => {
  const directory = temporary(t);
  const result = await runTaskPackage({ task: publicTasks()[0]!, config: config(), method: 'single', outputDir: directory,
    runtime: fixtureRuntime('["wrong"]') });
  assert.equal(result.report!.status, 'success');
  assert.equal(result.report!.evaluation.successRate, null);
  assert.equal(result.output.executionStatus, 'completed');
  assert.ok(!readdirSync(result.directory).some((path) => path.includes('grade')));
  assert.equal(scoreFrozenAttempt(result.directory).passed, false);
  assert.deepEqual(readFrozenJson(join(result.directory, 'output.json')), result.output);
  const manifest = readFrozenJson(join(result.directory, 'manifest.json')) as Record<string, unknown>;
  assert.equal(manifest.scorerVersion, localScorerVersion);
  const usage = readFrozenJson(join(result.directory, 'usage.json')) as Record<string, unknown>;
  assert.equal(usage.logicalCalls, 1);
  assert.equal(usage.inputTokens, null);
  assert.equal(usage.tokenUsageAvailable, false);
});

test('grader requires a completion seal and rejects altered output even if its sidecar hash is replaced', async (t) => {
  const directory = temporary(t);
  assert.throws(() => scoreFrozenAttempt(directory), /completion/);
  const result = await runTaskPackage({ task: publicTasks()[0]!, config: config(), method: 'single', outputDir: directory,
    runtime: fixtureRuntime('["apricot","kiwi","pear"]') });
  assert.equal(scoreFrozenAttempt(result.directory).passed, true);
  const path = join(result.directory, 'output.json');
  const changed = JSON.stringify({ ...result.output, finalAnswer: '["wrong"]' });
  writeFileSync(path, changed);
  writeFileSync(`${path}.sha256`, sha256(changed));
  assert.throws(() => scoreFrozenAttempt(result.directory), /Frozen attempt changed/);
});

test('grading refuses a scorer version different from the one pinned before execution', async (t) => {
  const result = await runTaskPackage({ task: publicTasks()[0]!, config: config(), method: 'single', outputDir: temporary(t),
    runtime: fixtureRuntime('["apricot","kiwi","pear"]') });
  const manifestPath = join(result.directory, 'manifest.json');
  const completionPath = join(result.directory, 'completion.json');
  const manifest = readFrozenJson(manifestPath) as Record<string, unknown>;
  manifest.scorerVersion = 'original-scorer-from-another-checkout';
  const changed = JSON.stringify(manifest);
  writeFileSync(manifestPath, changed);
  writeFileSync(`${manifestPath}.sha256`, sha256(changed));
  const completion = readFrozenJson(completionPath) as { files: Record<string, string> };
  completion.files['manifest.json'] = sha256(changed);
  const seal = JSON.stringify(completion);
  writeFileSync(completionPath, seal);
  writeFileSync(`${completionPath}.sha256`, sha256(seal));
  assert.throws(() => scoreFrozenAttempt(result.directory), /Scorer version differs/);
});

test('Pi budget exhaustion is preserved as a failed attempt with known calls', async (t) => {
  const task = { ...publicTasks()[0]!, limits: { logicalCalls: 1, wallTimeMs: 1000 } };
  const result = await runTaskPackage({ task, config: config(), method: 'fixed', outputDir: temporary(t) });
  assert.equal(result.output.executionStatus, 'budget_exhausted');
  assert.equal(result.report!.usage.modelCalls, 1);
  assert.equal(scoreFrozenAttempt(result.directory).passed, false);
});

test('episode deadline cancels a cooperative runtime and retains usage and evidence', async (t) => {
  const runtime: AgentRuntime = { async execute(agent, task, context) {
    await new Promise<void>((resolve) => {
      if (context.signal?.aborted) resolve();
      else context.signal?.addEventListener('abort', () => resolve(), { once: true });
    });
    return { taskId: task.id, agentId: agent.id, status: 'failed', error: 'Cancelled', answer: '',
      elapsedMs: 10, usage: { ...emptyUsage(), modelCalls: 1 } };
  } };
  const task = { ...publicTasks()[0]!, limits: { logicalCalls: 24, wallTimeMs: 1000 } };
  const result = await runTaskPackage({ task, config: config(), method: 'single', outputDir: temporary(t), runtime });
  assert.equal(result.output.executionStatus, 'timeout');
  assert.equal(result.report!.usage.modelCalls, 1);
  assert.ok(readFrozenJson(join(result.directory, 'completion.json')));
});

test('snapshots and frozen output redact configured credentials', async (t) => {
  const settings = config();
  settings.runtime.apiKey = 'synthetic-secret-for-redaction';
  const result = await runTaskPackage({ task: publicTasks()[0]!, config: settings, method: 'single', outputDir: temporary(t),
    runtime: fixtureRuntime(`credential=${settings.runtime.apiKey}`) });
  for (const name of readdirSync(result.directory).filter((path) => path.endsWith('.json') || path.endsWith('.jsonl'))) {
    assert.ok(!readFileSync(join(result.directory, name), 'utf8').includes(settings.runtime.apiKey), name);
  }
  assert.match(result.output.finalAnswer, /REDACTED/);
});

test('frozen JSON writes never overwrite an earlier attempt', (t) => {
  const path = join(temporary(t), 'frozen.json');
  freezeJson(path, { first: true });
  assert.throws(() => freezeJson(path, { first: false }), /EEXIST/);
  assert.deepEqual(readFrozenJson(path), { first: true });
});

test('unexpected runtime throws preserve a failed record with unavailable total usage', async (t) => {
  const runtime: AgentRuntime = { async execute() { throw new Error('Unexpected provider failure after dispatch'); } };
  const result = await runTaskPackage({ task: publicTasks()[0]!, config: config(), method: 'single', outputDir: temporary(t), runtime });
  assert.equal(result.output.executionStatus, 'failed');
  assert.equal(scoreFrozenAttempt(result.directory).passed, false);
  const usage = readFrozenJson(join(result.directory, 'usage.json')) as Record<string, unknown>;
  assert.equal(usage.usageComplete, false);
  assert.equal(usage.logicalCalls, null);
});
