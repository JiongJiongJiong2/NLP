import assert from 'node:assert/strict';
import test from 'node:test';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

async function invoke(request: Record<string, unknown>) {
  return new Promise<Record<string, any>>((resolve, reject) => {
    const process = spawn('node', ['--import', 'tsx', 'evaluation/agentboard/bridge.ts'], { stdio: ['pipe','pipe','pipe'] });
    let output = '', errors = '';
    process.stdout.on('data', (part) => { output += part; });
    process.stderr.on('data', (part) => { errors += part; });
    process.once('error', reject);
    process.once('close', () => {
      try { resolve(JSON.parse(output)); } catch { reject(new Error(`Invalid bridge output: ${errors}`)); }
    });
    process.stdin.end(JSON.stringify(request));
  });
}

test('AgentBoard JSON bridge exercises both systems and includes all coordination usage', async () => {
  const output = mkdtempSync(join(tmpdir(), 'agentboard-bridge-'));
  try {
    for (const [system, calls] of [['single', 1], ['blackboard', 10]] as const) {
      const result = await invoke({ system, provider: 'mock', prompt: 'Goal: go to red ball. Choose a single environment action.',
        maxModelCalls: 60, outputDir: output });
      assert.equal(result.ok, true, result.error);
      assert.equal(result.action, 'check available actions');
      assert.equal(result.usage.modelCalls, calls);
      assert.equal(result.tokenUsageAvailable, false);
      const report = JSON.parse(readFileSync(join(result.artifacts, 'report.json'), 'utf8'));
      assert.equal(report.status, 'success');
      if (system === 'blackboard') {
        const board = JSON.parse(readFileSync(join(result.artifacts, 'board.json'), 'utf8'));
        assert.equal(board.tasks[0].status, 'success');
        assert.equal(board.tasks[0].bids.length, 1);
        assert.equal(board.messages.length, 1);
      }
    }
    const exhausted = await invoke({ system: 'blackboard', provider: 'mock', prompt: 'Select an action.',
      maxModelCalls: 1, outputDir: output });
    assert.equal(exhausted.ok, false);
    assert.equal(exhausted.usage.modelCalls, 1);
    const invalid = await invoke({ system: 'invalid', provider: 'mock', prompt: 'Work', maxModelCalls: 10, outputDir: output });
    assert.equal(invalid.infrastructureError, true);
  } finally { rmSync(output, { recursive: true, force: true }); }
});
