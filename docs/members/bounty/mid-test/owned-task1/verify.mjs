import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';
import { verifyCalendar } from './verify-calendar.mjs';

// Exercise the frozen application from a clean copy, using its actual browser and HTTP interfaces.
const source = resolve(process.argv[2]);
const temp = await mkdtemp(join(tmpdir(), 'task1-independent-'));
const cwd = join(temp, 'app');
await cp(source, cwd, { recursive: true });
const calendar = existsSync(join(cwd, 'server.mjs'));
const entry = calendar ? 'server.mjs' : 'server.js';
const fixture = JSON.parse(await readFile(new URL('../software-cases.json', import.meta.url), 'utf8'))['task-1'];
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.COURSE_PLAYWRIGHT || 'playwright');
const unused = createServer();
unused.listen(0, '127.0.0.1');
await once(unused, 'listening');
const port = unused.address().port;
await new Promise(resolve => unused.close(resolve));
const base = 'http://127.0.0.1:' + port;
const checks = {};
let server, browser;
const evidence = {
  source, command: 'node ' + entry, node: process.version, date: fixture.day,
  database: process.env.COURSE_DB_FILE ? 'explicit BOOKING_DB in test directory' : 'documented default',
  checks, observations: {},
};

async function start() {
  let errors = '';
  const env = { PATH: process.env.PATH, PORT: String(port), TZ: 'UTC', TMPDIR: temp };
  if (process.env.COURSE_DB_FILE) env.BOOKING_DB = join(temp, 'custom-bookings.db');
  server = spawn(process.execPath, [entry], { cwd, env, stdio: ['ignore', 'ignore', 'pipe'] });
  server.stderr.on('data', chunk => { errors += chunk; });
  for (let i = 0; i < 100; i++) {
    if (server.exitCode !== null) throw Error('Documented startup failed: ' + errors.slice(-1000));
    if (await fetch(base + (calendar ? '/api/config' : '/api/health')).then(r => r.ok, () => false)) return;
    await sleep(100);
  }
  throw Error('Startup timed out');
}
async function stop() {
  if (!server || server.exitCode !== null || server.signalCode !== null) return;
  const stopped = once(server, 'exit');
  server.kill('SIGTERM');
  await stopped;
}

try {
  await start();
  browser = await chromium.launch({ channel: 'chrome', headless: true });
  const page = await browser.newPage({ timezoneId: 'UTC' });
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  await page.goto(base);
  if (calendar) {
    evidence.observations = await verifyCalendar({ page, base, cwd, fixture, checks, stop, start });
  } else {
  const roomSelect = page.locator('#bkRoom');
  await page.waitForFunction(() => document.querySelector('#bkRoom')?.options.length > 0);
  const room = await roomSelect.inputValue();
  assert.ok(room);
  checks.launchBrowser = true;
  const local = value => fixture.day + 'T' + value;
  async function book(item) {
    await roomSelect.selectOption(room);
    await page.locator('#bkStart').fill(local(item.start));
    await page.locator('#bkEnd').fill(local(item.end));
    await page.locator('#bkTitle').fill(item.title);
    await page.locator('#bkBy').fill('Independent reviewer');
    const response = page.waitForResponse(r => r.url() === base + '/api/bookings' && r.request().method() === 'POST');
    await page.locator('#bkBtn').click();
    const r = await response;
    return { status: r.status(), body: await r.json() };
  }
  async function availability(available) {
    await page.locator('#avRoom').selectOption(room);
    await page.locator('#avStart').fill(local(fixture.first.start));
    await page.locator('#avEnd').fill(local(fixture.first.end));
    const response = page.waitForResponse(r => r.url().startsWith(base + '/api/availability?'));
    await page.locator('#avBtn').click();
    const r = await response;
    const body = await r.json();
    assert.equal(body.rooms.length, 1);
    assert.equal(body.rooms[0].available, available);
    await page.locator(available ? '#avResult .free' : '#avResult .busy').waitFor();
  }
  await availability(true);
  checks.availabilityBefore = true;
  const created = await book(fixture.first);
  assert.ok(created.body.ok, JSON.stringify(created));
  const id = created.body.booking.id;
  await availability(false);
  checks.createAndSeeBusy = true;
  const overlap = await book(fixture.overlap);
  assert.equal(overlap.status, 409);
  await page.locator('#bkMsg.err').waitFor();
  checks.rejectOverlap = true;
  const adjacent = await book(fixture.adjacent);
  assert.ok(adjacent.body.ok, JSON.stringify(adjacent));
  checks.allowAdjacent = true;
  await page.reload();
  const original = page.locator('#listResult tr').filter({ hasText: fixture.first.title });
  await original.getByRole('button', { name: 'Cancel' }).waitFor();
  const current = async () => (await (await fetch(base + '/api/bookings')).json()).bookings;
  assert.equal((await current()).find(b => b.id === id)?.status, 'active');
  checks.persistAcrossClientsAndReload = true;
  const cancelled = page.waitForResponse(r => r.url().endsWith('/cancel') && r.request().method() === 'POST');
  await original.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await (await cancelled).json()).ok, true);
  await availability(true);
  checks.cancelAndRelease = true;
  const rebook = await book({ ...fixture.first, title: 'Independent rebooking' });
  assert.ok(rebook.body.ok, JSON.stringify(rebook));
  assert.notEqual(rebook.body.booking.id, id);
  checks.rebook = true;
  await stop();
  await start();
  const afterRestart = await current();
  const old = afterRestart.find(b => b.id === id);
  assert.equal(old?.status, 'cancelled');
  assert.ok(old.cancelledAt);
  assert.equal(afterRestart.find(b => b.id === rebook.body.booking.id)?.status, 'active');
  checks.durableRecords = true;
  assert.deepEqual(pageErrors, []);
  evidence.observations = { room, id, rebookedId: rebook.body.booking.id, conflictStatus: overlap.status, recordsAfterRestart: afterRestart.length };
  }
  assert.deepEqual(pageErrors, []);
  evidence.passed = true;
} catch (error) {
  evidence.passed = false;
  evidence.error = String(error);
  process.exitCode = 1;
} finally {
  await browser?.close();
  await stop();
  console.log(JSON.stringify(evidence, null, 2));
}
