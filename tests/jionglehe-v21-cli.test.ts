import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { FINAL_EXTENSION_AUTHORIZATION_REF } from '../src/strategies/jionglehe/v21/budget.js';

const entry = fileURLToPath(new URL('../examples/jionglehe-v21-run.ts', import.meta.url));
const loader = import.meta.resolve('tsx');

test('explicit budget migration CLI stays offline, preserves its ledger on repeat and never loads .env', t => {
  const directory = mkdtempSync(join(tmpdir(), 'jionglehe-v21-budget-cli-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  // Loading this directory as an env file would fail; authorization must not reach that path.
  mkdirSync(join(directory, '.env'));
  const invoke = (...args: string[]) => spawnSync(process.execPath, ['--import', loader, entry, ...args], {
    cwd: directory, encoding: 'utf8', timeout: 20000,
  });
  const authorized = invoke('--authorize-final-extension', '--authorization-ref', FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.equal(authorized.status, 0, authorized.stderr);
  const output = JSON.parse(authorized.stdout) as { kind: string; caps: { total: number; final: number }; retainedAttempts: number };
  assert.equal(output.kind, 'explicit-user-authorized-budget-migration');
  assert.deepEqual([output.caps.total, output.caps.final, output.retainedAttempts], [256, 164, 0]);
  const ledgerPath = join(directory, '.cache/jionglehe-v21/live-budget.json');
  const before = readFileSync(ledgerPath, 'utf8');
  const repeated = invoke('--authorize-final-extension', '--authorization-ref', FINAL_EXTENSION_AUTHORIZATION_REF);
  assert.notEqual(repeated.status, 0);
  assert.match(repeated.stderr, /already applied|repeated migration/);
  assert.equal(readFileSync(ledgerPath, 'utf8'), before);
});

test('budget authorization CLI rejects missing references and live/verification combinations before touching a ledger', t => {
  const directory = mkdtempSync(join(tmpdir(), 'jionglehe-v21-budget-cli-invalid-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const args of [
    ['--authorize-final-extension'],
    ['--authorization-ref', FINAL_EXTENSION_AUTHORIZATION_REF],
    ['--authorize-final-extension', '--authorization-ref', FINAL_EXTENSION_AUTHORIZATION_REF, '--live'],
    ['--authorize-final-extension', '--authorization-ref', FINAL_EXTENSION_AUTHORIZATION_REF, '--verify', 'not-a-run'],
  ]) {
    const result = spawnSync(process.execPath, ['--import', loader, entry, ...args], { cwd: directory, encoding: 'utf8', timeout: 20000 });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /authorization-ref|separate offline operation/);
    assert.equal(existsSync(join(directory, '.cache')), false);
  }
});
