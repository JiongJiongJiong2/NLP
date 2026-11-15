import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { StageContext } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace, type ArtifactFile } from '../src/scenarios/workspace.js';
import { createJiongleHeAdapter } from '../src/strategies/jionglehe/adapter.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';

const roles = ['lead', 'dev', 'qa', 'release'];
const agents = roles.map(id => ({ id, systemPrompt: `Offline fixture role ${id}`, capabilities: [] }));
const orders: WorkOrder[] = roles.map((owner, i) => ({
  owner, id: `task-${owner}`, reviewer: roles[(i + 1) % roles.length]!,
  goal: `Produce the ${owner} note`, acceptance: `A readable ${owner} note is available`,
  dependsOn: i === 0 ? [] : [`task-${roles[i - 1]}`],
}));

interface Memory {
  owner: string; stageId: string; orderId: string; evidence: ArtifactFile[];
  assessment: string; independentQuality: string;
}
type Request = { stageId: string; agent: string } & (
  | { mode: 'plan' }
  | { mode: 'work'; order: WorkOrder; attempt: number; feedback: string; memory: Memory[];
      dependencies: { order: WorkOrder; evidence: ArtifactFile[] }[] }
  | { mode: 'review'; order: WorkOrder; evidence: ArtifactFile[]; summary: string }
  | { mode: 'help'; order: WorkOrder; evidence: ArtifactFile[]; tried: string; question: string }
);
type Reply = object | string | undefined;

// Like the shared runner, each test session has its own artifacts and controller directory.
function session(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'jionglehe-adapter-test-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const sessionDir = join(base, 'session');
  const workspace = new ArtifactWorkspace(join(sessionDir, 'workspace'));
  const calls: Request[] = [];
  const questions: string[] = [];
  const context = (stageId: string, respond?: (r: Request) => Reply, signal?: AbortSignal): StageContext => ({
    stage: { id: stageId, title: stageId, prompt: `Offline stage ${stageId}` },
    workspace, agents, history: [], signal,
    async askHuman(question) { questions.push(question); return 'Use the archived release.'; },
    async execute(agent, prompt) {
      const encoded = /\nJIONGLEHE_REQUEST\n([^\n]+)\nEND_JIONGLEHE_REQUEST\n/u.exec(prompt);
      assert.ok(encoded, 'member protocol request is present');
      const r: Request = { ...JSON.parse(encoded[1]!), agent };
      calls.push(r);
      let reply = respond?.(r);
      if (reply === undefined) {
        switch (r.mode) {
          case 'plan':
            // The input order is deliberately different from the dependency order.
            reply = { summary: 'Fixture workflow', orders: [...orders].reverse() };
            break;
          case 'work': {
            const path = `${stageId}/${r.agent}-v${r.attempt}.txt`;
            workspace.write(path, `Fixture evidence for ${r.order.goal}, attempt ${r.attempt}`);
            reply = { action: 'done', summary: r.order.goal, evidence: [path], lesson: `Fixture lesson for ${r.agent}` };
            break;
          }
          case 'help': reply = { advice: 'Check the event-time column.' }; break;
          case 'review': reply = { verdict: 'accept', reason: `Checked ${r.evidence[0]!.path}` }; break;
        }
      }
      return {
        taskId: `call-${calls.length}`, agentId: agent, status: 'success',
        answer: typeof reply === 'string' ? reply : JSON.stringify(reply),
        elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 },
      };
    },
  });
  const board = (stageId: string): { state: string; independentQuality: string } =>
    JSON.parse(readFileSync(join(sessionDir, 'jionglehe', stageId, 'board.json'), 'utf8'));
  return { workspace, calls, questions, context, board };
}

test('the owner delegates one evidence-backed question, resumes with advice, and hands accepted versions to dependents', async t => {
  const s = session(t);
  const probe = 'tried/source.txt';
  s.workspace.write(probe, 'Observed event time 12:03');
  const result = await createJiongleHeAdapter().runStage(s.context('stage1', r => {
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) {
      return { action: 'help', to: 'qa', summary: 'Tried the current export', question: 'Which timestamp applies?', evidence: [probe] };
    }
    if (r.mode === 'help') {
      assert.equal(r.agent, 'qa');
      assert.equal(r.order.owner, 'lead');
      assert.equal(r.question, 'Which timestamp applies?');
      assert.equal(r.tried, 'Tried the current export');
      assert.deepEqual(r.evidence, s.workspace.list());
    }
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 2) {
      assert.equal(r.order.goal, orders[0]!.goal);
      const reply = JSON.parse(r.feedback);
      assert.equal(reply.from, 'qa');
      assert.equal(reply.question, 'Which timestamp applies?');
      assert.equal(reply.tried, 'Tried the current export');
      assert.deepEqual(reply.evidence, s.workspace.list());
      assert.equal(reply.advice, 'Check the event-time column.');
    }
    if (r.mode === 'work' && r.agent === 'dev') {
      assert.deepEqual(r.dependencies.map(d => d.order.owner), ['lead']);
      assert.equal(r.dependencies[0]!.evidence[0]!.path, 'stage1/lead-v2.txt');
    }
    return undefined;
  }));
  assert.deepEqual(s.calls.slice(0, 6).map(r => [r.agent, r.mode]),
    [['lead', 'plan'], ['lead', 'work'], ['qa', 'help'], ['lead', 'work'], ['dev', 'review'], ['dev', 'work']]);
  for (const f of s.workspace.list().filter(f => f.path.startsWith('stage1/'))) {
    assert.ok(result.answer.includes(f.path) && result.answer.includes(f.sha256));
  }
  assert.equal(s.board('stage1').independentQuality, 'pending');
});

test('a human supplies the missing decision to the original owner, and another request respects the limit', async t => {
  for (const repeat of [false, true]) {
    const s = session(t);
    const outcome = createJiongleHeAdapter({ maxHumanRequests: 1 }).runStage(s.context('one', r => {
      if (r.mode === 'work' && r.agent === 'lead') {
        if (r.attempt > 1) assert.match(r.feedback, /Use the archived release/);
        if (r.attempt === 1 || repeat) {
          return { action: 'human', summary: 'Two releases exist', question: 'Which release?', evidence: [] };
        }
      }
      return undefined;
    }));
    if (repeat) await assert.rejects(outcome, /Human request limit/);
    else await outcome;
    assert.equal(s.questions.length, 1);
    assert.match(s.questions[0]!, /task-lead.*owner lead/s);
    assert.match(s.questions[0]!, /Two releases exist.*Which release\?/s);
  }
});

test('a revision returns to the owner and only the accepted version enters the handoff', async t => {
  const s = session(t);
  const { answer } = await createJiongleHeAdapter().runStage(s.context('one', r => {
    if (r.mode === 'review' && r.order.owner === 'lead' && r.evidence[0]!.path.endsWith('v1.txt')) {
      assert.equal(r.agent, 'dev');
      return { verdict: 'revise', reason: 'Include the release timestamp' };
    }
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 2) assert.match(r.feedback, /release timestamp/);
    return undefined;
  }));
  const reviews = s.calls.filter(r => r.mode === 'review' && r.order.owner === 'lead');
  assert.equal(reviews.length, 2);
  assert.ok(answer.includes('one/lead-v2.txt') && !answer.includes('one/lead-v1.txt'));
});

test('missing evidence cannot be sent for peer acceptance', async t => {
  const s = session(t);
  await assert.rejects(createJiongleHeAdapter().runStage(s.context('one', r =>
    r.mode === 'work' ? { action: 'done', summary: 'claims completion', evidence: ['absent.txt'] } : undefined
  )), /existing canonical workspace file/);
  assert.ok(!s.calls.some(r => r.mode === 'review'));
  assert.equal(s.board('one').state, 'failed');
});

test('file changes during review and changes to accepted evidence invalidate the stage', async t => {
  for (const when of ['during-review', 'after-accept']) {
    const s = session(t);
    const outcome = createJiongleHeAdapter().runStage(s.context('one', r => {
      if ((when === 'during-review' && r.mode === 'review' && r.order.owner === 'lead') ||
          (when === 'after-accept' && r.mode === 'work' && r.agent === 'dev')) {
        s.workspace.write('one/lead-v1.txt', 'Overwritten after producing the candidate.');
      }
      return undefined;
    }));
    await assert.rejects(outcome, when === 'during-review' ? /changed during peer review/ : /accepted evidence changed/);
    assert.equal(s.board('one').state, 'failed');
    assert.ok(!s.calls.some(r => r.mode === 'work' && r.agent === 'release'));
  }
});

test('self-help, repeated peer requests and repeated unfinished work stop at the corresponding bound', async t => {
  for (const strategy of ['self-help', 'repeated-help', 'continue']) {
    const s = session(t);
    const adapter = createJiongleHeAdapter({ maxWorkTurns: 3, maxHelpRequests: 1 });
    const outcome = adapter.runStage(s.context('one', r => {
      if (r.mode !== 'work') return undefined;
      return strategy === 'continue'
        ? { action: 'continue', summary: 'Collecting a trace', evidence: [] }
        : { action: 'help', to: strategy === 'self-help' ? r.agent : 'qa', summary: 'Blocked', question: 'Which file?', evidence: [] };
    }));
    await assert.rejects(outcome, strategy === 'self-help' ? /itself/ : strategy === 'continue' ? /Work turn limit/ : /help limit/);
    assert.equal(s.calls.filter(r => r.mode === 'work').length, strategy === 'continue' ? 3 : strategy === 'self-help' ? 1 : 2);
    assert.equal(s.calls.filter(r => r.mode === 'help').length, strategy === 'repeated-help' ? 1 : 0);
  }
});

test('an owner with no turns left cannot spend a human or peer request', async t => {
  for (const action of ['help', 'human']) {
    const s = session(t);
    const outcome = createJiongleHeAdapter({ maxWorkTurns: 1 }).runStage(s.context('one', r =>
      r.mode === 'work' ? {
        action, summary: 'Missing field', evidence: [], question: 'Which field?',
        ...(action === 'help' ? { to: 'dev' } : {}),
      } : undefined));
    await assert.rejects(outcome, /Work turn limit/);
    assert.equal(s.questions.length, 0);
    assert.deepEqual(s.calls.map(r => r.mode), ['plan', 'work']);
  }
});

test('unusable structured replies get one budgeted repair, but runtime failures are never treated as schema errors', async t => {
  for (const failure of ['repair-once', 'invalid-twice', 'runtime-failed', 'budget']) {
    const s = session(t);
    let executions = 0;
    const ctx = s.context('one', r =>
      r.mode === 'plan' && (failure === 'invalid-twice' || (failure === 'repair-once' && executions === 1))
        ? 'not JSON' : undefined);
    const execute = ctx.execute;
    ctx.execute = async (agent, prompt) => {
      executions++;
      if (failure === 'budget') throw new Error('Session budget exhausted');
      const result = await execute(agent, prompt);
      return failure === 'runtime-failed' ? { ...result, status: 'failed', error: 'Transport failure' } : result;
    };
    const outcome = createJiongleHeAdapter().runStage(ctx);
    if (failure === 'repair-once') {
      await outcome;
      assert.equal(s.calls.filter(r => r.mode === 'plan').length, 2);
    } else {
      await assert.rejects(outcome, failure === 'invalid-twice' ? /valid JSON/ : failure === 'budget' ? /budget/ : /execution failed/);
      assert.equal(executions, failure === 'invalid-twice' ? 2 : 1);
      assert.equal(s.board('one').state, 'failed');
    }
  }
});

test('cancellation stops a stage, including when the terminal peer decision arrives after abort', async t => {
  for (const when of ['before-plan', 'last-review']) {
    const s = session(t);
    const controller = new AbortController();
    if (when === 'before-plan') controller.abort();
    const adapter = createJiongleHeAdapter();
    await assert.rejects(adapter.runStage(s.context('cancelled', r => {
      if (r.mode === 'review' && r.order.owner === 'release') controller.abort();
      return undefined;
    }, controller.signal)), /abort|cancel/i);
    if (when === 'before-plan') assert.equal(s.calls.length, 0);
    await adapter.runStage(s.context('next', r => {
      if (r.mode === 'work') assert.deepEqual(r.memory, []);
      return undefined;
    }));
  }
});

test('memory is injected only into matching owners, excludes failed stages and stale evidence, and stops at the session boundary', async t => {
  const s = session(t);
  const adapter = createJiongleHeAdapter();
  await adapter.runStage(s.context('first'));
  await assert.rejects(adapter.runStage(s.context('partial', r =>
    r.mode === 'work' && r.agent === 'dev'
      ? { action: 'done', summary: 'Missing after prior order accepted', evidence: ['missing.txt'] } : undefined
  )), /existing canonical workspace file/);
  s.workspace.write('first/qa-v1.txt', 'Evidence changed since previous acceptance.');
  await adapter.runStage(s.context('third', r => {
    if (r.mode === 'work') {
      assert.deepEqual(r.memory.map(m => [m.stageId, m.owner, m.assessment, m.independentQuality]),
        r.agent === 'qa' ? [] : [['first', r.agent, 'peer-accepted', 'pending']]);
    }
    return undefined;
  }));
  const other = session(t);
  await assert.rejects(adapter.runStage(other.context('different')), /fresh member adapter/);
  assert.equal(other.calls.length, 0);
});

test('the no-memory option leaves a second stage without past episode injection', async t => {
  const s = session(t);
  const adapter = createJiongleHeAdapter({ useMemory: false });
  await adapter.runStage(s.context('first'));
  await adapter.runStage(s.context('second', r => {
    if (r.mode === 'work') assert.deepEqual(r.memory, []);
    return undefined;
  }));
  assert.equal(s.calls.filter(r => r.stageId === 'second' && r.mode === 'work').length, roles.length);
});

test('the same order drops stale evidence before a work retry or a format repair', async t => {
  const s = session(t);
  const adapter = createJiongleHeAdapter();
  await adapter.runStage(s.context('first'));
  const seen = { lead: [] as number[], dev: [] as number[] };
  await adapter.runStage(s.context('second', r => {
    if (r.mode !== 'work' || (r.agent !== 'lead' && r.agent !== 'dev')) return undefined;
    const attempts = seen[r.agent];
    attempts.push(r.attempt);
    if (attempts.length === 1) {
      const path = `first/${r.agent}-v1.txt`;
      assert.deepEqual(r.memory.map(m => m.evidence[0]!.path), [path]);
      s.workspace.write(path, 'Superseded while preparing the next stage.');
      return r.agent === 'lead'
        ? { action: 'continue', summary: 'Updated the old note; verify current inputs', evidence: [] }
        : 'incomplete JSON after updating the artifact';
    }
    assert.deepEqual(r.memory, []);
    return undefined;
  }));
  assert.deepEqual(seen, { lead: [1, 2], dev: [1, 1] });
});
