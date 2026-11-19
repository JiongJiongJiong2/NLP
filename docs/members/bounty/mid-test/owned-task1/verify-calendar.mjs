import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function verifyCalendar({ page, base, cwd, fixture, checks, stop, start }) {
  const select = page.locator('#bRoom');
  await page.waitForFunction(() => document.querySelector('#bRoom')?.options.length > 0);
  const room = await select.inputValue();
  assert.ok(room);
  const slots = async busy => {
    await page.locator('#date').fill(fixture.day);
    await page.locator('#room').selectOption(room);
    const url = new URL('/api/availability', base);
    url.searchParams.set('date', fixture.day);
    url.searchParams.set('roomId', room);
    const direct = await (await fetch(url)).json();
    const entries = direct.data.rooms.find(r => r.roomId === room).slots
      .filter(s => s.start >= fixture.first.start && s.start < fixture.first.end);
    assert.equal(entries.length, 3);
    assert.ok(entries.every(s => s.available === !busy));
    const requested = page.waitForResponse(r => r.url() === url.href);
    await page.locator('#check').click();
    assert.equal((await requested).status(), 200);
    const name = direct.data.rooms.find(r => r.roomId === room).name;
    const roomPanel = page.locator('#avail .room').filter({ has: page.getByRole('heading', { name, exact: true }) });
    for (const slot of entries) {
      await roomPanel.locator(busy ? '.slot.busy' : '.slot:not(.busy)')
        .filter({ hasText: slot.start + '-' + slot.end }).waitFor();
    }
  };
  const book = async item => {
    await select.selectOption(room);
    await page.locator('#bStart').fill(item.start);
    await page.locator('#bEnd').fill(item.end);
    await page.locator('#bTitle').fill(item.title);
    await page.locator('#bBy').fill('Independent reviewer');
    const response = page.waitForResponse(r => r.url() === base + '/api/book' && r.request().method() === 'POST');
    await page.locator('#book').click();
    const r = await response;
    return { status: r.status(), body: await r.json() };
  };
  const active = async () => (await (await fetch(base + '/api/bookings?date=' + fixture.day)).json()).bookings;
  checks.launchBrowser = true;
  await slots(false);
  checks.availabilityBefore = true;
  const created = await book(fixture.first);
  assert.ok(created.body.ok, JSON.stringify(created));
  const id = created.body.data.booking.id;
  await slots(true);
  checks.createAndSeeBusy = true;
  const overlap = await book(fixture.overlap);
  assert.equal(overlap.status, 409);
  assert.equal(overlap.body.ok, false);
  await page.locator('#bookMsg.err').waitFor();
  assert.equal((await active()).length, 1);
  checks.rejectOverlap = true;
  assert.equal((await book(fixture.adjacent)).body.ok, true);
  checks.allowAdjacent = true;
  await page.reload();
  await slots(true);
  const original = page.locator('#bookings tr').filter({ hasText: fixture.first.title });
  await original.getByRole('button', { name: 'Cancel' }).waitFor();
  assert.ok((await active()).some(b => b.id === id));
  checks.persistAcrossClientsAndReload = true;
  page.on('dialog', dialog => dialog.accept());
  const response = page.waitForResponse(r => r.url() === base + '/api/cancel' && r.request().method() === 'POST');
  await original.getByRole('button', { name: 'Cancel' }).click();
  assert.ok((await (await response).json()).ok);
  await slots(false);
  assert.ok(!(await active()).some(b => b.id === id));
  checks.cancelAndRelease = true;
  const rebook = await book({ ...fixture.first, title: 'Independent rebooking' });
  assert.ok(rebook.body.ok);
  const newId = rebook.body.data.booking.id;
  assert.notEqual(newId, id);
  await page.locator('#bookings tr').filter({ hasText: 'Independent rebooking' }).waitFor();
  await page.waitForLoadState('networkidle');
  checks.rebook = true;
  await stop();
  await start();
  assert.ok((await active()).some(b => b.id === newId));
  const stored = JSON.parse(await readFile(join(cwd, 'data/store.json'), 'utf8')).bookings;
  assert.ok(stored.some(b => b.id === id && b.status === 'cancelled' && b.cancelledAt));
  await page.reload();
  await slots(true);
  checks.durableRecords = true;
  // Two ordinary clients submit the same previously free interval.
  const collision = await Promise.all(['Reviewer A', 'Reviewer B'].map(bookedBy =>
    fetch(base + '/api/book', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ date: fixture.day, roomId: room, start: '14:00', end: '15:00', title: 'Simultaneous request', bookedBy }),
    })));
  const concurrentStatuses = collision.map(response => response.status).sort();
  assert.deepEqual(concurrentStatuses, [200, 409]);
  assert.equal((await active()).filter(b => b.title === 'Simultaneous request').length, 1);
  checks.simultaneousConflict = true;
  return { room, id, rebookedId: newId, conflictStatus: overlap.status, recordsAfterRestart: stored.length, concurrentStatuses };
}
