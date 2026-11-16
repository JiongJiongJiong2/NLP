import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import test, { type TestContext } from 'node:test';
import { emptyUsage } from '../src/core/contracts.js';
import type { ExecutionView, StageContext } from '../src/scenarios/contracts.js';
import { ArtifactWorkspace, type ArtifactFile } from '../src/scenarios/workspace.js';
import { createJiongleHeV2Adapter } from '../src/strategies/jionglehe/v2/adapter.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';

const roles = ['lead', 'dev', 'qa', 'release'];
const agents = roles.map(id => ({ id, systemPrompt: `Offline ${id}`, capabilities: [] }));
const orders: WorkOrder[] = roles.map((owner, i) => ({ id: `task-${owner}`, owner,
  reviewer: roles[(i + 1) % roles.length]!, goal: `Produce the ${owner} booking note`,
  acceptance: 'Booking boundary evidence is available', dependsOn: i ? [`task-${roles[i - 1]}`] : [] }));
interface Episode { stageId: string; order: WorkOrder; evidence: ArtifactFile[] }
interface Request {
  mode: 'plan' | 'replan' | 'work' | 'review' | 'help'; agent: string; stageId: string;
  order: WorkOrder; attempt: number; feedback: string; memory: Episode[]; evidence: ArtifactFile[];
  dependencies: Episode[]; assistance: { helper: string }[]; accepted: Episode[]; pending: WorkOrder[];
  allocatedArtifacts: ArtifactFile[]; routing: { agentId: string; samples: number }[];
  flags: Record<string, boolean>; view?: ExecutionView; prompt: string;
  repairContext?: { validationError: string; previousReply: string };
}
type Reply = object | string | undefined;
function session(t: TestContext) {
  const base = mkdtempSync(join(tmpdir(), 'jionglehe-v2-test-'));
  t.after(() => { assert.equal(dirname(base), resolve(tmpdir())); rmSync(base, { recursive: true, force: true }); });
  const workspace = new ArtifactWorkspace(join(base, 'workspace'));
  const calls: Request[] = [];
  const context = (stageId: string, respond?: (r: Request) => Reply): StageContext => ({
    stage: { id: stageId, title: stageId, prompt: `Offline stage ${stageId}` }, workspace, agents,
    history: [{ sequence: 1, stageId: 'prior', role: 'agent', text: 'FULL_HISTORY_SENTINEL' }],
    async askHuman() { return 'Use the archived version'; },
    async execute(agent, prompt, view) {
      const encoded = /\nJIONGLEHE_V2_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V2_REQUEST\n/u.exec(prompt);
      assert.ok(encoded, 'single-line JSON request is present');
      const r: Request = { ...JSON.parse(encoded[1]!), agent, prompt, view: view && structuredClone(view) };
      calls.push(r);
      let reply = respond?.(r);
      if (reply === undefined) {
        if (r.mode === 'plan') reply = { summary: 'Offline dependency workflow', orders: [...orders].reverse() };
        if (r.mode === 'replan') reply = { summary: 'Keep current pending work', orders: r.pending };
        if (r.mode === 'help') reply = { advice: 'Verify the booking boundary' };
        if (r.mode === 'review') reply = { verdict: 'accept', reason: 'Inspected the exact candidate' };
        if (r.mode === 'work') {
          const path = `${stageId}/${r.order.id}-v${r.attempt}.txt`;
          workspace.write(path, `Evidence: ${r.order.goal}, attempt ${r.attempt}`);
          reply = { action: 'done', summary: r.order.goal, evidence: [path], lesson: 'Check the booking boundary' };
        }
      }
      return { taskId: `call-${calls.length}`, agentId: agent, status: 'success',
        answer: typeof reply === 'string' ? reply : JSON.stringify(reply), elapsedMs: 0,
        usage: { ...emptyUsage(), modelCalls: 1 } };
    },
  });
  const board = (stage: string): { state: string; accepted: Episode[]; candidates: object[]; revisions: object[]; independentQuality: string } =>
    JSON.parse(readFileSync(join(base, 'jionglehe-v2', stage, 'board.json'), 'utf8'));
  return { workspace, calls, context, board };
}
const replan = { action: 'replan', summary: 'A new prerequisite was found', reason: 'Booking checks require preparation', evidence: [] };
const help = (to: string) => ({ action: 'help', to, summary: 'Need a booking boundary check', question: 'Which booking boundary?', evidence: [] });
const assessment = (helper: string) => ({ helper, outcome: 'useful', reason: 'The advice resolved the booking boundary' });
const accepted = (helpers: string[]) => ({ verdict: 'accept', reason: 'Exact candidate checked', helpAssessments: helpers.map(assessment) });

test('v2 replaces unfinished work, inserts dependencies and reassigns owners while retaining accepted work', async t => {
  const s = session(t);
  await createJiongleHeV2Adapter().runStage(s.context('replanned', r => {
    if (r.mode === 'work' && r.order.id === 'task-dev' && r.attempt === 1) return replan;
    if (r.mode === 'replan') {
      assert.deepEqual(r.accepted.map(a => a.order.id), ['task-lead']);
      const prerequisite = { ...orders[1]!, id: 'prerequisite', reviewer: 'release', dependsOn: ['task-lead'] };
      const reassigned = { ...orders[1]!, owner: 'qa', reviewer: 'release', dependsOn: ['prerequisite'] };
      return { summary: 'Prepare before implementation', orders: [orders[3], orders[2], reassigned, prerequisite] };
    }
    if (r.mode === 'work' && r.order.id === 'task-dev' && r.attempt === 2) {
      assert.equal(r.agent, 'qa');
      assert.deepEqual(r.dependencies.map(d => d.order.id), ['prerequisite']);
    }
    return undefined;
  }));
  assert.deepEqual(s.calls.filter(r => r.mode === 'work').map(r => r.order.id),
    ['task-lead', 'task-dev', 'prerequisite', 'task-dev', 'task-qa', 'task-release']);
  assert.deepEqual(s.board('replanned').accepted[0]!.order, orders[0]);
  assert.equal(s.board('replanned').accepted.length, 5);
  assert.equal(s.board('replanned').revisions.length, 2);
});

test('the replan coordinator cannot edit accepted work and gets only one format repair', async t => {
  const s = session(t);
  await assert.rejects(createJiongleHeV2Adapter().runStage(s.context('invalid', r => {
    if (r.mode === 'work' && r.agent === 'dev') return replan;
    if (r.mode === 'replan') return { summary: 'Rewrite accepted work', orders: [{ ...orders[0]!, goal: 'Altered' }, ...r.pending] };
    return undefined;
  })), /Accepted work orders cannot be replaced/);
  assert.equal(s.calls.filter(r => r.mode === 'replan').length, 2);
  assert.equal(s.calls.filter(r => r.mode === 'work' && r.agent === 'lead').length, 1);
  assert.deepEqual(s.board('invalid').accepted[0]!.order, orders[0]);
  assert.equal(s.board('invalid').state, 'failed');
});

test('disabling dynamic planning consumes owner turns without calling a replan coordinator', async t => {
  const s = session(t);
  await createJiongleHeV2Adapter({ dynamicPlan: false }).runStage(s.context('fixed', r => {
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return replan;
    if (r.mode === 'work' && r.agent === 'lead') assert.match(r.feedback, /disabled/);
    return undefined;
  }));
  assert.equal(s.calls.filter(r => r.mode === 'replan').length, 0);
  assert.equal(s.board('fixed').revisions.length, 1);
});

test('replanning, owner turns, stage turns and context discovery remain bounded', async t => {
  for (const kind of ['replan', 'continue', 'context', 'stage']) {
    const s = session(t);
    const result = createJiongleHeV2Adapter({ maxReplans: 1, maxWorkTurns: kind === 'continue' ? 2 : 6 }).runStage(s.context(kind, r => {
      if (r.mode === 'plan' && kind === 'stage') return { summary: 'Eight bounded tasks', orders: [...orders,
        ...orders.map(o => ({ ...o, id: `extra-${o.id}`, dependsOn: ['task-release'] }))] };
      if (r.mode !== 'work') return undefined;
      if (kind === 'replan') return replan;
      if (kind === 'context') return { action: 'context', summary: 'Find the missing input', query: 'booking', evidence: [] };
      if (kind === 'continue' || r.attempt < 6) return { action: 'continue', summary: 'Gathering evidence', evidence: [] };
      return undefined;
    }));
    await assert.rejects(result, kind === 'replan' ? /Replan limit/ : kind === 'context' ? /Context request limit/ : /turn/i);
    assert.equal(s.calls.filter(r => r.mode === 'work').length, kind === 'stage' ? 40 : kind === 'context' ? 3 : 2);
    if (kind === 'replan') assert.equal(s.calls.filter(r => r.mode === 'replan').length, 1);
  }
});

test('scoped calls allocate dependency, candidate and previous owner files and discover missing inputs', async t => {
  const s = session(t);
  for (let i = 0; i < 8; i++) s.workspace.write(`materials/a-${i}.txt`, 'Unrelated material');
  s.workspace.write('materials/z-input.txt', 'quartzneedle authoritative timezone');
  await createJiongleHeV2Adapter().runStage(s.context('scoped', r => {
    assert.ok(r.view);
    assert.deepEqual(r.view.historySequences, []);
    assert.deepEqual(r.view.sharedTaskIds, []);
    assert.equal(r.view.maxReadChars, 4000);
    assert.deepEqual(r.allocatedArtifacts.map(f => f.path), r.view.artifactPaths);
    assert.ok(!r.prompt.includes('FULL_HISTORY_SENTINEL'));
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) {
      assert.ok(!r.view.artifactPaths.includes('materials/z-input.txt'));
      s.workspace.write('scratch/lead.txt', 'Unfinished owner observation');
      return { action: 'context', summary: 'Need the timezone source', query: 'quartzneedle', evidence: ['scratch/lead.txt'] };
    }
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 2) {
      assert.ok(r.view.artifactPaths.includes('materials/z-input.txt'));
      assert.ok(r.view.artifactPaths.includes('scratch/lead.txt'));
    }
    if (r.mode === 'work') for (const d of r.dependencies) for (const f of d.evidence) assert.ok(r.view.artifactPaths.includes(f.path));
    if (r.mode === 'review') for (const f of r.evidence) assert.ok(r.view.artifactPaths.includes(f.path));
    return undefined;
  }));
  assert.equal(s.board('scoped').state, 'peer-accepted');
  assert.equal(s.board('scoped').independentQuality, 'pending');
});

test('all-off comparisons omit ExecutionView and carry no owner memory or learned route scores', async t => {
  const s = session(t);
  const adapter = createJiongleHeV2Adapter({ dynamicPlan: false, scopedContext: false, cooperationRouting: false, useMemory: false });
  for (const stage of ['first', 'second']) await adapter.runStage(s.context(stage, r => {
    assert.equal(r.view, undefined);
    assert.ok(Object.values(r.flags).every(value => value === false));
    if (r.mode === 'work') { assert.deepEqual(r.memory, []); assert.ok(r.routing.every(route => route.samples === 0)); }
    return undefined;
  }));
});

test('accepted useful help changes next-stage automatic routing only with cooperation routing enabled', async t => {
  for (const enabled of [true, false]) {
    const s = session(t); const adapter = createJiongleHeV2Adapter({ cooperationRouting: enabled });
    await adapter.runStage(s.context('trained', r => {
      if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('release');
      if (r.mode === 'review' && r.order.owner === 'lead') return accepted(['release']);
      return undefined;
    }));
    assert.equal(s.board('trained').candidates.length, 1);
    await adapter.runStage(s.context('routed', r => {
      if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('auto');
      if (r.mode === 'help') assert.equal(r.agent, enabled ? 'release' : 'qa');
      return undefined;
    }));
    assert.equal(s.calls.filter(r => r.stageId === 'routed' && r.mode === 'help').length, 1);
  }
});

test('rejected, unassessed, reviewer-self and unused help never become accepted cooperation experience', async t => {
  for (const kind of ['rejected', 'unassessed', 'reviewer-self', 'unused']) {
    const s = session(t); const adapter = createJiongleHeV2Adapter();
    const training = adapter.runStage(s.context('training', r => {
      if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1 && kind !== 'unused') return help(kind === 'reviewer-self' ? 'dev' : 'release');
      if (r.mode === 'review' && r.order.owner === 'lead') {
        if (kind === 'reviewer-self') return accepted(['dev']);
        if (kind === 'unused') return accepted(['release']);
        if (kind === 'rejected' && r.attempt === 2) return { ...accepted(['release']), verdict: 'revise' };
      }
      return undefined;
    }));
    if (kind === 'reviewer-self' || kind === 'unused') await assert.rejects(training, /unused help or its own advice/);
    else await training;
    assert.deepEqual(s.board('training').candidates, []);
    await adapter.runStage(s.context('next', r => {
      if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('auto');
      if (r.mode === 'help') assert.equal(r.agent, 'qa');
      return undefined;
    }));
  }
});

test('failed stages roll back cooperation and owner memory and adapters reject a different session', async t => {
  const s = session(t); const adapter = createJiongleHeV2Adapter();
  await assert.rejects(adapter.runStage(s.context('failed', r => {
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('release');
    if (r.mode === 'review' && r.order.owner === 'lead') return accepted(['release']);
    if (r.mode === 'work' && r.agent === 'dev') return { action: 'done', summary: 'Missing evidence', evidence: ['absent.txt'] };
    return undefined;
  })), /existing canonical file/);
  assert.equal(s.board('failed').candidates.length, 1);
  await adapter.runStage(s.context('after', r => {
    if (r.mode === 'work') assert.deepEqual(r.memory, []);
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('auto');
    if (r.mode === 'help') assert.equal(r.agent, 'qa');
    return undefined;
  }));
  const other = session(t);
  await assert.rejects(adapter.runStage(other.context('different')), /fresh v2 adapter/);
  assert.equal(other.calls.length, 0);
  await createJiongleHeV2Adapter().runStage(other.context('fresh'));
});

test('changed evidence invalidates past routing experience and owner memory before the next stage', async t => {
  const s = session(t); const adapter = createJiongleHeV2Adapter();
  await adapter.runStage(s.context('trained', r => {
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) return help('release');
    if (r.mode === 'review' && r.order.owner === 'lead') return accepted(['release']);
    return undefined;
  }));
  s.workspace.write('trained/task-lead-v2.txt', 'Superseded after the stage');
  await adapter.runStage(s.context('stale', r => {
    if (r.mode === 'work' && r.agent === 'lead' && r.attempt === 1) {
      assert.deepEqual(r.memory, []);
      assert.ok(r.routing.every(route => route.samples === 0));
      return help('auto');
    }
    if (r.mode === 'help') assert.equal(r.agent, 'qa');
    return undefined;
  }));
});

test('format repairs carry the actual validation error and previous reply into the same role only', async t => {
  const s = session(t);
  const badPlan = JSON.stringify({ summary: 'Missing coordinator ownership', orders: orders.map(o => ({ ...o, owner: 'release', reviewer: 'qa' })) });
  const badWork = JSON.stringify({ action: 'done', summary: 'Evidence omitted', evidence: [] });
  await createJiongleHeV2Adapter().runStage(s.context('repair', r => {
    if (r.mode === 'plan') {
      if (!r.repairContext) return badPlan;
      assert.equal(r.agent, 'lead');
      assert.equal(r.repairContext.previousReply, badPlan);
      assert.match(r.repairContext.validationError, /Each role must own/);
    } else if (r.mode === 'work' && r.agent === 'lead') {
      if (!r.repairContext) return badWork;
      assert.equal(r.repairContext.previousReply, badWork);
      assert.match(r.repairContext.validationError, /at least one evidence path/);
    } else assert.equal(r.repairContext, undefined);
    return undefined;
  }));
  assert.equal(s.calls.filter(r => r.repairContext).length, 2);
  assert.equal(s.board('repair').accepted.length, 4);
});
