/** Post-run acceptance of the fictional record validator using independent cases. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { executeCode } from '../src/services/code-executor.js';

const directory = process.argv[2];
if (!directory) throw new Error('Provide a completed course code output directory.');
const run = JSON.parse(readFileSync(join(directory, 'output.json'), 'utf8'));
const source = readFileSync(join(directory, 'validator.txt'), 'utf8');
const inputs: unknown[] = [
  null, {}, [], { amount: -1, kind: 'repair' }, { amount: '5', kind: 'repair' },
  { amount: 0, kind: 'maintenance' }, { amount: 5.25, kind: 'repair' },
  { amount: 2, kind: 'unknown' }, { amount: true, kind: 'repair' },
];
const expected = [false, false, false, false, false, true, true, false, false];
const result = await executeCode(source, inputs);
const checks = expected.map((value, index) => ({
  case: index + 1, expected: value, actual: result.cases[index]?.value ?? null,
  passed: result.cases[index]?.ok === true && result.cases[index]?.value === value,
}));
const passed = run.structuralDeliveryValid && checks.every(check => check.passed);
console.log(JSON.stringify({ kind: run.kind, structuralDeliveryValid: run.structuralDeliveryValid, passed, checks }, null, 2));
if (!passed) process.exitCode = 1;
