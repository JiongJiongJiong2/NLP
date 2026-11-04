import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { emptyUsage, parseConfig, readJson, type AgentRuntime } from '../src/index.js';
import { PhaseRuntime } from '../src/strategies/bounty/v2-phases.js';
import { OwnerDecisionSchema, BidDecisionSchema, parseDecision } from '../src/strategies/bounty/v2-protocol.js';
import { parseTaskPackages } from '../evaluation/contracts.js';
import { contentHash } from '../src/services/workspaces.js';
import { runTaskPackage } from '../evaluation/run-suite.js';
import { scoreFrozenCodeAttempt } from '../evaluation/score.js';

const tasks = () => parseTaskPackages(readJson(fileURLToPath(new URL('../evaluation/fixtures/cooperation-dev-v2/tasks.json', import.meta.url))));
const config = () => parseConfig(readJson(fileURLToPath(new URL('../configs/bounty/code-mock.json', import.meta.url))), {});
function temp(t: { after(fn: () => void): void }) {
  const dir = mkdtempSync(join(tmpdir(), 'bounty-v2-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir;
}
async function fixture(t: { after(fn: () => void): void }, scenario = 'help', index = 1, calls = 32) {
  const task = tasks()[index]!; task.limits.logicalCalls = calls;
  const run = await runTaskPackage({ task, config: config(), method: 'bounty-v2', fixture: true, fixtureScenario: scenario, outputDir: temp(t) });
  const diagnostics = JSON.parse(readFileSync(join(run.directory, 'cooperation.json'), 'utf8'));
  const events = readFileSync(join(run.directory, 'events.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line));
  return { ...run, diagnostics, events, grade: await scoreFrozenCodeAttempt(run.directory) };
}

test('v2 accepts only explicit typed decisions; no model-authored identity or valid flag', () => {
  assert.throws(() => parseDecision(OwnerDecisionSchema, '{"action":"request_help","reason":"blocked","helpAssessment":"A peer can independently implement the missing parser"}'), /description/);
  assert.throws(() => parseDecision(OwnerDecisionSchema, '{"action":"finish","reason":"done","agentId":"B"}'), /schema/);
  assert.throws(() => parseDecision(BidDecisionSchema, '{"action":"bid","reason":"can help"}'), /plan/);
  assert.equal(parseDecision(OwnerDecisionSchema, '```json\n{"action":"stop","reason":"No progress","helpAssessment":"No useful next contribution identified"}\n```').action, 'stop');
});

test('v2 real Pi fixture covers request, two voluntary bids, lease, submission, public verification and explicit integration', async (t) => {
  for (const index of [1, 2]) {
    const run = await fixture(t, 'help', index);
    assert.equal(run.grade.passed, true);
    for (const kind of ['member.bounty.posted', 'member.bounty.claimed', 'member.bounty.submitted', 'member.bounty.verified', 'member.bounty.v2.integrated']) assert.ok(run.events.some((event) => event.type === kind), kind);
    assert.equal(run.events.filter((event) => event.type === 'member.bounty.v2.bid_decision').length, 2);
    assert.equal(run.diagnostics.offers.length, 1);
    const manifest = JSON.parse(readFileSync(join(run.directory, 'manifest.json'), 'utf8'));
    assert.deepEqual(manifest.phaseTools.decision, []);
    assert.ok(!manifest.tools.includes('import_artifact'));
    assert.ok(manifest.schedulerOperations.includes('import_artifact'));
    for (const decision of run.diagnostics.decisions) assert.ok(run.diagnostics.decisionEvidence.some((e: { artifactHash: string }) => e.artifactHash === decision.publicHash));
    for (const evidence of run.diagnostics.decisionEvidence) assert.equal(contentHash(evidence.code), evidence.artifactHash);
    assert.ok(run.report!.usage.modelCalls <= 32);
    assert.equal(run.report!.results[0]!.taskId, tasks()[index]!.id);
    assert.equal(run.diagnostics.phases.at(-1).phase, 'final');
    assert.ok(run.diagnostics.phases.every((phase: { elapsedMs: number; modelWaitMs: number; toolMs: number }) => phase.elapsedMs >= 0 && phase.modelWaitMs >= 0 && phase.toolMs >= 0));
  }
});

test('v2 correct control can explicitly finish without help and without helper calls', async (t) => {
  const run = await fixture(t, 'help', 0);
  assert.equal(run.grade.passed, true);
  assert.equal(run.diagnostics.requests, 0);
  assert.deepEqual(run.diagnostics.phases.map((p: { phase: string }) => p.phase), ['decision', 'final']);
  assert.equal(run.report!.usage.modelCalls, 2);
});

test('v2 preserves explicit no-help failure instead of forcing a request', async (t) => {
  const run = await fixture(t, 'no-help');
  assert.equal(run.grade.passed, false);
  assert.equal(run.diagnostics.requests, 0);
  assert.equal(run.diagnostics.stopReason, 'owner_stopped');
});

test('invalid delivery cannot overwrite owner or settle; owner can reject a valid delivery too', async (t) => {
  for (const scenario of ['invalid-help', 'reject']) {
    const run = await fixture(t, scenario);
    assert.equal(run.grade.passed, false);
    assert.ok(!run.events.some((event) => event.type === 'member.bounty.v2.integrated'));
    if (scenario === 'invalid-help') assert.ok(!run.events.some((event) => event.type === 'member.bounty.verified' && event.data.status === 'accepted'));
    else assert.ok(run.events.some((event) => event.type === 'member.bounty.v2.integration_decision' && event.data.action === 'reject'));
  }
});

test('declines, malformed JSON and repeated no-progress are bounded and remain recorded', async (t) => {
  for (const scenario of ['decline', 'malformed', 'loop']) {
    const run = await fixture(t, scenario);
    assert.equal(run.grade.passed, false);
    assert.ok(run.diagnostics.phases.length <= 12);
    assert.ok(run.report!.usage.modelCalls <= 32);
    if (scenario === 'malformed') assert.equal(run.diagnostics.stopReason, 'decision_protocol_error');
    if (scenario === 'loop') assert.equal(run.diagnostics.stopReason, 'no_progress');
    if (scenario === 'decline') assert.ok(run.events.some((event) => event.type === 'member.bounty.v2.unfilled'));
    if (scenario === 'decline') assert.equal(run.diagnostics.offers[0].action, 'decline');
  }
});

test('small total budgets reserve finalization and never create an unserviceable help contract', async (t) => {
  const run = await fixture(t, 'help', 1, 3);
  assert.equal(run.diagnostics.requests, 0);
  assert.equal(run.diagnostics.stopReason, 'help_resources_unavailable');
  assert.ok(run.report!.usage.modelCalls <= 3);
  assert.equal(run.diagnostics.phases.at(-1).phase, 'final');
});

test('phase timeout cancels a cooperative runtime without cancelling the whole episode, retaining usage', async () => {
  const root = new AbortController();
  const fake: AgentRuntime = { async execute(agent, task, context) {
    assert.equal(context.maxModelCalls, 2);
    await new Promise<void>((resolve) => context.signal!.addEventListener('abort', () => resolve(), { once: true }));
    return { taskId: task.id, agentId: agent.id, status: 'failed', answer: '', error: 'Cancelled', elapsedMs: 5, usage: { ...emptyUsage(), modelCalls: 1 } };
  } };
  const runtime = new PhaseRuntime(() => fake);
  runtime.planned.set('phase-test', { phase: 'owner_work', calls: 2, wallMs: 15 });
  const result = await runtime.execute({ id: 'A', systemPrompt: 'test', capabilities: [] }, { id: 'phase-test', prompt: 'test' }, { shared: {}, emit: () => {}, signal: root.signal, maxModelCalls: 32 });
  assert.equal(result.usage.modelCalls, 1);
  assert.match(result.error!, /Phase owner_work timed out/);
  assert.equal(root.signal.aborted, false);
  assert.equal(runtime.records[0]!.phaseTimedOut, true);
});
