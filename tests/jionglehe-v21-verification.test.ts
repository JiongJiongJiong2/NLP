import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { ArtifactWorkspace } from '../src/scenarios/workspace.js';
import { inspectModule, verifyArtifacts } from '../src/strategies/jionglehe/v21/verification/index.js';
import type { ValidationCase } from '../src/strategies/jionglehe/v21/contracts.js';

// Synthetic offline reference only: never actor material or a model execution result.
const timestamp = `function stamp(s){
 if(typeof s!=='string'||!/^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(?:\\.\\d{3})?Z$/.test(s))throw new TypeError('UTC required');
 const n=Date.parse(s);if(!Number.isFinite(n))throw new TypeError('Date required');
 const normalized=s.includes('.')?s:s.replace('Z','.000Z');
 if(new Date(n).toISOString()!==normalized)throw new TypeError('Calendar required');return n;
}`;
const booking = `${timestamp}
const states=new WeakMap();
function state(s){const v=states.get(s);if(!v)throw new TypeError('foreign handle');return v;}
function window(room,start,end){if(room!=='A'&&room!=='B')throw new TypeError('room');const a=stamp(start),z=stamp(end);if(z<=a)throw new RangeError('range');return[a,z];}
export function createStore(){const s=Object.freeze({});states.set(s,{records:[],nextId:1});return s;}
export function availability(s,room,start,end){const v=state(s),[a,z]=window(room,start,end);return !v.records.some(r=>r.room===room&&r.status==='active'&&stamp(r.start)<z&&stamp(r.end)>a);}
export function book(s,room,start,end){const v=state(s);if(!availability(s,room,start,end))throw new Error('conflict');const r={id:'booking-'+v.nextId,room,start,end,status:'active'};v.nextId++;v.records.push(r);return {...r};}
export function cancel(s,id){const r=state(s).records.find(r=>r.id===id);if(!r||r.status!=='active')return false;r.status='cancelled';return true;}
export function listBookings(s){return state(s).records.map(r=>({...r}));}
`;
const usage = `${timestamp}
const empty=()=>({activeCount:0,reservedMinutes:0,cancelledCount:0,cancellationRate:0});
export function summarize(records,from,to){const a=stamp(from),z=stamp(to);if(z<=a)throw new RangeError('range');const byRoom={A:empty(),B:empty()},totals=empty();
 for(const r of records){const start=stamp(r.start),end=stamp(r.end);if(start>=z||end<=a)continue;const m=byRoom[r.room];if(r.status==='active'){m.activeCount++;m.reservedMinutes+=(Math.min(end,z)-Math.max(start,a))/60000;}else if(r.status==='cancelled')m.cancelledCount++;}
 for(const m of Object.values(byRoom)){m.cancellationRate=m.cancelledCount/(m.activeCount+m.cancelledCount)||0;totals.activeCount+=m.activeCount;totals.reservedMinutes+=m.reservedMinutes;totals.cancelledCount+=m.cancelledCount;}totals.cancellationRate=totals.cancelledCount/(totals.activeCount+totals.cancelledCount)||0;return {byRoom,totals,diagnostic:'allowed extra'};
}
`;
function session(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), 'v21-verifier-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = new ArtifactWorkspace(join(root, 'workspace'));
  const outputDirectory = join(root, 'checks');
  workspace.write('booking-v1.mjs', booking);
  const stage1 = (scope: 'code' | 'stage' = 'code') => verifyArtifacts({ workspace: workspace.root, stageId: 'task-1', caseId: 'dev', outputDirectory, scope });
  const stage2 = (caseId: ValidationCase = 'dev', scope: 'code' | 'stage' = 'code') => verifyArtifacts({ workspace: workspace.root, stageId: 'task-2', caseId, outputDirectory, scope,
    expectedStageOne: workspace.list().filter(file => file.path === 'booking-v1.mjs') });
  return { root, workspace, outputDirectory, stage1, stage2 };
}
const docs = `# Booking usage

This in-memory core has no UI or persistence. Run the standalone example with Node.js ESM. The assertions describe actual expected behavior, independently executed by the controller.

\`\`\`js
import assert from 'node:assert/strict';
import { createStore, book, cancel, listBookings } from './booking-v1.mjs';
const store = createStore();
const first = book(store, 'A', '2026-11-16T09:00:00Z', '2026-11-16T10:00:00Z');
assert.equal(first.id, 'booking-1');
assert.equal(cancel(store, first.id), true);
assert.deepEqual(listBookings(store).map(record => record.status), ['cancelled']);
\`\`\`
`;
const usageDocs = `# Statistics usage

This standalone example verifies clipping and cancellation selection. It provides dashboard data without rendering or persistence.

\`\`\`javascript
import assert from 'node:assert/strict';
import { createStore, book, cancel, listBookings } from './booking-v1.mjs';
import { summarize } from './usage-v2.mjs';
const store = createStore();
book(store, 'A', '2026-11-16T09:00:00Z', '2026-11-16T10:00:00Z');
const cancelled = book(store, 'A', '2026-11-16T10:00:00Z', '2026-11-16T11:00:00Z');
assert.equal(cancel(store, cancelled.id), true);
const result = summarize(listBookings(store), '2026-11-16T09:30:00Z', '2026-11-16T09:45:00Z');
assert.equal(result.byRoom.A.activeCount, 1);
assert.equal(result.byRoom.A.reservedMinutes, 15);
assert.equal(result.byRoom.A.cancelledCount, 0);
\`\`\`
`;

test('independent stage gates load only applicable modules and separate code from release documents', async t => {
  const s = session(t);
  const first = await s.stage1();
  assert.equal(first.passed, true, JSON.stringify(first.checks.filter(c => !c.passed)));
  assert.equal(first.checks.filter(c => c.id.startsWith('booking.')).length, 16);
  assert.ok(first.checks.every(c => !c.id.startsWith('usage.')));
  const missingDocs = await s.stage1('stage');
  assert.equal(missingDocs.passed, false);
  assert.deepEqual(missingDocs.checks.filter(c => !c.passed).map(c => c.id), ['documentation.booking-usage.md']);
  s.workspace.write('booking-usage.md', docs);
  assert.equal((await s.stage1('stage')).passed, true);
  s.workspace.write('usage-v2.mjs', usage);
  const missingUsage = await s.stage2('dev', 'stage');
  assert.deepEqual(missingUsage.checks.filter(c => !c.passed).map(c => c.id), ['documentation.usage.md']);
  s.workspace.write('usage.md', usageDocs);
  for (const caseId of ['dev', 'final-a', 'final-b'] as const) {
    const result = await s.stage2(caseId, 'stage');
    assert.equal(result.passed, true, `${caseId}: ${JSON.stringify(result.checks.filter(c => !c.passed))}`);
    assert.equal(result.checks.filter(c => c.id.startsWith('booking.') || c.id.startsWith('usage.')).length, 24);
    const evidence = JSON.parse(readFileSync(result.evidenceFile, 'utf8'));
    assert.equal(evidence.caseId, caseId);
    assert.equal(evidence.details.checks.length, 24);
    assert.equal(result.artifacts.find(f => f.path === 'booking-v1.mjs')?.sha256, first.artifacts.find(f => f.path === 'booking-v1.mjs')?.sha256);
  }
});

test('known timezone, calendar and opaque-handle defects cannot pass the semantic gate', async t => {
  const s = session(t);
  s.workspace.write('booking-v1.mjs', booking.replace("s.includes('.')?s:s.replace('Z','.000Z')", "s.replace('.000Z','Z')"));
  const milliseconds = await s.stage1();
  assert.equal(milliseconds.passed, false);
  assert.ok(milliseconds.checks.some(c => c.id === 'booking.utc-milliseconds' && !c.passed));
  s.workspace.write('booking-v1.mjs', booking.replace("if(new Date(n).toISOString()!==normalized)throw new TypeError('Calendar required');", ''));
  const calendar = await s.stage1();
  assert.ok(calendar.checks.some(c => c.id === 'booking.calendar' && !c.passed));
  const exposed = booking.replace('const v=states.get(s);', 'const v=s;').replace('const s=Object.freeze({});states.set(s,{records:[],nextId:1});return s;', 'return {records:[],nextId:1};');
  s.workspace.write('booking-v1.mjs', exposed);
  const opaque = await s.stage1();
  assert.ok(opaque.checks.some(c => c.id === 'booking.handle-opaque' && !c.passed));
  assert.ok(opaque.checks.some(c => c.id === 'booking.forged-handle' && !c.passed));
});

test('four-digit early-year coverage rejects the Date.UTC 1900-offset defect without changing the public contract', async t => {
  const s = session(t);
  // Requirement-coverage correction: this mutant passes contemporary-date checks
  // but rejects valid 0000..0099 timestamps after its Date.UTC round trip.
  const offsetDefect = "const n=Date.UTC(Number(s.slice(0,4)),Number(s.slice(5,7))-1,Number(s.slice(8,10)),Number(s.slice(11,13)),Number(s.slice(14,16)),Number(s.slice(17,19)),s.includes('.')?Number(s.slice(20,23)):0);";
  s.workspace.write('booking-v1.mjs', booking.replace('const n=Date.parse(s);', offsetDefect));
  const badBooking = await s.stage1();
  assert.equal(badBooking.verifierId, 'jionglehe-v21-software-core-1.0.5');
  assert.ok(badBooking.checks.some(check => check.id === 'booking.calendar' && !check.passed));
  assert.ok(badBooking.checks.filter(check => check.id.startsWith('booking.') && check.id !== 'booking.calendar').every(check => check.passed));
  s.workspace.write('booking-v1.mjs', booking);
  s.workspace.write('usage-v2.mjs', usage.replace('const n=Date.parse(s);', offsetDefect));
  const badUsage = await s.stage2();
  assert.ok(badUsage.checks.some(check => check.id === 'usage.range-validation' && !check.passed));
  assert.ok(badUsage.checks.filter(check => check.id.startsWith('usage.') && check.id !== 'usage.range-validation').every(check => check.passed));
  s.workspace.write('usage-v2.mjs', usage);
  const good = await s.stage2();
  assert.equal(good.passed, true, JSON.stringify(good.checks.filter(check => !check.passed)));
});

test('summary checks reject wrong clipping, mutation and timestamp handling with private detail kept outside feedback', async t => {
  const s = session(t);
  s.workspace.write('usage-v2.mjs', usage.replace('(Math.min(end,z)-Math.max(start,a))/60000', '(end-start)/60000'));
  const clipping = await s.stage2('final-a');
  assert.ok(clipping.checks.some(c => c.id === 'usage.hand-fixture' && !c.passed));
  assert.ok(!JSON.stringify(clipping.checks).includes('AssertionError'));
  assert.ok(!JSON.stringify(clipping.checks).includes('2027-04-12'));
  assert.ok(JSON.stringify(JSON.parse(readFileSync(clipping.evidenceFile, 'utf8')).details).includes('AssertionError'));
  s.workspace.write('usage-v2.mjs', usage.replace('const a=stamp(from)', "records.reverse();const a=stamp(from)"));
  const mutation = await s.stage2();
  assert.ok(mutation.checks.some(c => c.id === 'usage.input-immutable' && !c.passed));
});

test('canonical usage examples execute in code scope and reject the wrong out-of-range cancellation claim', async t => {
  const s = session(t); s.workspace.write('usage-v2.mjs', usage);
  s.workspace.write('booking-usage.md', docs);
  s.workspace.write('usage.md', usageDocs.replace('result.byRoom.A.cancelledCount, 0', 'result.byRoom.A.cancelledCount, 1'));
  const wrong = await s.stage2('final-a', 'code');
  assert.equal(wrong.verifierId, 'jionglehe-v21-software-core-1.0.5');
  assert.equal(wrong.passed, false);
  assert.ok(wrong.checks.filter(check => check.id.startsWith('booking.') || check.id.startsWith('usage.')).every(check => check.passed));
  assert.ok(wrong.checks.some(check => check.id === 'documentation.usage.md.example-1.execution' && !check.passed));
  assert.ok(!JSON.stringify(wrong.checks).includes('AssertionError'));
  const evidence = JSON.parse(readFileSync(wrong.evidenceFile, 'utf8'));
  assert.ok(JSON.stringify(evidence.documentationDetails).includes('AssertionError'));
  s.workspace.write('usage.md', usageDocs);
  assert.equal((await s.stage2('final-a', 'code')).passed, true);
});

test('actor-authored assertion feedback locates the real clipping mistake and gives only observed scalar values', async t => {
  const s = session(t); s.workspace.write('usage-v2.mjs', usage);
  const statement = 'assert.equal(result.byRoom.A.reservedMinutes, 75);';
  const content = `# Usage\n\nAn executable example for the public API.\n\n\`\`\`js
import assert from 'node:assert/strict';
import { createStore, book, listBookings } from './booking-v1.mjs';
import { summarize } from './usage-v2.mjs';
const store = createStore();
book(store, 'A', '2024-05-01T09:00:00Z', '2024-05-01T10:00:00Z');
book(store, 'A', '2024-05-01T10:00:00Z', '2024-05-01T11:00:00Z');
const result = summarize(listBookings(store), '2024-05-01T09:15:00Z', '2024-05-01T10:45:00Z');
${statement}
\`\`\`\n`;
  s.workspace.write('usage.md', content);
  const result = await s.stage2('final-a');
  const diagnostic = result.checks.find(check => check.id === 'documentation.usage.md.example-1.execution')!;
  const line = content.split('\n').indexOf(statement) + 1;
  assert.equal(result.passed, false); assert.equal(diagnostic.passed, false);
  assert.ok(diagnostic.message.includes(`Actor-authored usage.md:${line} example 1`));
  assert.ok(diagnostic.message.includes(statement));
  assert.match(diagnostic.message, /Observed actual=90; assertion expected=75/);
  assert.ok(!diagnostic.message.includes('AssertionError'));
  assert.ok(!diagnostic.message.includes(s.root)); assert.ok(!diagnostic.message.includes('doc-example-'));
  assert.ok(result.checks.filter(check => check.id.startsWith('booking.') || check.id.startsWith('usage.')).every(check => check.passed));
});

test('actor-authored assertion diagnostics map CRLF and a later fence with boolean and null values', async t => {
  const s = session(t);
  const statement = 'assert.equal(cancel(store, first.id), null);';
  const content = (docs + '\nAnother standalone example.\n\n' + docs.replace('assert.equal(cancel(store, first.id), true);', statement)).replace(/\r?\n/g, '\r\n');
  s.workspace.write('booking-usage.md', content);
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-2.execution')!;
  const line = content.split('\r\n').indexOf(statement) + 1;
  assert.equal(diagnostic.passed, false);
  assert.ok(diagnostic.message.includes(`booking-usage.md:${line} example 2`));
  assert.match(diagnostic.message, /Observed actual=true; assertion expected=null/);
  assert.equal(result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')?.passed, true);
});

test('actor-authored assertion excerpts are bounded and redact credentials paths and display controls', async t => {
  const s = session(t);
  const syntheticToken = 'sk-' + 'fakecredential'.repeat(4);
  const privatePath = 'C:\\private\\operator\\example.txt';
  const note = `\u202e\u200f ${privatePath} ${syntheticToken} Bearer private-access-token \u001b[31m ${'long-context '.repeat(100)}`;
  const statement = `assert.equal(cancel(store, first.id), null, ${JSON.stringify(note)});`;
  s.workspace.write('booking-usage.md', docs.replace('assert.equal(cancel(store, first.id), true);', statement));
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
  assert.equal(diagnostic.passed, false); assert.ok(diagnostic.message.length <= 700);
  assert.ok(diagnostic.message.includes('[REDACTED]')); assert.ok(diagnostic.message.includes('[PATH]'));
  assert.ok(!diagnostic.message.includes(syntheticToken)); assert.ok(!diagnostic.message.includes('private-access-token'));
  assert.ok(!diagnostic.message.includes('operator')); assert.ok(!diagnostic.message.includes(s.root));
  assert.ok(!/[\u0000-\u001f\u007f-\u009f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(diagnostic.message));
});

test('actor-authored assertion feedback omits string object and nonfinite value representations', async t => {
  const s = session(t);
  for (const statement of [
    "assert.equal(cancel(store, first.id), 'private-expected-text');",
    'assert.deepEqual(listBookings(store), null);',
    'assert.equal(listBookings(store).length, Infinity);',
  ]) {
    s.workspace.write('booking-usage.md', docs.replace('assert.equal(cancel(store, first.id), true);', statement));
    const result = await s.stage1();
    const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
    assert.equal(diagnostic.passed, false);
    assert.match(diagnostic.message, /booking-usage\.md:\d+ example 1 assertion failed/);
    assert.ok(!diagnostic.message.includes('Observed actual=')); assert.ok(!diagnostic.message.includes('assertion expected='));
  }
});

test('unknown example exceptions never relay stderr stdout commands or invented assertion values', async t => {
  const s = session(t);
  const privateMessage = 'private-runtime-message /operator/local-file';
  s.workspace.write('booking-usage.md', docs.replace('const store = createStore();', `console.log('private-stdout');\nthrow new Error(${JSON.stringify(privateMessage)});\nconst store = createStore();`));
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
  assert.equal(diagnostic.passed, false);
  assert.match(diagnostic.message, /Actor-authored booking-usage.md example 1 failed execution; no safe assertion location/);
  for (const forbidden of [privateMessage, 'private-stdout', 'Command failed', s.root, 'actual=', 'expected=']) assert.ok(!diagnostic.message.includes(forbidden));
});

test('frozen-snapshot TypeError feedback maps only the actor statement and omits the raw exception text', async t => {
  const s = session(t);
  const statement = "snapshot[0].status = 'cancelled';";
  const content = docs.replace('assert.equal(cancel(store, first.id), true);', `const snapshot = Object.freeze(listBookings(store).map(Object.freeze));\n${statement}\nassert.equal(listBookings(store)[0].status, 'active');`);
  s.workspace.write('booking-usage.md', content);
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
  const line = content.split('\n').findIndex(text => text === statement) + 1;
  assert.equal(diagnostic.passed, false);
  assert.match(diagnostic.message, new RegExp(`booking-usage\\.md:${line} example 1 raised TypeError`));
  assert.ok(diagnostic.message.includes(statement));
  for (const forbidden of ['Cannot assign', s.root, 'doc-example-', 'actual=', 'expected=']) assert.ok(!diagnostic.message.includes(forbidden));
  assert.equal(result.checks.filter(check => !check.passed).length, 1);
});

test('assertion feedback may expose only contract-shaped short booking IDs, without arbitrary string values', async t => {
  const s = session(t);
  const content = docs.replace("assert.equal(first.id, 'booking-1');", "assert.equal(first.id, 'booking-2');");
  s.workspace.write('booking-usage.md', content);
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
  assert.equal(diagnostic.passed, false);
  assert.match(diagnostic.message, /Observed actual="booking-1"; assertion expected="booking-2"/);
  assert.ok(!diagnostic.message.includes(s.root));
  const privateContent = docs.replace("assert.equal(first.id, 'booking-1');", "assert.equal(first.id, 'private-identifier');");
  s.workspace.write('booking-usage.md', privateContent);
  const hidden = await s.stage1();
  assert.ok(!hidden.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!.message.includes('Observed actual='));
});

test('import rewriting that changes line counts degrades assertion feedback to the example number', async t => {
  const s = session(t);
  const continuedImport = "'./booking-" + '\\' + "\nv1.mjs'";
  const content = docs.replace("'./booking-v1.mjs'", continuedImport).replace('assert.equal(cancel(store, first.id), true);', 'assert.equal(cancel(store, first.id), null);');
  s.workspace.write('booking-usage.md', content);
  const result = await s.stage1();
  assert.equal(result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.static')?.passed, true);
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.example-1.execution')!;
  assert.equal(diagnostic.passed, false);
  assert.match(diagnostic.message, /Actor-authored booking-usage.md example 1 failed execution; no safe assertion location/);
  assert.ok(!/booking-usage\.md:\d/u.test(diagnostic.message)); assert.ok(!diagnostic.message.includes('actual='));
});

test('documentation must contain real module assertions and no unchecked numeric prose or comments', async t => {
  const s = session(t);
  for (const [content, failedId] of [
    ['# Usage\n\nThis document contains no executable example and cannot prove its usage claims.', 'documentation.booking-usage.md.examples'],
    [docs.replace("assert.equal(first.id, 'booking-1');", 'assert.ok(true);').replace('assert.equal(cancel(store, first.id), true);', '').replace("assert.deepEqual(listBookings(store).map(record => record.status), ['cancelled']);", ''), 'documentation.booking-usage.md.example-1.assertions'],
    [docs + '\nThe result contains 42 active bookings.\n', 'documentation.booking-usage.md.numeric-prose'],
    [docs.replace('const store = createStore();', '// expected count is 42\nconst store = createStore();'), 'documentation.booking-usage.md.numeric-prose'],
  ] as const) {
    s.workspace.write('booking-usage.md', content);
    const result = await s.stage1('code');
    assert.equal(result.passed, false);
    assert.ok(result.checks.some(check => check.id === failedId && !check.passed), JSON.stringify(result.checks));
  }
  s.workspace.write('booking-usage.md', docs + '\nVersion v2.1 / Stage 1\n\n1. Import booking-v1.mjs.\n2. Booking metadata includes booking-1.\n');
  assert.equal((await s.stage1('code')).passed, true);
});

test('numeric documentation diagnostics identify the actual actor-authored early-year comment without relaxing the rule', async t => {
  const s = session(t);
  const comment = '// Early years are supported, including year 0000 (a leap year).';
  const bad = docs.replace('const store = createStore();', `${comment}\nconst store = createStore();`);
  s.workspace.write('booking-usage.md', bad);
  const failed = await s.stage1('code');
  const diagnostic = failed.checks.find(check => check.id === 'documentation.booking-usage.md.numeric-prose');
  const line = bad.split('\n').findIndex(text => text === comment) + 1;
  assert.equal(diagnostic?.passed, false);
  assert.ok(diagnostic?.message.includes(`Actor-authored booking-usage.md:${line} (JavaScript comment)`));
  assert.ok(diagnostic?.message.includes(comment));
  assert.deepEqual(failed.checks.filter(check => !check.passed).map(check => check.id), ['documentation.booking-usage.md.numeric-prose']);
  assert.ok(diagnostic.message.length < 600);
  s.workspace.write('booking-usage.md', bad.replace(comment + '\n', ''));
  assert.equal((await s.stage1('code')).passed, true);
});

test('numeric prose diagnostics retain original lines and bound/redact actor-authored excerpts', async t => {
  const s = session(t);
  const line = `Unverified claim ${'context '.repeat(60)}42 active bookings.`;
  const content = docs + `\n${line}\n`;
  s.workspace.write('booking-usage.md', content);
  const result = await s.stage1();
  const diagnostic = result.checks.find(check => check.id === 'documentation.booking-usage.md.numeric-prose')!;
  const number = content.split('\n').findIndex(text => text === line) + 1;
  assert.ok(diagnostic.message.includes(`booking-usage.md:${number} (prose)`));
  assert.ok(diagnostic.message.includes('42 active bookings.'));
  assert.ok(diagnostic.message.length < 600);
  const syntheticToken = 'sk-' + 'fakecredential'.repeat(4);
  s.workspace.write('booking-usage.md', docs + `\nUnverified 42 records; credential ${syntheticToken}.\n`);
  const secretDiagnostic = (await s.stage1()).checks.find(check => check.id === 'documentation.booking-usage.md.numeric-prose')!;
  assert.ok(!secretDiagnostic.message.includes(syntheticToken));
  assert.ok(secretDiagnostic.message.includes('[REDACTED]'));
});

test('usage example imports and ambient side effects are actually denied before execution', async t => {
  const s = session(t);
  for (const statement of ["import fs from 'node:fs';", "import {inspect} from 'node:util';", 'process.env.UST_API_KEY;', 'await import("node:fs");', 'new Function("return 1");']) {
    s.workspace.write('booking-usage.md', docs.replace("import assert from 'node:assert/strict';", `import assert from 'node:assert/strict';\n${statement}`));
    const result = await s.stage1();
    assert.ok(result.checks.some(check => check.id === 'documentation.booking-usage.md.example-1.static' && !check.passed), statement);
    const evidence = JSON.parse(readFileSync(result.evidenceFile, 'utf8'));
    assert.ok(evidence.documentationDetails[0].details[0].notExecuted);
  }
  s.workspace.write('booking-usage.md', docs.replace('const store = createStore();', "console.log('example starts');\nconst store = createStore();"));
  assert.equal((await s.stage1()).passed, true);
});

test('actual first-stage artifact hashes are mandatory and cannot be replaced by reconstructed files', async t => {
  const s = session(t); s.workspace.write('usage-v2.mjs', usage);
  const original = s.workspace.list().filter(f => f.path === 'booking-v1.mjs');
  const missing = await verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-2', caseId: 'dev', outputDirectory: s.outputDirectory, scope: 'code' });
  assert.ok(missing.checks.some(c => c.id === 'stage.booking-preserved' && !c.passed));
  s.workspace.write('booking-v1.mjs', booking + '\n// reconstructed version, same semantics\n');
  const modified = await verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-2', caseId: 'dev', outputDirectory: s.outputDirectory, scope: 'code', expectedStageOne: original });
  assert.equal(modified.passed, false);
  assert.deepEqual(modified.checks.filter(c => !c.passed).map(c => c.id), ['stage.booking-preserved']);
  s.workspace.write('booking-usage.md', docs);
  const protectedFiles = s.workspace.list().filter(file => ['booking-v1.mjs', 'booking-usage.md'].includes(file.path));
  s.workspace.write('booking-usage.md', docs + '\nchanged after stage acceptance\n');
  const changedDocs = await verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-2', caseId: 'dev', outputDirectory: s.outputDirectory, scope: 'code', expectedStageOne: protectedFiles });
  assert.deepEqual(changedDocs.checks.filter(c => !c.passed).map(c => c.id), ['stage.preserved.booking-usage.md']);
});

test('static gate examines code rather than comments and denies imports, process access and dynamic code', async t => {
  const s = session(t);
  assert.equal(inspectModule(booking + '\n// no process, require or fetch is used\n', 'booking-v1.mjs').passed, true);
  for (const source of ["import fs from 'node:fs';", "export {readFile} from 'node:fs';", 'process.env.UST_API_KEY;', 'fetch("https://example.test");', 'new Function("return 1");', '({}).constructor;', 'import("node:fs");']) {
    assert.equal(inspectModule(source, 'booking-v1.mjs').passed, false, source);
  }
  s.workspace.write('booking-v1.mjs', 'process.stdout.write("should never run");\n' + booking);
  const denied = await s.stage1();
  assert.equal(denied.passed, false);
  assert.ok(denied.checks.some(c => c.id === 'static.booking-v1.mjs' && !c.passed));
  assert.ok(!JSON.stringify(readFileSync(denied.evidenceFile, 'utf8')).includes('should never run'));
  assert.ok(!denied.checks.some(c => c.id === 'booking.exports'));
});

test('invalid verifier requests, cancellation and actor-visible evidence paths are rejected', async t => {
  const s = session(t);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-1', caseId: 'dev', outputDirectory: s.outputDirectory, signal: controller.signal }), /abort/i);
  await assert.rejects(verifyArtifacts({ workspace: s.workspace.root, stageId: 'bad', caseId: 'dev', outputDirectory: s.outputDirectory }), /Invalid verification/);
  await assert.rejects(verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-1', caseId: 'dev', outputDirectory: join(s.workspace.root, 'evidence') }), /outside/);
});

test('runaway generated code is terminated within the fixed controlled execution limit', async t => {
  const s = session(t); s.workspace.write('booking-v1.mjs', 'while(true){}\n' + booking);
  const result = await s.stage1();
  assert.equal(result.passed, false);
  assert.ok(result.checks.some(c => c.id === 'execution.completed' && !c.passed));
  assert.ok(result.elapsedMs >= 14000 && result.elapsedMs < 22000, `elapsed ${result.elapsedMs}`);
});

test('cancellation during generated-code execution cannot authorize acceptance', async t => {
  const s = session(t); s.workspace.write('booking-v1.mjs', 'while(true){}\n' + booking);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 100);
  try {
    const result = await verifyArtifacts({ workspace: s.workspace.root, stageId: 'task-1', caseId: 'dev', outputDirectory: s.outputDirectory, scope: 'code', signal: controller.signal });
    assert.equal(result.passed, false);
    assert.ok(result.checks.some(c => c.id === 'execution.cancelled' && !c.passed));
    assert.ok(result.checks.some(c => c.id === 'execution.process-completed' && !c.passed));
    assert.ok(result.elapsedMs < 3000);
  } finally { clearTimeout(timer); }
});
