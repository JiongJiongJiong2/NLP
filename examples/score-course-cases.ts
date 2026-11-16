/** Offline evaluator. Independent inputs come from stdin after inference ends. */
import { readFileSync } from 'node:fs';
import { executeCode } from '../src/services/code-executor.js';

const path = process.argv[2];
if (!path) throw new Error('Provide the exported JavaScript module path.');
const cases: [unknown, boolean][] = JSON.parse(readFileSync(0, 'utf8'));
if (!Array.isArray(cases) || cases.length === 0 ||
    cases.some(row => !Array.isArray(row) || row.length !== 2 || typeof row[1] !== 'boolean')) {
  throw new Error('Invalid independent case list.');
}
const result = await executeCode(readFileSync(path, 'utf8'), cases.map(([input]) => input));
const checks = cases.map(([, expected], index) => ({
  index, expected, actual: result.cases[index]?.value ?? null,
  passed: result.cases[index]?.ok === true && result.cases[index]?.value === expected,
}));
console.log(JSON.stringify({ passed: checks.every(check => check.passed), checks }));
