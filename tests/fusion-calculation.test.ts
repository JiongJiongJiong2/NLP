import assert from 'node:assert/strict';
import test from 'node:test';
import { createVerifiedCalculationTool, type CalculationReceipt } from '../src/collaboration/verified-calculation.js';

const inputs = [
  { name: 'usable', value: 18, source: 'synthetic-inventory.txt, usable row' },
  { name: 'received', value: 24, source: 'synthetic-inventory.txt, received row' },
  { name: 'hundred', value: 100, source: 'percentage conversion constant' },
];

test('worker receives computed results and the recorder gets source locators, operations and call identity', async () => {
  const receipts: CalculationReceipt[] = [];
  let claims = 0;
  const tool = createVerifiedCalculationTool(() => { claims++; }, receipt => receipts.push(receipt));
  const steps = [
    { name: 'fraction', operation: 'ratio', operands: ['usable', 'received'] },
    { name: 'percent', operation: 'product', operands: ['fraction', 'hundred'] },
  ];
  const response = await tool.execute('fixture-call', { inputs, steps });
  assert.equal(claims, 1);
  assert.deepEqual(receipts, [{
    toolCallId: 'fixture-call', arithmetic: 'IEEE-754 binary64', inputs,
    steps: [{ ...steps[0], value: 0.75 }, { ...steps[1], value: 75 }],
  }]);
  assert.deepEqual(response.details, receipts[0]);
  assert.deepEqual(response.content, [{ type: 'text', text: '[{"name":"fraction","value":0.75},{"name":"percent","value":75}]' }]);
});

test('invalid numerical claims, unknown operations and unbounded inputs do not produce receipts', async () => {
  const receipts: CalculationReceipt[] = [];
  const tool = createVerifiedCalculationTool(() => {}, receipt => receipts.push(receipt));
  const steps = [{ name: 'result', operation: 'ratio', operands: ['usable', 'received'] }];
  const cases = [
    { inputs: [...inputs, inputs[0]], steps },
    { inputs: [{ ...inputs[0], value: Infinity }, ...inputs.slice(1)], steps },
    { inputs: [{ ...inputs[0], source: ' ' }, ...inputs.slice(1)], steps },
    { inputs: [inputs[0], { ...inputs[1], value: 0 }], steps },
    { inputs, steps: [{ ...steps[0], operands: ['received'] }] },
    { inputs, steps: [{ ...steps[0], operands: ['notYetComputed', 'received'] }] },
    { inputs, steps: [{ ...steps[0], operation: 'exec' }] },
    { inputs, steps: [{ ...steps[0], name: 'usable' }] },
    { inputs: [{ ...inputs[0], value: 1e308 }], steps: [{ name: 'huge', operation: 'product', operands: ['usable', 'usable'] }] },
    { inputs, steps: Array.from({ length: 65 }, () => steps[0]) },
  ];
  for (const bad of cases) await assert.rejects(tool.execute('invalid', bad));
  assert.equal(receipts.length, 0);
});

test('calculation obeys ownership and cancellation and fails if the evidence recorder fails', async () => {
  const calculation = { inputs, steps: [{ name: 'sum', operation: 'sum', operands: ['usable', 'received'] }] };
  const forbidden = createVerifiedCalculationTool(() => { throw Error('No active claim'); }, () => assert.fail());
  await assert.rejects(forbidden.execute('denied', calculation), /No active claim/);
  const allowed = createVerifiedCalculationTool(() => {}, () => { throw Error('Evidence unavailable'); });
  await assert.rejects(allowed.execute('cancelled', calculation, AbortSignal.abort()), /abort/i);
  await assert.rejects(allowed.execute('unrecorded', calculation), /Evidence unavailable/);
});
