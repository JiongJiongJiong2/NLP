import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { selectRoute } from '../../../../examples/routing-pilot/selector.ts';

const files = [
  ['cases.json', '80c7b6a1b87c55454321c1603c9f30bf79a73ed52280ad1b8004dba1d5b4211b'],
  ['protocol.md', '1a9a78e143f5af319b9144e5ed07b1b239bb360f4bc0b484bbc20a4738b8b48f'],
  ['../../../../examples/routing-pilot/selector.ts', '1098e5a5188d2f23e68797b3021c0351ed860c09c4095d04d49f967920891b0b'],
];

for (const [relativePath, expectedHash] of files) {
  const content = readFileSync(new URL(relativePath, import.meta.url), 'utf8').replaceAll('\r\n', '\n');
  const actualHash = createHash('sha256').update(content).digest('hex');
  assert.equal(actualHash, expectedHash, 'The frozen file has changed: ' + relativePath);
}
const { version, profiles, cases } = JSON.parse(readFileSync(new URL('cases.json', import.meta.url), 'utf8'));
assert.equal(cases.length, 36);
assert.equal(new Set(cases.map(row => row.id)).size, 36);
for (const target of ['ledger', 'audit', null]) {
  assert.equal(cases.filter(row => row.expected === target).length, 12);
}

function selectByTools(eligible, fallback) {
  if (eligible.length === 1) return eligible[0];
  return eligible.includes(fallback) ? fallback : null;
}

const decisions = cases.map(row => {
  const eligible = profiles.filter(candidate => row.requiredTools.every(tool => candidate.tools.includes(tool)))
    .map(candidate => candidate.id);
  const observed = selectRoute(row.prompt, profiles, row.requiredTools, row.fallback);
  assert.deepEqual(observed.eligible, eligible);
  return {
    id: row.id, stratum: row.stratum, language: row.language, expected: row.expected,
    eligible, fixed: 'ledger', tools: selectByTools(eligible, row.fallback), selector: observed.selected,
    reason: observed.reason, matches: observed.matches,
  };
});

function countGroup(method, key, rows) {
  const result = {};
  for (const row of rows) {
    const label = row[key] ?? 'abstain';
    result[label] ??= { matched: 0, total: 0 };
    const entry = result[label];
    entry.total += 1;
    if (row[method] === row.expected) entry.matched += 1;
  }
  return result;
}

const summary = {};
for (const method of ['fixed', 'tools', 'selector']) {
  const failed = decisions.filter(row => row[method] !== row.expected);
  const assigned = decisions.filter(row => row[method] !== null);
  summary[method] = {
    matched: decisions.length - failed.length, total: decisions.length,
    byStratum: countGroup(method, 'stratum', decisions),
    byExpected: countGroup(method, 'expected', decisions),
    byLanguage: countGroup(method, 'language', decisions),
    falseDispatch: assigned.filter(row => row.expected === null).length,
    ineligibleDispatch: assigned.filter(row => !row.eligible.includes(row[method])).length,
    failures: failed.map(row => row.id),
  };
}
const result = {
  version, frozenFiles: Object.fromEntries(files), systemModelCalls: 0, systemAgentToolCalls: 0,
  summary, decisions,
};
const location = new URL('results.json', import.meta.url);
if (process.argv[2] === '--record') {
  writeFileSync(location, JSON.stringify(result, null, 2) + '\n', { flag: 'wx' });
} else {
  assert.equal(process.argv.length, 2, 'Use no arguments to verify or --record for first execution.');
  assert.deepEqual(result, JSON.parse(readFileSync(location, 'utf8')));
}
for (const [method, value] of Object.entries(summary)) {
  console.log(method, value.matched + '/' + value.total,
    'false-dispatch', value.falseDispatch, 'ineligible-dispatch', value.ineligibleDispatch);
}
