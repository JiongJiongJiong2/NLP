import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { extractInstalledSearchResponse } from '../src/strategies/jionglehe/teacher-full/installed-search.js';

test('installed search transport preserves result order, exact URLs and snippets without reading an answer into them', () => {
  const result = extractInstalledSearchResponse({ content: [{ type: 'text', text:
    'Second title (https://example.test/b?q=2)\n【fake0】 [wordlim: 200] Crawled: today; observed snippet B\n\nFull page not copied.\n---\nFirst title (https://example.test/a)\n【fake1】 [wordlim: 200] Published: yesterday; observed snippet A\n' }] }, 2);
  assert.deepEqual(result.results, [
    { title: 'Second title', url: 'https://example.test/b?q=2', snippet: 'Crawled: today; observed snippet B' },
    { title: 'First title', url: 'https://example.test/a', snippet: 'Published: yesterday; observed snippet A' },
  ]);
  assert.equal(extractInstalledSearchResponse({ content: [{ type: 'text', text: 'Title (https://example.test)\n【fake】 observed' }] }, 1).results.length, 1);
});
test('a search failure or unknown response layout cannot become fabricated research evidence', () => {
  assert.throws(() => extractInstalledSearchResponse({ isError: true, content: [] }, 3));
  assert.throws(() => extractInstalledSearchResponse({ content: [{ type: 'text', text: 'No matching records' }] }, 3));
});
