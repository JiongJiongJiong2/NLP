import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { parseConfig, readJson } from '../src/index.js';
import { WorkspaceStore, contentHash } from '../src/services/workspaces.js';
import { BountySession } from '../src/strategies/bounty/coordination.js';
import { parseTaskPackages } from '../evaluation/contracts.js';
import { loadCodeProblem } from '../evaluation/adapters/code.js';
import { runTaskPackage, type Method } from '../evaluation/run-suite.js';
import { scoreFrozenCodeAttempt } from '../evaluation/score.js';
import { scoreCode } from '../evaluation/scorers/code.js';
import { referenceRepairs } from '../evaluation/fixtures/scripted-code.js';

const tasks = () => parseTaskPackages(readJson(fileURLToPath(new URL('../evaluation/fixtures/code-v1/tasks.json', import.meta.url))));
const config = () => parseConfig(readJson(fileURLToPath(new URL('../configs/bounty/code-mock.json', import.meta.url))), {});
function temporary(t: { after(fn: () => void): void }) {
  const root = mkdtempSync(join(tmpdir(), 'bounty-code-loop-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('all five code tasks run and independently grade single/fixed/bounty through real Pi tool loops', async (t) => {
  const root = temporary(t);
  for (const task of tasks()) {
    for (const method of ['single', 'fixed', 'bounty'] as Method[]) {
      const run = await runTaskPackage({ task, config: config(), method, outputDir: root, fixture: true });
      assert.equal(run.output.executionStatus, 'completed', `${method}/${task.id}`);
      assert.equal((await scoreFrozenCodeAttempt(run.directory)).passed, true, `${method}/${task.id}`);
      assert.ok(run.report!.usage.modelCalls <= task.limits.logicalCalls);
      const manifest = JSON.parse(readFileSync(join(run.directory, 'manifest.json'), 'utf8'));
      assert.equal(manifest.kind, 'scripted-tool-fixture');
      const events = readFileSync(join(run.directory, 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
      if (method === 'fixed') assert.deepEqual(events.filter((event) => event.type === 'task.started').map((event) => event.agentId), ['A', 'B', 'C', 'A']);
      if (method === 'bounty') {
        assert.deepEqual(events.filter((event) => event.type === 'member.bounty.bid').map((event) => event.agentId), ['B', 'C']);
        assert.equal(events.find((event) => event.type === 'member.bounty.verified').data.status, 'accepted');
        assert.deepEqual(events.find((event) => event.type === 'member.bounty.closed').data.credits, { B: 1 });
      }
    }
  }
});

test('plain mock returns text successfully but its unrepaired artifact fails hidden grading', async (t) => {
  const task = tasks()[0]!;
  const run = await runTaskPackage({ task, config: config(), method: 'single', outputDir: temporary(t) });
  assert.equal(run.report!.status, 'success');
  assert.equal((await scoreFrozenCodeAttempt(run.directory)).passed, false);
});

test('all methods retain code artifacts, consumed calls and failed grades when the root budget is exhausted', async (t) => {
  const task = { ...tasks()[0]!, limits: { logicalCalls: 1, wallTimeMs: 10000 } };
  for (const method of ['single', 'fixed', 'bounty'] as Method[]) {
    const run = await runTaskPackage({ task, config: config(), method, outputDir: temporary(t), fixture: true });
    assert.equal(run.output.executionStatus, 'budget_exhausted');
    assert.equal(run.report!.usage.modelCalls, 1);
    assert.equal((await scoreFrozenCodeAttempt(run.directory)).passed, false);
  }
});

test('public acceptance cannot read hidden answers: an overfitted repair earns public credit but fails final tests', async (t) => {
  const task = tasks()[0]!;
  const problem = loadCodeProblem(task);
  const files = new WorkspaceStore(temporary(t), ['A', 'B', 'C'], problem.seed, problem.publicCases);
  const session = new BountySession('A', ['A', 'B', 'C'], files, () => {});
  const post = session.tools('A', 'owner').find((tool) => tool.name === 'post_bounty')!;
  await post.execute('post', { description: 'repair' });
  session.phase = 'bidding';
  await session.tools('B', 'bid').find((tool) => tool.name === 'bid_bounty')!.execute('bid', { bountyId: 'solve-1', plan: 'fix' });
  session.assign('solve-1', 'B'); session.phase = 'solving';
  const code = 'export function solve(x){return x.length ? ["b","a"] : []}';
  files.write('B', 'candidate.js', code);
  await session.tools('B', 'solve').find((tool) => tool.name === 'submit_bounty')!.execute('submit', { bountyId: 'solve-1' });
  assert.equal(session.ledger.get('solve-1').status, 'submitted');
  await session.verify('solve-1');
  assert.equal(session.ledger.get('solve-1').status, 'accepted');
  const sha256 = contentHash(code); const ref = `sha256:${sha256}`;
  const grade = await scoreCode(task, { taskId: task.id, finalAnswer: '', artifactRefs: [ref], executionStatus: 'completed' }, { code, sha256, ref });
  assert.equal(grade.passed, false);
  await session.close(); await files.close();
});

test('invalid help earns no credit and cannot overwrite the owner candidate; no settlement tool is exposed', async (t) => {
  const problem = loadCodeProblem(tasks()[0]!);
  const files = new WorkspaceStore(temporary(t), ['A', 'B', 'C'], problem.seed, problem.publicCases);
  const session = new BountySession('A', ['A', 'B', 'C'], files, () => {});
  await session.tools('A', 'owner').find((tool) => tool.name === 'post_bounty')!.execute('post', { description: 'repair' });
  session.assign('solve-1', 'B'); session.phase = 'solving';
  files.write('B', 'candidate.js', 'export function solve(){return ["bad"]}');
  await session.tools('B', 'solve').find((tool) => tool.name === 'submit_bounty')!.execute('submit', { bountyId: 'solve-1' });
  await session.verify('solve-1');
  assert.equal(session.ledger.get('solve-1').status, 'rejected');
  assert.deepEqual(session.ledger.credits(), {});
  assert.equal(files.read('A'), problem.seed);
  assert.ok(!session.tools('A', 'owner').some((tool) => /settle|claim|verify/.test(tool.name)));
  files.write('A', 'candidate.js', referenceRepairs[problem.id]!);
  assert.equal((await files.check('A')).passed, true);
  await session.close(); await files.close();
});
