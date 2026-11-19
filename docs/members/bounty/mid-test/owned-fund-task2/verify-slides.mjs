import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFile } from 'node:fs/promises';

const [deck, output] = process.argv.slice(2).map(path => resolve(path));
const { chromium } = createRequire(import.meta.url)(process.env.COURSE_PLAYWRIGHT || 'playwright');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const context = await browser.newContext({ offline: true, viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const remoteRequests = [], errors = [];
  page.on('request', request => {
    if (/^https?:/.test(request.url())) remoteRequests.push(request.url());
  });
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(pathToFileURL(deck).href);
  const slides = page.locator('section.slide');
  const counter = page.locator('#counter');
  const count = await slides.count();
  assert.ok(count >= 2);
  const traversed = { forward: [], backward: [] };
  async function check(index, direction) {
    await page.waitForFunction(({ index, count }) => document.querySelector('#counter')?.textContent.trim() === (index + 1) + ' / ' + count, { index, count });
    const active = await slides.evaluateAll(items => items.map((item, i) => ({ i, visible: !!item.getClientRects().length })).filter(item => item.visible).map(item => item.i));
    assert.deepEqual(active, [index]);
    await page.waitForFunction(index => {
      const slide = document.querySelectorAll('section.slide')[index];
      return Number(getComputedStyle(slide).opacity) === 1;
    }, index);
    const title = await slides.nth(index).locator('h1, h2, h3').first().innerText();
    assert.ok(title.trim());
    traversed[direction].push({ page: index + 1, title });
    if (direction === 'forward') {
      assert.ok(await page.locator('#prev').isVisible());
      assert.ok(await page.locator('#next').isVisible());
      await page.screenshot({ path: join(output, 'slide-' + String(index + 1).padStart(2, '0') + '.png') });
    }
  }
  for (let index = 0; index < count; index++) {
    if (index) await page.locator('#next').click();
    await check(index, 'forward');
  }
  for (let index = count - 2; index >= 0; index--) {
    await page.locator('#prev').click();
    await check(index, 'backward');
  }
  assert.deepEqual(errors, []);
  assert.deepEqual(remoteRequests, []);
  await writeFile(join(output, 'offline-browser-results.json'), JSON.stringify({ passed: true, deck, browserVersion: browser.version(), count, traversed, errors, remoteRequests }, null, 2) + '\n');
} finally {
  await browser.close();
}
