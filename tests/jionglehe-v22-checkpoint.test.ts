import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import { ArtifactWorkspace, runScenario, type RunConfig, type Scenario } from '../src/index.js';
import { createJiongleHeV22Adapter, type RecordOfWork, type V22Checkpoint } from '../src/strategies/jionglehe/v22/adapter.js';
import { createJiongleHeV22Runtime } from '../src/strategies/jionglehe/v22/runtime.js';
import type { WorkOrder } from '../src/strategies/jionglehe/protocol.js';

function fixture(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'nlp-v22-checkpoint-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(join(root, 'materials'));
  const documentation = readFileSync('examples/jionglehe-v21-offline-fixtures/booking-usage-reference.md', 'utf8');
  const originalLine = "assert.equal(first.id, 'booking-1');";
  const wrongLine = "assert.equal(first.id, 'booking-999');";
  assert.equal(documentation.split(originalLine).length, 2);
  workspace.write('booking-v1.mjs', readFileSync('examples/jionglehe-v21-offline-fixtures/booking-reference.mjs', 'utf8'));
  workspace.write('booking-usage.md', documentation.replace(originalLine, wrongLine));
  workspace.write('validation-brief.md', readFileSync('benchmarks/jionglehe-v21/materials/validation-brief.md', 'utf8'));
  workspace.write('notes/qa.md', 'MOCK audit of contract edge cases. Executed checks are controlled independently.');
  workspace.write('notes/lead.md', 'MOCK integration note with scope and limits. This fixture carries no model quality claim.');
  const ids = ['lead', 'dev', 'qa', 'release'];
  const paths = { dev: 'booking-v1.mjs', qa: 'notes/qa.md', lead: 'notes/lead.md' };
  const accepted: RecordOfWork[] = Object.entries(paths).map(([owner, path]) => ({
    order: { id: `work-${owner}`, owner, reviewer: owner === 'qa' ? 'lead' : 'qa',
      goal: 'Offline fixture accepted predecessor', acceptance: 'Fixture evidence exists', dependsOn: [] },
    summary: 'MOCK accepted predecessor fixture', reason: 'MOCK peer acceptance',
    evidence: workspace.list().filter(file => file.path === path),
  }));
  const order: WorkOrder = { id: 'work-release', owner: 'release', reviewer: 'qa',
    goal: 'Correct the actual booking-usage.md example', acceptance: 'Runnable document passes independent checks',
    dependsOn: accepted.map(record => record.order.id) };
  const checkpoint: V22Checkpoint = { stageId: 'task-1', order, accepted, attemptsUsed: 3, stalled: true,
    ownFiles: { dev: ['booking-v1.mjs'], qa: ['notes/qa.md'], lead: ['notes/lead.md'], release: ['booking-usage.md'] } };
  const config: RunConfig = { name: 'offline-checkpoint', outputDir: join(root, 'runs'), strategy: 'round-robin', agents: [],
    maxTasks: 6, maxModelCalls: 6, runtime: { provider: 'mock', model: 'offline-checkpoint', maxTurns: 2,
      maxOutputTokens: 2048, timeoutMs: 3000, temperature: 0, contextWindow: 32768 } };
  const scenario: Scenario = { id: 'checkpoint-fixture', title: 'Recorded prefix with offline model suffix',
    agents: ids.map(id => ({ id, systemPrompt: 'Offline scripted checkpoint role', capabilities: [] })),
    stages: [{ id: 'task-1', title: 'Repair suffix', prompt: 'Repair this original release work order' }] };
  const requests: { mode: string; owner: string }[] = [];
  const run = (edit: 'patch' | 'write') => runScenario(config, scenario,
    createJiongleHeV22Adapter({ checkpoint, maxModelCalls: 6 }), {
      systemId: 'checkpoint-fixture', packId: 'fixture', packVersion: '1', packSha256: '0'.repeat(64),
      informationCutoff: '2026-11-16', protocol: 'mock-plumbing', materials: workspace.root,
      human: async () => { throw new Error('Unexpected human request'); },
      runtimeFactory: tools => {
        let call = 0;
        const stream: StreamFn = (model, context) => {
          const prompt = context.messages.filter(message => message.role === 'user')
            .flatMap(message => typeof message.content === 'string' ? [message.content]
              : message.content.filter(block => block.type === 'text').map(block => block.text)).join('\n');
          const encoded = /JIONGLEHE_V22_REQUEST\n([^\n]+)\nEND_JIONGLEHE_V22_REQUEST/u.exec(prompt)?.[1];
          assert.ok(encoded);
          const request = JSON.parse(encoded) as { mode: string; stageId: string; order: WorkOrder;
            attempt: number; feedback: string; draftHashes: { path: string; sha256: string }[] };
          const owner = request.mode === 'work' ? request.order.owner : request.mode === 'review' ? request.order.reviewer : 'diagnostic-helper';
          if (call === 0) requests.push({ mode: request.mode, owner });
          assert.equal(request.stageId, 'task-1');
          let content: AssistantMessage['content'];
          if (request.mode === 'help') content = [{ type: 'text', text: JSON.stringify({ advice: `MOCK diagnosis: replace ${wrongLine} with ${originalLine} in booking-usage.md.` }) }];
          else if (request.mode === 'review') content = [{ type: 'text', text: JSON.stringify({ verdict: 'accept',
            reason: 'MOCK static review; execution evidence belongs to the controller.', helpAssessments: [] }) }];
          else {
            assert.equal(request.mode, 'work', 'Checkpoint must never plan or run a new role order');
            assert.equal(request.order.owner, 'release');
            assert.equal(request.attempt, 4, 'Checkpoint must preserve consumed owner attempts');
            assert.match(request.feedback, /Controller-assigned peer diagnosis/);
            if (call === 0) content = [{ type: 'toolCall', id: 'fixture-edit', name: edit === 'patch' ? 'patch_artifact' : 'write_artifact',
              arguments: edit === 'patch' ? { path: 'booking-usage.md', baseSha256: request.draftHashes.find(file => file.path === 'booking-usage.md')!.sha256,
                replacements: [{ oldText: wrongLine, newText: originalLine }] } : { path: 'booking-usage.md', content: documentation } }];
            else {
              const receipt = context.messages.find(message => message.role === 'toolResult' && message.toolCallId === 'fixture-edit');
              assert.ok(receipt && receipt.role === 'toolResult' && !receipt.isError);
              content = [{ type: 'text', text: JSON.stringify({ action: 'done', summary: 'MOCK actual correction', evidence: ['booking-usage.md'] }) }];
            }
          }
          call++;
          const reason = content.some(block => block.type === 'toolCall') ? 'toolUse' : 'stop';
          const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
            timestamp: Date.now(), content, stopReason: reason,
            usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
              cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
          const output = createAssistantMessageEventStream();
          output.push({ type: 'start', partial: message }); output.push({ type: 'done', reason, message }); output.end();
          return output;
        };
        return createJiongleHeV22Runtime(config.runtime, tools, stream);
      },
    });
  return { root, workspace, documentation, checkpoint, requests, run };
}

test('v2.2 checkpoint repairs only its owner suffix through real Pi patch and write tools', async t => {
  for (const editing of ['patch', 'write'] as const) {
    const f = fixture(t);
    const { report, directory } = await f.run(editing);
    assert.equal(report.execution, 'completed');
    assert.equal(report.usage.modelCalls, 4);
    assert.deepEqual(f.requests.map(request => request.mode), ['help', 'work', 'review']);
    assert.equal(f.requests.find(request => request.mode === 'work')!.owner, 'release');
    assert.equal(readFileSync(join(directory, 'workspace/booking-usage.md'), 'utf8'), f.documentation);
    const board = JSON.parse(readFileSync(join(directory, 'jionglehe-v22/task-1/board.json'), 'utf8'));
    assert.equal(board.state, 'repaired-checkpoint');
    assert.equal(board.attempts['work-release'], 4);
    assert.equal(board.decisions.filter((decision: { type: string }) => decision.type === 'repair.diagnosis-started').length, 1);
    assert.equal(existsSync(join(directory, 'jionglehe-v22/task-1/memory.json')), false);
    assert.match(report.stages[0]!.answer, /Checkpoint repair verified/);
    assert.match(report.stages[0]!.answer, /checkpoint suffix only/);
    assert.doesNotMatch(report.stages[0]!.answer, /Stage delivery verified/);
  }
});

test('v2.2 checkpoint rejects a changed accepted predecessor before invoking any model', async t => {
  const f = fixture(t);
  f.workspace.write('booking-v1.mjs', f.workspace.read('booking-v1.mjs') + '\n');
  const { report, directory } = await f.run('patch');
  assert.equal(report.execution, 'failed');
  assert.equal(report.usage.modelCalls, 0);
  assert.equal(f.requests.length, 0);
  assert.match(report.stages[0]!.answer, /Checkpoint repair remains unverified/);
  assert.match(report.stages[0]!.error ?? '', /Accepted evidence changed|Stale checkpoint/);
  assert.equal(existsSync(join(directory, 'jionglehe-v22/task-1/memory.json')), false);
});

test('v2.2 checkpoint cannot claim repair if its initial candidate already passes', async t => {
  const f = fixture(t);
  f.workspace.write('booking-usage.md', f.documentation);
  const { report, directory } = await f.run('patch');
  assert.equal(report.execution, 'failed');
  assert.equal(report.usage.modelCalls, 0);
  assert.equal(f.requests.length, 0);
  assert.match(report.stages[0]!.error ?? '', /must start from a real failed candidate/);
  assert.match(report.stages[0]!.answer, /Checkpoint repair remains unverified/);
  assert.equal(existsSync(join(directory, 'jionglehe-v22/task-1/memory.json')), false);
});
