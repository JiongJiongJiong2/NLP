import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { main } from '../examples/jionglehe-teacher-full-run.js';
import { teacherInformationCutoff } from '../src/strategies/jionglehe/teacher-full/manifest.js';

test('the HKUST information cutoff uses Hong Kong calendar dates at UTC midnight boundaries', () => {
  assert.equal(teacherInformationCutoff(new Date('2026-11-17T18:00:00Z')), '2026-11-18');
  assert.equal(teacherInformationCutoff(new Date('2026-11-17T15:59:59Z')), '2026-11-17');
});

test('teacher CLI help and invalid operations never load credentials or start a model', async () => {
  const originalLoad = process.loadEnvFile; const originalLog = console.log;
  let envLoads = 0; const messages: string[] = [];
  process.loadEnvFile = () => { envLoads++; throw new Error('Credentials must remain unloaded'); };
  console.log = (...items: unknown[]) => messages.push(items.join(' '));
  try {
    await main(['--help']);
    assert.match(messages.join('\n'), /Agent tools perform the task tests/);
    await assert.rejects(main(['--live', '--show-budget']), /exactly one/);
    await assert.rejects(main(['--authorization-ref', 'unexpected']), /explicit operation/);
    await assert.rejects(main(['--initialize-budget']), /authorization/i);
    assert.equal(envLoads, 0);
  } finally { process.loadEnvFile = originalLoad; console.log = originalLog; }
});
