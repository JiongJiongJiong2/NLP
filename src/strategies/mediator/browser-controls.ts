import type { Locator, Page } from 'playwright-core';

export class UnverifiedControl extends Error {}

const names: Record<string, RegExp> = {
  user: /^(?:user(?:\s*name)?|your name|booked by|owner):?$/i,
  room: /^(?:meeting )?room:?$/i, date: /^(?:booking )?date:?$/i,
  start: /^start(?: time)?:?$/i, end: /^end(?: time)?:?$/i,
  from: /^(?:from(?: date)?|start date):?$/i, to: /^(?:to(?: date)?|end date):?$/i,
  check: /^(?:check(?: availability)?|find available rooms)$/i,
  book: /^(?:book(?: room| slot)?|reserve(?: room)?)$/i, report: /^(?:generate report|report|update dashboard|apply(?: range)?)$/i,
  availability: /^(?:availability|availability status):?$/i,
  'peak-day': /^(?:peak|busiest) day:?$/i, 'peak-hour': /^(?:peak|busiest) hour:?$/i,
  'usage-chart': /^(?:usage chart|room usage|usage by room)$/i,
};

function columnHeaders(table: Locator) {
  return table.getByRole('columnheader').or(table.locator(':scope > thead > tr > th, :scope > tbody > tr:first-child > th[scope="col"]'));
}

async function choose(candidates: Locator[], description: string): Promise<Locator> {
  for (const candidate of candidates) {
    if (await candidate.count() === 1) return candidate;
  }
  throw new UnverifiedControl('Cannot uniquely identify ' + description + ' from its test marker, ID or accessible name.');
}

export async function control(page: Page, key: string): Promise<Locator> {
  const name = names[key]!;
  const candidates = [page.getByTestId(key), page.locator('#'+key)];
  if (['check','book','report'].includes(key)) candidates.push(page.getByRole('button',{name}));
  else candidates.push(page.getByLabel(name),page.getByPlaceholder(name));
  if (key === 'usage-chart') candidates.push(page.getByTestId('usage-chart-day'), page.getByTestId('usage-chart-hour'), page.getByRole('img', {name:/^(?:bar )?chart.*(?:room|booking|usage)/i}));
  if (key === 'availability') candidates.push(page.locator('#availabilityStatus:visible'), page.getByRole('status').filter({hasText:/^(?:available|busy|unavailable|occupied|free)$/i}));
  return choose(candidates, key);
}
export function bookingRow(page: Page, owner: string, room: string, date: string, start: string, status: string) {
  const marked = page.locator('[data-owner="'+owner+'"][data-room="'+room+'"][data-date="'+date+'"][data-start="'+start+'"][data-status="'+status+'"]:visible');
  let rows = page.getByRole('row');
  for (const value of [owner,date,start,status]) {
    rows = rows.filter({has: page.getByRole('cell',{name:new RegExp('^'+value+'$','i')})});
  }
  return marked.or(rows.filter({has: page.getByRole('cell',{name:new RegExp('^(?:room\\s+)?'+room+'$','i')})}));
}
export function cancelButton(row: Locator) {
  return row.getByTestId('cancel').or(row.getByRole('button',{name:/^cancel(?: booking| reservation)?(?: for .+)?$/i}));
}
const metrics = {
  active: /^(?:(?:non[- ]cancelled|active|confirmed) bookings?|booking count|bookings?)$/i,
  hours: /^(?:total (?:reserved )?hours|reserved hours|hours(?: reserved)?)$/i,
  'cancel-rate': /^cancell?ation rate(?:\s*\(%\)|\s*%)?$/i,
};
export async function roomNumbers(page: Page, room: string) {
  const marked = page.locator('[data-summary="'+room+'"]:visible');
  let row: Locator;
  let headers: string[] = [];
  if (await marked.count() === 1) row = marked;
  else {
    const roomLabel = new RegExp('^(?:room\\s+)?'+room+'$','i');
    const matches: {row: Locator; headers: string[]}[] = [];
    for (const table of await page.getByRole('table').all()) {
      const titles = (await columnHeaders(table).allInnerTexts()).map(t=>t.trim());
      if (!Object.values(metrics).every(pattern=>titles.filter(t=>pattern.test(t)).length===1)) continue;
      const match = table.getByRole('row').filter({has:page.getByRole('cell',{name:roomLabel}).or(page.getByRole('rowheader',{name:roomLabel}))});
      if (await match.count() === 1) matches.push({row:match,headers:titles});
    }
    if (matches.length !== 1) {
      const message=page.locator('#summary:visible, #report[role="status"]:visible').first();
      const visible = await message.count() ? (await message.innerText()).trim().slice(0,120) : '';
      if (/^report generated for the selected date range[.!]?$/i.test(visible)) throw Error('Report displays only a confirmation, without room figures: '+visible);
      throw new UnverifiedControl('No unique visible room '+room+' summary with counts, hours and cancellation rate.'+(visible?' Displayed: '+visible:''));
    }
    ({row,headers}=matches[0]!);
  }
  const values: number[] = [];
  for (const [metric, pattern] of Object.entries(metrics)) {
    let cell = row.locator('[data-metric="'+metric+'"]:visible');
    if (await cell.count() !== 1) {
      if (!headers.length) headers=(await columnHeaders(row.locator('xpath=ancestor::table[1]')).allInnerTexts()).map(s=>s.trim());
      const index=headers.findIndex(h=>pattern.test(h));
      if (index<0) throw new UnverifiedControl('No readable '+metric+' column for room '+room);
      cell=row.locator(':scope > th, :scope > td').nth(index);
    }
    const raw=(await cell.innerText()).trim();
    const n=/^(-?\d+(?:\.\d+)?)\s*(?:%|h|hours?)?$/i.exec(raw);
    if (!n) throw Error('Room '+room+' '+metric+' displayed '+JSON.stringify(raw));
    values.push(Number(n[1]));
  }
  return values;
}

