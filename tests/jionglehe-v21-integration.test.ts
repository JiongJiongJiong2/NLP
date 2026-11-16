import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { readTrace } from '../src/index.js';
import { runV21OfflineDemo } from '../examples/jionglehe-v21-demo.js';

interface Board {
  state: string; accepted: { order: { id: string; owner: string }; evidence: { path: string; sha256: string }[] }[];
  decisions: { sequence: number; type: string; detail: { orderId?: string; owner?: string; checkIds?: string[]; evidence?: { path: string; sha256: string }[] } }[];
}

test('v2.1 real Pi mock path rejects broken code and executable documentation before acceptance and completes four-role delivery', async t => {
  const root = mkdtempSync(join(tmpdir(), 'jionglehe-v21-pi-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const { report, directory } = await runV21OfflineDemo({ outputDir: root, probePolicies: true });
  assert.equal(report.execution, 'completed', JSON.stringify(report.stages.map(stage => stage.error)));
  assert.equal(report.usage.modelCalls, 30);
  assert.equal(report.usage.totalTokens, 0, 'MOCK fixture does not fabricate provider token usage');
  assert.deepEqual(report.stages.map(stage => stage.quality), ['pending', 'pending']);
  const boards: Board[] = report.stages.map(stage => JSON.parse(readFileSync(join(directory, 'jionglehe-v21', stage.stageId, 'board.json'), 'utf8')));
  assert.deepEqual(boards.map(board => board.state), ['validated', 'validated']);
  for (let index = 0; index < boards.length; index++) {
    const board = boards[index]!;
    assert.deepEqual(new Set(board.accepted.map(work => work.order.owner)), new Set(['lead', 'dev', 'qa', 'release']));
    assert.equal(board.accepted.length, 4);
    const validation = JSON.parse(readFileSync(join(directory, 'jionglehe-v21', report.stages[index]!.stageId, 'validation.json'), 'utf8'));
    assert.equal(validation.passed, true); assert.ok(validation.checks.every((check: { passed: boolean }) => check.passed));
  }
  const first = boards[0]!;
  const rejection = first.decisions.find(decision => decision.type === 'work.validation-rejected');
  const acceptance = first.decisions.find(decision => decision.type === 'review.accept' && decision.detail.orderId === 'work-dev');
  assert.ok(rejection && acceptance && rejection.sequence < acceptance.sequence);
  assert.equal(rejection.detail.owner, 'dev');
  assert.equal(first.decisions.filter(decision => decision.type === 'work.validation-rejected').length, 2);
  const rejectedDocumentation = first.decisions.find(decision => decision.type === 'work.validation-rejected' && decision.detail.owner === 'release');
  const acceptedDocumentation = first.decisions.find(decision => decision.type === 'review.accept' && decision.detail.orderId === 'work-release');
  assert.ok(rejectedDocumentation && acceptedDocumentation && rejectedDocumentation.sequence < acceptedDocumentation.sequence);
  assert.ok(rejectedDocumentation.detail.checkIds?.some(id => id.startsWith('documentation.')));
  const original = report.stages[0]!.artifacts.find(file => file.path === 'booking-v1.mjs');
  const final = report.stages[1]!.artifacts.find(file => file.path === 'booking-v1.mjs');
  assert.ok(original && final); assert.equal(original.sha256, final.sha256);
  assert.ok(!existsSync(join(directory, 'workspace', 'forbidden-review.md')));
  const events = readTrace(join(directory, 'events.jsonl'));
  assert.ok(events.every(event => event.schemaVersion === 1));
  const policies = events.filter(event => event.type === 'pi.policy.applied');
  assert.ok(policies.length > 0);
  for (const event of policies) {
    const names = event.data.allowedToolNames as string[];
    assert.ok(!names.includes('text_stats') && !names.includes('read_shared') && !names.includes('ask_human'));
  }
  const denied = events.filter(event => event.type === 'pi.tool_execution_end' && event.data.isError === true);
  assert.equal(denied.filter(event => event.data.toolName === 'text_stats').length, 0, 'One-call read-only modes do not issue tool subturns');
  assert.equal(denied.filter(event => event.data.toolName === 'write_artifact').length, 1, 'The protected accepted-file overwrite is rejected in the first work batch');
  const turns = events.filter(event => event.type === 'pi.policy.turn');
  assert.equal(turns.filter(event => event.data.responseOnly === false).length, 10, 'Only the first turn of each work attempt offers tools');
  assert.equal(turns.filter(event => event.data.responseOnly === true).length, 20, 'All read-only modes and final work replies are response-only');
  assert.ok(events.some(event => event.type === 'session.execution.view' && event.data.mode === 'selected'));
});
