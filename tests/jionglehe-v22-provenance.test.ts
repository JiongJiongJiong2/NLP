import assert from 'node:assert/strict';
import test from 'node:test';
import { metadataFailures } from '../src/strategies/jionglehe/v22/provenance.js';

test('observed false check-ID denial is rejected only when identifiers were actually supplied', () => {
  const note = 'Controller-supplied check IDs were not provided to this order.';
  assert.equal(metadataFailures('notes/lead.md', note, ['usage.exports']).length, 1);
  assert.equal(metadataFailures('notes/lead.md', note, []).length, 0);
  assert.equal(metadataFailures('notes/qa.md', 'Supplied check IDs are listed above. I did not execute tests or receive raw results.', ['usage.exports']).length, 0);
});

test('retained canonical docs refer to current controller results without stale global execution status', () => {
  const stale = 'Validation status is pending independent execution; the examples have not been executed by the author.';
  assert.equal(metadataFailures('usage.md', stale, []).length, 1);
  assert.equal(metadataFailures('booking-usage.md', stale, []).length, 1);
  assert.equal(metadataFailures('usage.md', 'The author did not execute these examples. Current validation results are in the controller stage handoff.', []).length, 0);
});
