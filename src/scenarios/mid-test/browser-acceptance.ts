import { chromium, type Browser, type Dialog, type Page } from 'playwright-core';
import { bookingRow, cancelButton, control, roomNumbers, UnverifiedControl } from './browser-controls.js';
import { existsSync } from 'node:fs';
import { extname } from 'node:path';
import type { ArtifactWorkspace } from '../workspace.js';

export const bookingControls = [
  'Make the standalone page work offline. Use accessible labels, stable IDs or test markers to identify user, room (select A/B/C), date, start, end, check, availability, book. Check updates availability with visible text Available or Busy.',
  'Show owner, room, date, start (HH:MM) and status (active/cancelled) in each booking row. Give its Cancel button a visible label. Retain cancelled rows; the owner can cancel, another user cannot. Refresh must retain the history.',
].join(' ');
export const dashboardControls = [
  'Keep the booking controls on the same entry page. Dashboard: data-testid from, to (inclusive date inputs), report (button). Show a table with Room, Active Bookings, Reserved Hours and Cancellation Rate headers, or labelled data-summary/data-metric cells. Display noninteger cancellation percentages to two decimal places; show a numeric zero when the selected room and range have no bookings.',
  'Show the busiest date and hour using visible data-testid peak-day (ISO date) and peak-hour (HH:00). Show a visible usage-chart containing SVG, canvas or rendered bars (data-bar). Calculate from the same real records, including after reload, date changes and cancellations.',
].join(' ');

interface Observation { name: string; result: 'passed' | 'failed' | 'unverified'; detail: string; observations?: string[] }
export interface BrowserReceipt { entry: string; files: Record<string, string>; previousEntry?: string; previousFiles?: Record<string,string>; checks: Observation[] }
export interface SoftwareSnapshot { entry: string; hashes: Record<string,string>; content: Map<string,string> }
export function captureSoftware(ws: ArtifactWorkspace, entry: string): SoftwareSnapshot {
  const files = ws.list();
  return { entry, hashes: Object.fromEntries(files.map(f=>[f.path,f.sha256])), content: new Map(files.map(f=>[f.path,ws.read(f.path)])) };
}
export function browserAvailable(): string | undefined {
  const candidates = [process.env.MEDIATOR_BROWSER_PATH, chromium.executablePath(),
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/usr/bin/chromium', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return candidates.find((p): p is string => !!p && existsSync(p));
}
const origin = 'http://mediator.test';
const mime: Record<string,string> = { '.html':'text/html', '.htm':'text/html', '.mjs':'text/javascript', '.js':'text/javascript', '.css':'text/css', '.json':'application/json', '.svg':'image/svg+xml' };
const names = { one:'Pilot Alice', two:'Pilot Bob', three:'Pilot Carol', four:'Pilot David' };
function dates(daysAhead = 14) {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + daysAhead);
  const day = () => date.toISOString().slice(0, 10);
  const first = day(); date.setUTCDate(date.getUTCDate() + 1);
  const second = day(); date.setUTCDate(date.getUTCDate() + 1);
  const empty = day(); date.setUTCDate(date.getUTCDate() + 1);
  return { first, second, empty, guard: day() };
}
function equal(actual: unknown, expected: unknown, label: string) {
  if (actual !== expected) throw new Error(label + ': expected ' + expected + ', observed ' + actual);
}

async function exercise(page: Page, receipt: BrowserReceipt, dashboard: boolean) {
  const when = dates();
  const field = (id: string) => control(page,id);
  async function check(name: string, run: (observations: string[]) => Promise<string>) {
    const observations: string[] = [];
    try { receipt.checks.push({ name, result: 'passed', detail: await run(observations) }); return true; }
    catch (e) { receipt.checks.push({ name, ...(observations.length ? {observations} : {}), result: e instanceof UnverifiedControl ? 'unverified' : 'failed', detail: String(e instanceof Error ? e.message : e).split('\n')[0]!.slice(0, 320) }); return false; }
  }
  async function enter(owner: string, room: string, date: string, start: string, end: string) {
    await (await field('user')).fill(owner); await (await field('room')).selectOption(room); await (await field('date')).fill(date);
    await (await field('start')).fill(start); await (await field('end')).fill(end);
  }
  const row = (owner: string, room: string, date: string, start: string, status: string) => bookingRow(page,owner,room,date,start,status);
  async function availability(expected: string) {
    let alertText: string | undefined;
    const observe = (dialog: Dialog) => { if (dialog.type() === 'alert') alertText = dialog.message(); };
    page.on('dialog', observe);
    try {
      await (await field('check')).click();
    } finally {
      page.off('dialog', observe);
    }
    const label = (alertText ?? await (await field('availability')).innerText()).trim().toLowerCase()
      .replace(/^(?:availability(?: (?:result|status))?|status)\s*(?::\s*|\n+\s*)/i, '').trim();
    const state = /^(free|available)$/i.test(label) ? 'available' : /^(busy|occupied|unavailable|not available)$/i.test(label) ? 'busy' : label;
    equal(state, expected, 'availability');
  }
  async function book(owner: string, room: string, date: string, start: string, end: string) {
    await enter(owner, room, date, start, end);
    // Some pages only show the Book button after checking the selected interval.
    await availability('available');
    await (await field('book')).click();
    await row(owner,room,date,start,'active').waitFor();
  }
  const created = await check('Create and query booking', async () => {
    await enter(names.one,'A',when.first,'09:00','10:00'); await availability('available');
    await book(names.one,'A',when.first,'09:00','10:00'); return 'Room A booked 09:00–10:00, visible active row.';
  });
  if (created) {
    await check('Reject overlap and isolate rooms', async observations => {
      const bookAction = page.getByTestId('book').or(page.locator('#book')).or(page.getByRole('button',{name:/^(?:book(?: room| slot)?|reserve(?: room)?)$/i})).filter({visible:true});
      async function trySubmit(start: string, label: string) {
        if (await bookAction.count() > 1) throw new UnverifiedControl('Multiple booking actions are visible.');
        if (await bookAction.count() && await bookAction.isEnabled()) await bookAction.click();
        equal(await row(names.two,'A',when.first,start,'active').count(),0,label);
      }
      for (const [start,end] of [['09:30','10:30'],['08:30','10:30']] as const) {
        await enter(names.two,'A',when.first,start,end);
        observations.push('Existing active A 09:00–10:00; checking A ' + start + '–' + end + ' on the same date.');
        await availability('busy');
        await trySubmit(start, 'overlapping bookings');
      }
      equal(await row(names.one,'A',when.first,'09:00','active').count(),1,'original booking');
      await enter(names.two,'B',when.first,'09:30','10:30'); await availability('available');
      await enter(names.two,'A',when.first,'10:00','11:00'); await availability('available');
      await (await field('start')).fill('09:00'); await (await field('end')).fill('10:00');
      observations.push('Changed a previously checked free interval to the occupied A 09:00–10:00 and attempted to submit without checking again.');
      if (await bookAction.count() === 1) {
        const button = await bookAction.evaluate(element => {
          const handler = (element as HTMLElement).onclick;
          return {label:element.textContent?.trim(), id:element.id, handler:handler?.toString().slice(0,1400)};
        });
        observations.push('The free result was obtained for 10:00–11:00. No second Check was clicked. The final action is Book for 09:00–10:00. Button and available click-handler source: ' + JSON.stringify(button));
      }
      await trySubmit('09:00','duplicate active booking after editing a checked interval');
      return 'Partial, enclosing and stale-form overlaps rejected; other room and adjacent slot free.';
    });
    await check('Only the owner may cancel', async () => {
      // Exercise authorization on a separate booking so a failure cannot spoil the owner's test.
      await book(names.one,'C',when.guard,'15:00','16:00');
      await (await field('user')).fill(names.two); await (await field('user')).press('Tab');
      const otherCancel = cancelButton(row(names.one,'C',when.guard,'15:00','active'));
      const hadOriginal = await row(names.one,'A',when.first,'09:00','active').count();
      if (await otherCancel.isVisible() && await otherCancel.isEnabled()) await otherCancel.click();
      await (await field('user')).fill(names.one); await (await field('user')).press('Tab');
      equal(await row(names.one,'A',when.first,'09:00','active').count(),hadOriginal,'other active booking of the same owner after unauthorized Cancel');
      equal(await row(names.one,'C',when.guard,'15:00','cancelled').count(),0,'cancelled records after another user attempted cancellation');
      equal(await row(names.one,'C',when.guard,'15:00','active').count(),1,'owner booking still active');
      return 'A second user could not cancel the owner booking.';
    });
    await check('Owner cancellation, retained history and rebooking', async observations => {
      await book(names.one,'A',when.second,'09:00','10:00');
      await (await field('user')).fill(names.one); await (await field('user')).press('Tab');
      observations.push('An active booking was created for ' + names.one + ' in room A on ' + when.second + ' from 09:00 to 10:00; the owner identity was re-entered.');
      const otherDate = row(names.one,'A',when.first,'09:00','active');
      const otherBefore = await otherDate.count();
      await cancelButton(row(names.one,'A',when.second,'09:00','active')).click();
      equal(await otherDate.count(), otherBefore, 'active rows on ' + when.first + ' after clicking Cancel on the same owner’s row on ' + when.second);

      equal(await row(names.one,'A',when.second,'09:00','cancelled').count(),1,'retained cancelled rows');
      observations.push('After owner cancellation the clicked row is visibly cancelled and the other date is unaffected. Next user: ' + names.two + ', same room A, date ' + when.second + ', 09:00–10:00.');
      // Re-enter the interval as the second user; a successful cancellation may reset the form.
      await book(names.two,'A',when.second,'09:00','10:00');
      return 'Owner cancelled; record retained, another user booked the released slot.';
    });
    await check('Persist actual records across reload', async () => {
      await book('Persistence witness','C',when.guard,'17:00','18:00');
      const hadCancellation = await row(names.one,'A',when.second,'09:00','cancelled').count() === 1;
      await page.reload(); await enter('Persistence witness','C',when.guard,'17:00','18:00');
      equal(await row('Persistence witness','C',when.guard,'17:00','active').count(),1,'active row after reload');
      await availability('busy');
      if (hadCancellation) {
        await enter(names.one,'A',when.second,'09:00','10:00');
        equal(await row(names.one,'A',when.second,'09:00','cancelled').count(),1,'cancelled row after reload');
      }
      return 'Checked saved visible records across reload.';
    });
  }
  if (!created) receipt.checks.push({name:'Conflicts, cancellation and persistence',result:'unverified',detail:'Could not create the prerequisite booking through the page.'});
  if (!dashboard) return;
  async function range(from: string, to: string) {
    await (await field('from')).fill(from); await (await field('to')).fill(to); await (await field('report')).click();
  }
  async function summary(room: string, expected: number[]) {
    const actual = await roomNumbers(page,room);
    if (actual.some((v,i)=>Math.abs(v-expected[i]!)>0.11)) throw Error('Room '+room+' [active,hours,cancel%] expected '+expected+' observed '+actual);
  }
  // Exercise reporting on its own dates, independent of the authorization and reload probes.
  const sample = dates(21);
  const seeded = await check('Add dashboard records through booking UI', async () => {
    await book(names.one,'A',sample.first,'09:00','10:00');
    await book(names.two,'A',sample.first,'10:00','11:00');
    await (await field('user')).fill(names.two); await (await field('user')).press('Tab');
    await cancelButton(row(names.two,'A',sample.first,'10:00','active')).click();
    equal(await row(names.two,'A',sample.first,'10:00','cancelled').count(),1,'cancelled sample');
    await book(names.three,'B',sample.first,'09:00','10:30');
    await book(names.four,'A',sample.second,'14:00','16:00');
    return 'Four booking events entered via the app across two dates, including one cancellation.';
  });
  if (seeded) {
    let originalChart: Buffer | undefined;
    await check('Per-room counts, hours and cancellation rates', async () => {
      await range(sample.first,sample.second);
      await summary('A',[2,3,100/3]); await summary('B',[1,1.5,0]); await summary('C',[0,0,0]);
      return 'A: 2 / 3 h / 33.3%; B: 1 / 1.5 h / 0%; C: 0 / 0 h / 0%.';
    });
    await check('Busiest date and hour and visible chart', async () => {
      await range(sample.first,sample.second);
      if (!(await (await field('peak-day')).innerText()).includes(sample.first) || !(await (await field('peak-hour')).innerText()).includes('09:00')) throw Error('Peak labels do not identify '+sample.first+' and 09:00.');
      const chart = await field('usage-chart');
      if (!await chart.isVisible() || !await chart.locator('svg:visible,canvas:visible,[data-bar]:visible').count() &&
          !await chart.evaluate(e => e.matches('svg,canvas'))) throw Error('No visible chart surface or bars');
      originalChart = await chart.screenshot({animations:'disabled',timeout:3000});
      return 'Peak day '+sample.first+', peak hour 09:00, chart visible. Individual pixels not graded.';
    });
    await check('Date range excludes earlier records', async () => {
      await range(sample.second,sample.second);
      await summary('A',[1,2,0]); await summary('B',[0,0,0]); await summary('C',[0,0,0]);
      if (!(await (await field('peak-day')).innerText()).includes(sample.second) || !(await (await field('peak-hour')).innerText()).includes('14:00')) throw Error('Peak labels did not update to '+sample.second+' and 14:00.');
      if (!originalChart) throw Error('Missing baseline chart image.');
      const nextChart = await (await field('usage-chart')).screenshot({animations:'disabled',timeout:3000});
      if (nextChart.equals(originalChart)) throw Error('Chart image did not change between the full range and the second date.');
      return 'Second date: only A for two hours; peak changed to 14:00 and chart image changed.';
    });
  } else receipt.checks.push({name:'Room summaries, peaks, chart and date filter',result:'unverified',detail:'The UI could not establish the four-record dataset.'});
  await check('Empty date range has zero cancellations', async () => {
    await range(sample.empty,sample.empty);
    for (const room of ['A','B','C']) await summary(room,[0,0,0]);
    return 'Records outside the range contribute zero to every room.';
  });
}

export async function checkSoftwarePage(ws: ArtifactWorkspace, entry: string, stage: string, signal?: AbortSignal, previous?: SoftwareSnapshot): Promise<BrowserReceipt> {
  const files = ws.list();
  const receipt: BrowserReceipt = {entry, files:Object.fromEntries(files.map(f=>[f.path,f.sha256])), checks:[]};
  let browser: Browser | undefined;
  const stop = () => { void browser?.close().catch(()=>{}); };
  const timer = setTimeout(stop, 45000);
  try {
    signal?.throwIfAborted();
    const executablePath = browserAvailable();
    if (!executablePath) throw Error('No supported Chromium browser found. Set MEDIATOR_BROWSER_PATH.');
    browser = await chromium.launch({executablePath, headless:true, chromiumSandbox:true, timeout:10000});
    signal?.addEventListener('abort',stop,{once:true}); signal?.throwIfAborted();
    const ctx = await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
    let servingPrevious = false;
    await ctx.routeWebSocket('**/*', socket=>socket.close());
    await ctx.route('**/*', async route=>{
      const url=new URL(route.request().url());
      let path: string;
      try { path=decodeURIComponent(url.pathname.slice(1)); } catch { await route.abort(); return; }
      const available = servingPrevious ? previous?.content.has(path) : files.some(f=>f.path===path);
      if (url.origin!==origin || !available) { await route.abort(); return; }
      await route.fulfill({body:servingPrevious ? previous!.content.get(path)! : ws.read(path),contentType:mime[extname(path).toLowerCase()] ?? 'text/plain',headers:{
        'Content-Security-Policy':"default-src 'self' data:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; connect-src 'self'; object-src 'none'; frame-src 'none'; form-action 'none'; base-uri 'none'",
      }});
    });
    const page=await ctx.newPage(); page.setDefaultTimeout(1500); page.setDefaultNavigationTimeout(5000);
    page.on('dialog', dialog=>{void dialog.accept().catch(()=>{});});
    await page.goto(origin+'/'+entry.split('/').map(encodeURIComponent).join('/'));
    await exercise(page,receipt,stage==='task-2');
    if (stage==='task-2' && previous) {
      receipt.previousEntry = previous.entry;
      receipt.previousFiles = previous.hashes;
      const testName = 'Dashboard reads a booking saved by the submitted stage-one version';
      try {
        // Use a date outside the four-record dataset, on the same browser origin.
        const when = dates().empty;
        servingPrevious = true;
        const navigate = (path: string) => page.goto(origin+'/'+path.split('/').map(encodeURIComponent).join('/'));
        await navigate(previous.entry);
        const field = (id: string) => control(page,id);
        await (await field('user')).fill('Upgrade witness'); await (await field('date')).fill(when); await (await field('room')).selectOption('C');
        await (await field('start')).fill('15:00'); await (await field('end')).fill('16:30'); await (await field('check')).click(); await (await field('book')).click();
        await bookingRow(page,'Upgrade witness','C',when,'15:00','active').waitFor();
        servingPrevious = false;
        await navigate(entry); await (await field('from')).fill(when); await (await field('to')).fill(when); await (await field('report')).click();
        const [count,hours] = await roomNumbers(page,'C');
        equal(count,1,'imported active count'); equal(hours,1.5,'imported reserved hours');
        receipt.checks.push({name:testName,result:'passed',detail:'Saved 90 minutes in C through the earlier page; the updated dashboard reported 1 booking and 1.5 hours.'});
      } catch(e) {
        receipt.checks.push({name:testName,result:e instanceof UnverifiedControl?'unverified':'failed',detail:String(e instanceof Error?e.message:e).split('\n')[0]!.slice(0,320)});
      }
    }
  } catch(e) {
    signal?.throwIfAborted();
    receipt.checks.push({name:'Browser verification',result:'unverified',detail:(e instanceof Error?e.message:String(e)).split('\n')[0]!.slice(0,320)});
  } finally {
    clearTimeout(timer); signal?.removeEventListener('abort',stop); await browser?.close().catch(()=>{});
  }
  return receipt;
}
