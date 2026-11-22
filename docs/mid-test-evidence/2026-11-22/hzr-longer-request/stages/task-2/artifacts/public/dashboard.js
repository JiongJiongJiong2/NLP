'use strict';

// Manager dashboard frontend. Standalone: it only talks to the read-only
// /api/dashboard/* endpoints and never touches the booking UI (app.js).
// Authentication reuses the browser's HTTP Basic prompt, like app.js.

const $ = (id) => document.getElementById(id);
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function isoDay(d) {
  return d.toISOString().slice(0, 10);
}

function setStatus(text) {
  $('status').textContent = text || '';
}

async function api(path) {
  const res = await fetch(path, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `HTTP ${res.status}`);
  return body;
}

function fmt(n, dp) {
  if (n == null) return '—';
  return Number(n).toLocaleString(undefined, { minimumFractionDigits: dp || 0, maximumFractionDigits: dp || 0 });
}

function barRow(label, value, max, suffix, cls) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return (
    `<div class="bar-row"><span title="${label}">${label}</span>` +
    `<span class="bar-track"><span class="bar-fill ${cls || ''}" style="width:${pct}%"></span></span>` +
    `<span class="bar-val">${fmt(value, suffix === 'h' ? 1 : 0)}${suffix === 'h' ? ' h' : ''}</span></div>`
  );
}

function renderCards(t) {
  const cards = [
    ['Bookings', fmt(t.bookings), `${fmt(t.active)} active · ${fmt(t.cancelled)} cancelled`],
    ['Reserved time', `${fmt(t.reservedHours, 1)} h`, `${fmt(t.reservedMinutes)} minutes`],
    ['Cancellation rate', `${fmt(t.cancelledRate, 1)}%`, `${fmt(t.cancelledMinutes)} min cancelled`],
    ['Avg booking', `${fmt(t.avgDurationMinutes, 0)} min`, 'per active booking'],
    ['Rooms', fmt(t.rooms), `${fmt(t.availableMinutesPerRoom / 60, 0)} bookable h/room`],
  ];
  $('cards').innerHTML = cards
    .map((c) => `<div class="card"><div class="k">${c[0]}</div><div class="v">${c[1]}</div><div class="s">${c[2]}</div></div>`)
    .join('');
}

function renderRoomBars(rooms) {
  if (!rooms.length) { $('roomBars').innerHTML = '<p class="empty">No rooms.</p>'; return; }
  const max = Math.max(...rooms.map((r) => r.reservedMinutes), 1);
  $('roomBars').innerHTML = rooms
    .slice()
    .sort((a, b) => b.reservedMinutes - a.reservedMinutes)
    .map((r) => {
      const cls = r.utilizationPct >= 60 ? 'bad' : r.utilizationPct >= 25 ? 'warn' : '';
      return barRow(`${r.roomName} (${r.utilizationPct}%)`, r.reservedMinutes / 60, max / 60, 'h', cls);
    })
    .join('');
}

function renderWeekdayBars(byWeekday) {
  const max = Math.max(...byWeekday.map((d) => d.bookings), 1);
  $('weekdayBars').innerHTML = byWeekday.map((d) => barRow(d.label, d.bookings, max, '')).join('');
}

function renderHourBars(byHour) {
  const active = byHour.filter((h) => h.bookings > 0);
  const rows = active.length ? active : byHour.slice(9, 18);
  const max = Math.max(...rows.map((h) => h.bookings), 1);
  $('hourBars').innerHTML = rows.map((h) => barRow(h.label, h.bookings, max, '')).join('');
}

function renderDateBars(byDate) {
  if (!byDate.length) { $('dateBars').innerHTML = '<p class="empty">No days in range.</p>'; return; }
  const max = Math.max(...byDate.map((d) => d.bookings), 1);
  const rows = byDate.length > 45 ? byDate.filter((d) => d.bookings > 0) : byDate;
  $('dateBars').innerHTML = rows
    .map((d) => barRow(`${d.date} ${WEEKDAYS[d.weekday].slice(0, 3)}`, d.bookings, max, ''))
    .join('');
}

function usagePill(pct) {
  if (pct >= 60) return '<span class="pill high">heavy</span>';
  if (pct >= 25) return '<span class="pill mid">moderate</span>';
  return '<span class="pill low">underused</span>';
}

function renderRoomTable(rooms) {
  const tb = $('roomTable').querySelector('tbody');
  if (!rooms.length) { tb.innerHTML = '<tr><td colspan="10" class="empty">No rooms.</td></tr>'; return; }
  tb.innerHTML = rooms
    .slice()
    .sort((a, b) => b.reservedMinutes - a.reservedMinutes)
    .map(
      (r) =>
        `<tr><td>${r.roomName}</td><td class="num">${r.capacity}</td><td class="num">${r.bookings}</td>` +
        `<td class="num">${r.active}</td><td class="num">${r.cancelled}</td><td class="num">${fmt(r.cancelledRate, 1)}</td>` +
        `<td class="num">${fmt(r.reservedHours, 1)}</td><td class="num">${fmt(r.utilizationPct, 1)}</td>` +
        `<td class="num">${fmt(r.sharePct, 1)}</td><td>${usagePill(r.utilizationPct)}</td></tr>`
    )
    .join('');
}

function renderBusyDays(days) {
  const tb = $('busyDays').querySelector('tbody');
  const rows = days.filter((d) => d.bookings > 0);
  tb.innerHTML = rows.length
    ? rows.map((d) => `<tr><td>${d.date}</td><td>${WEEKDAYS[d.weekday]}</td><td class="num">${d.bookings}</td><td class="num">${fmt(d.reservedMinutes / 60, 1)}</td></tr>`).join('')
    : '<tr><td colspan="4" class="empty">No bookings in range.</td></tr>';
}

function renderBusyTimes(times) {
  const tb = $('busyTimes').querySelector('tbody');
  const rows = times.filter((t) => t.bookings > 0);
  tb.innerHTML = rows.length
    ? rows.map((t) => `<tr><td>${t.label}</td><td class="num">${t.bookings}</td><td class="num">${fmt(t.reservedMinutes / 60, 1)}</td></tr>`).join('')
    : '<tr><td colspan="3" class="empty">No bookings in range.</td></tr>';
}

function renderInsight(summary) {
  const rooms = summary.rooms;
  if (!rooms.length || summary.totals.bookings === 0) {
    $('insight').textContent = 'No bookings in the selected range — nothing to reallocate yet.';
    $('insight').className = 'empty';
    return;
  }
  const heavy = summary.heavilyUsedRooms[0];
  const light = summary.underusedRooms[0];
  const busiestDay = summary.busiestDays.find((d) => d.bookings > 0);
  const busiestTime = summary.busiestTimes.find((t) => t.bookings > 0);
  const parts = [];
  if (heavy) parts.push(`Most used: ${heavy.roomName} (${fmt(heavy.reservedHours, 1)} h, ${fmt(heavy.utilizationPct, 1)}% utilisation).`);
  if (light && light.roomId !== (heavy && heavy.roomId)) parts.push(`Least used: ${light.roomName} (${fmt(light.reservedHours, 1)} h, ${fmt(light.utilizationPct, 1)}%).`);
  if (busiestDay) parts.push(`Busiest day: ${busiestDay.date} (${busiestDay.bookings} bookings).`);
  if (busiestTime) parts.push(`Busiest start time: ${busiestTime.label} (${busiestTime.bookings} bookings).`);
  if (summary.totals.cancelledRate >= 20) parts.push(`High cancellation rate (${fmt(summary.totals.cancelledRate, 1)}%) — consider a release policy.`);
  $('insight').textContent = parts.join(' ');
  $('insight').className = '';
}

function render(summary) {
  renderCards(summary.totals);
  renderRoomBars(summary.rooms);
  renderWeekdayBars(summary.byWeekday);
  renderHourBars(summary.byHour);
  renderDateBars(summary.byDate);
  renderRoomTable(summary.rooms);
  renderBusyDays(summary.busiestDays);
  renderBusyTimes(summary.busiestTimes);
  renderInsight(summary);
  $('from').value = summary.range.from;
  $('to').value = summary.range.to;
  $('export').href = `/api/dashboard/export.csv?from=${summary.range.from}&to=${summary.range.to}`;
  setStatus(`Range ${summary.range.from} → ${summary.range.to} (${summary.range.days} days, inclusive)`);
}

async function load() {
  const from = $('from').value;
  const to = $('to').value;
  setStatus('Loading…');
  try {
    const qs = new URLSearchParams();
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    const summary = await api(`/api/dashboard/summary?${qs.toString()}`);
    render(summary);
  } catch (e) {
    setStatus(`Error: ${e.message}`);
  }
}

function setPreset(days) {
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86400000);
  $('from').value = isoDay(from);
  $('to').value = isoDay(to);
  load();
}

function init() {
  const to = new Date();
  const from = new Date(to.getTime() - 29 * 86400000);
  $('from').value = isoDay(from);
  $('to').value = isoDay(to);
  $('controls').addEventListener('submit', (e) => { e.preventDefault(); load(); });
  document.querySelectorAll('[data-days]').forEach((b) =>
    b.addEventListener('click', () => setPreset(Number(b.dataset.days)))
  );
  load();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
}
