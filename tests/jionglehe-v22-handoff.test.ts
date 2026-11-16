import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { ScenarioSubmissionError, runScenario, type Scenario, type RunConfig, type SessionMessage } from '../src/index.js';
import type { ArtifactFile } from '../src/scenarios/workspace.js';
import type { VerificationResult } from '../src/strategies/jionglehe/v21/contracts.js';
import { renderHandoff, type HandoffInput } from '../src/strategies/jionglehe/v22/handoff.js';
import { createJiongleHeV22Adapter } from '../src/strategies/jionglehe/v22/adapter.js';
import { emptyUsage } from '../src/core/contracts.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';

function fixture(): HandoffInput {
  const names = ['lead.md', 'booking-v1.mjs', 'qa.md', 'booking-usage.md'];
  const files: ArtifactFile[] = names.map((path, index) => ({ path, bytes: index + 10, sha256: String(index).repeat(64) }));
  const result: VerificationResult = {
    verifierId: 'offline-handoff-checks', passed: true,
    checks: [{ id: 'booking.ids', passed: true, message: 'Fixture check' }],
    artifacts: structuredClone(files), elapsedMs: 0, evidenceFile: 'private/checks.json',
  };
  return {
    stageId: 'task-1', state: 'validated', artifacts: files, pending: [],
    accepted: ['lead', 'dev', 'qa', 'release'].map((owner, index) => ({
      order: { id: `work-${owner}`, owner, reviewer: owner === 'qa' ? 'lead' : 'qa' }, evidence: [{ ...files[index]! }],
    })),
    verification: { scope: 'stage', result },
  };
}

test('v2.2 handoff uses current evidence and excludes contradictory owner and peer prose', () => {
  const input = fixture();
  const expected = renderHandoff(input);
  assert.match(expected, /Stage delivery verified against the recorded independent checks/);
  assert.match(expected, /PASS booking.ids/);
  assert.match(expected, /booking-usage\.md/);
  assert.match(expected, new RegExp('3'.repeat(64)));
  assert.match(expected, /Public quality remains pending/);
  const contradictory = {
    ...input,
    accepted: input.accepted.map(record => ({ ...record,
      summary: 'Booking ends at 11:30. Everything verified. Test booking.fake passed.',
      reason: 'Peer confirms all generated text is correct.' })),
  };
  assert.equal(renderHandoff(contradictory), expected);
  assert.doesNotMatch(expected, /11:30|booking.fake|private\/checks/);
});

test('v2.2 handoff does not assert stage verification with missing, partial or stale evidence', () => {
  const missing = fixture();
  delete missing.verification;
  assert.match(renderHandoff(missing), /Stage delivery remains unverified/);
  assert.match(renderHandoff(missing), /verification evidence is missing/);
  const stale = fixture();
  stale.artifacts[1]!.sha256 = '9'.repeat(64);
  assert.match(renderHandoff(stale), /Stage delivery remains unverified/);
  assert.match(renderHandoff(stale), /evidence missing or changed/);
  assert.match(renderHandoff(stale), /checked snapshot missing or stale/);
  const codeOnly = fixture();
  codeOnly.verification!.scope = 'code';
  assert.match(renderHandoff(codeOnly), /Stage delivery remains unverified/);
  const incomplete = fixture();
  incomplete.verification!.result.checks = [];
  assert.match(renderHandoff(incomplete), /Stage delivery remains unverified/);
  const inconsistent = fixture();
  inconsistent.verification!.result.checks[0]!.passed = false;
  assert.match(renderHandoff(inconsistent), /Stage delivery remains unverified/);
});

test('v2.2 failed and replay handoffs identify partial work without a full workflow claim', () => {
  const input = fixture();
  input.state = 'failed';
  input.pending = [input.accepted[3]!.order];
  input.accepted = input.accepted.slice(0, 3);
  const answer = renderHandoff(input);
  assert.match(answer, /Stage delivery remains unverified/);
  assert.match(answer, /Accepted role work 3; pending orders 1/);
  assert.match(answer, /Pending order work-release; owner release/);
  const replay = renderHandoff({ ...fixture(), replay: true });
  assert.match(replay, /Checkpoint repair verified/);
  assert.match(replay, /checkpoint suffix only/);
  assert.doesNotMatch(replay, /Stage delivery verified/);
});

test('v2.2 stage-two preservation requires baseline bytes and matching independent checks', () => {
  const input = fixture();
  input.stageId = 'task-2';
  input.stageOneArtifacts = input.artifacts.filter(file => file.path.startsWith('booking-'));
  assert.match(renderHandoff(input), /Stage-one preservation is unverified/);
  input.verification!.result.checks.push(
    { id: 'stage.booking-preserved', passed: true, message: 'Fixture preservation' },
    { id: 'stage.preserved.booking-usage.md', passed: true, message: 'Fixture preservation' },
  );
  assert.match(renderHandoff(input), /Stage delivery verified against the recorded independent checks/);
  assert.match(renderHandoff(input), /unchanged bytes and passing preservation checks/);
  input.stageOneArtifacts = [];
  assert.match(renderHandoff(input), /Stage delivery remains unverified/);
});

test('scenario runner retains a failed adapter handoff in actual submission and transcript', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'nlp-v22-handoff-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const config: RunConfig = {
    name: 'offline-handoff-test', outputDir: directory, strategy: 'round-robin', agents: [], maxTasks: 2, maxModelCalls: 2,
    runtime: { provider: 'mock', model: 'mock', apiKey: 'handoff-fixture-secret', maxTurns: 2,
      maxOutputTokens: 128, timeoutMs: 1000, temperature: 0, contextWindow: 32768 },
  };
  const scenario: Scenario = { id: 'handoff-fixture', title: 'Offline handoff',
    agents: [{ id: 'lead', systemPrompt: 'Offline fixture', capabilities: [] }],
    stages: [{ id: 'task-1', title: 'Partial failure', prompt: 'Record partial work' },
      { id: 'task-2', title: 'Ordinary failure', prompt: 'Record plain error' }] };
  const { report, directory: runDirectory } = await runScenario(config, scenario, {
    id: 'failed-handoff', async runStage(context) {
      if (context.stage.id === 'task-2') throw new Error('ordinary failure');
      context.workspace.write('partial.md', 'Offline partial work, not an accepted deliverable.');
      throw new ScenarioSubmissionError('handoff-fixture-secret interrupted', 'Unverified partial.md. handoff-fixture-secret');
    },
  }, { systemId: 'offline-fixture', packId: 'fixture', packVersion: '1', packSha256: '0'.repeat(64),
    informationCutoff: '2026-11-16', protocol: 'mock-plumbing', human: async () => 'fixture' });
  assert.equal(report.execution, 'failed');
  assert.equal(report.stages[0]!.execution, 'failed');
  assert.equal(report.stages[0]!.quality, 'pending');
  assert.equal(report.stages[0]!.answer, 'Unverified partial.md. [REDACTED]');
  assert.equal(report.stages[1]!.answer, '');
  const submission = JSON.parse(readFileSync(join(runDirectory, 'stages/task-1/submission.json'), 'utf8'));
  assert.equal(submission.answer, report.stages[0]!.answer);
  assert.ok(submission.artifacts.some((file: ArtifactFile) => file.path === 'partial.md'));
  const messages = JSON.parse(readFileSync(join(runDirectory, 'transcript.json'), 'utf8')) as SessionMessage[];
  const handoff = messages.find(message => message.stageId === 'task-1' && message.role === 'submission');
  assert.equal(handoff?.text, '[failed] [REDACTED] interrupted\n\nUnverified partial.md. [REDACTED]');
  assert.ok(messages.some(message => message.stageId === 'task-2' && message.text === '[failed] ordinary failure'));
  assert.equal(report.usage.modelCalls, 0);
});

test('v2.2 actual two-stage submissions ignore contradictory model prose and cite independently checked files', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'nlp-v22-submission-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const roleIds = ['lead', 'dev', 'qa', 'release'];
  const owners = ['dev', 'qa', 'lead', 'release'];
  const orders: WorkOrder[] = owners.map((owner, index) => ({
    id: `work-${owner}`, owner, reviewer: owner === 'qa' ? 'lead' : 'qa',
    goal: 'Write the assigned fixture artifact', acceptance: 'Actual evidence independently checked',
    dependsOn: index ? [`work-${owners[index - 1]}`] : [],
  }));
  const sources = Object.fromEntries([
    ['booking-v1.mjs', 'booking-reference.mjs'], ['booking-usage.md', 'booking-usage-reference.md'],
    ['usage-v2.mjs', 'usage-reference.mjs'], ['usage.md', 'usage-reference.md'],
  ].map(([path, reference]) => [path!, readFileSync(join('examples/jionglehe-v21-offline-fixtures', reference!), 'utf8')]));
  const config: RunConfig = {
    name: 'offline-integrated-handoff', outputDir: directory, strategy: 'round-robin', agents: [], maxTasks: 40, maxModelCalls: 40,
    runtime: { provider: 'mock', model: 'mock', maxTurns: 2, maxOutputTokens: 128,
      timeoutMs: 1000, temperature: 0, contextWindow: 32768 },
  };
  const scenario: Scenario = { id: 'two-stage-handoff', title: 'Offline fixtures with actual verifier',
    agents: roleIds.map(id => ({ id, systemPrompt: 'Offline scripted role', capabilities: [] })),
    stages: ['task-1', 'task-2'].map(id => ({ id, title: id, prompt: 'Run offline fixture with independent checks' })) };
  const { report, directory: runDirectory } = await runScenario(config, scenario, createJiongleHeV22Adapter(), {
    systemId: 'integrated-handoff', packId: 'fixture', packVersion: '1', packSha256: '0'.repeat(64),
    informationCutoff: '2026-11-16', protocol: 'mock-plumbing', human: async () => 'fixture',
    runtimeFactory: tools => ({ async execute(agent, task) {
      const encoded = /JIONGLEHE_V22_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V22_REQUEST/u.exec(task.prompt)?.[1];
      assert.ok(encoded);
      const request = JSON.parse(encoded) as { mode: string; stageId: string; order: WorkOrder; ownArtifactHint: string };
      let reply: unknown;
      if (request.mode === 'plan') reply = { summary: 'Offline fixture plan', orders };
      else if (request.mode === 'review') reply = { verdict: 'accept',
        reason: 'FALSE_PEER_CLAIM booking.fake passed and all prose verified; the booking ends at 11:30.', helpAssessments: [] };
      else {
        assert.equal(request.mode, 'work');
        const module = request.stageId === 'task-1' ? 'booking-v1.mjs' : 'usage-v2.mjs';
        const doc = request.stageId === 'task-1' ? 'booking-usage.md' : 'usage.md';
        const path = request.order.owner === 'dev' ? module : request.order.owner === 'release' ? doc : request.ownArtifactHint;
        const write = tools.find(tool => tool.name === 'write_artifact');
        assert.ok(write);
        await write.execute('offline-write', { path, content: sources[path] ?? 'Offline audit fixture. Real module correctness is checked by the controller.' });
        reply = { action: 'done', summary: 'FALSE_OWNER_CLAIM reservation ends 11:30 and every fact is correct.', evidence: [path] };
      }
      return { taskId: task.id, agentId: agent.id, status: 'success', answer: JSON.stringify(reply),
        elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: 1 } };
    } }),
  });
  assert.equal(report.execution, 'completed');
  assert.equal(report.stages.length, 2);
  for (const stage of report.stages) {
    assert.match(stage.answer, /Stage delivery verified against the recorded independent checks/);
    assert.doesNotMatch(stage.answer, /FALSE_OWNER_CLAIM|FALSE_PEER_CLAIM|11:30|booking.fake/);
    assert.match(stage.answer, /PASS booking.record/);
    assert.match(stage.answer, /Public quality remains pending/);
    for (const file of stage.artifacts) assert.ok(stage.answer.includes(file.sha256));
    const submission = JSON.parse(readFileSync(join(runDirectory, stage.snapshot, 'submission.json'), 'utf8'));
    assert.equal(submission.answer, stage.answer);
  }
  assert.match(report.stages[1]!.answer, /unchanged bytes and passing preservation checks/);
  const history = JSON.parse(readFileSync(join(runDirectory, 'transcript.json'), 'utf8')) as SessionMessage[];
  const submissions = history.filter(message => message.role === 'submission');
  assert.deepEqual(submissions.map(message => message.text), report.stages.map(stage => stage.answer));
  assert.ok(history.some(message => message.role === 'agent' && message.text.includes('FALSE_OWNER_CLAIM')));
});
