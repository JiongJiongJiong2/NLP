'use strict';

const $ = (id) => document.getElementById(id);

function todayISO() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

async function api(path, options) {
  const res = await fetch(path, options);
  let body = null;
  try { body = await res.json(); } catch (e) { /* ignore */ }
  if (!res.ok) {
    const msg = (body && body.error) || ('HTTP ' + res.status);
    const err = new Error(msg);
    err.body = body;
    throw err;
  }
  return body;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

function show(el, html, kind) {
  el.innerHTML = html;
  if (kind) el.className = 'result msg ' + kind;
  else el.className = 'result';
}

// --- rooms dropdown ---------------------------------------------------------
async function loadRooms() {
  const { rooms } = await api('/api/rooms');
  const sel = $('book-room');
  sel.innerHTML = rooms
    .map((r) => `<option value="${esc(r.id)}">${esc(r.name)} (cap ${r.capacity})</option>`)
    .join('');
}

// --- availability -----------------------------------------------------------
$('avail-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const date = $('avail-date').value;
  const start = $('avail-start').value;
  const end = $('avail-end').value;
  const out = $('avail-result');
  try {
    const data = await api(
      `/api/availability?date=${encodeURIComponent(date)}&start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`
    );
    const rows = data.rooms.map((r) => {
      const pill = r.available
        ? '<span class="pill ok">Available</span>'
        : `<span class="pill bad">Booked</span> <span class="muted">${esc(r.conflict.title)} (${esc(r.conflict.start)}-${esc(r.conflict.end)})</span>`;
      const day = r.bookings.length
        ? r.bookings.map((b) => `${esc(b.start)}-${esc(b.end)} ${esc(b.title)}`).join('<br>')
        : '<span class="muted">none</span>';
      return `<tr><td>${esc(r.room.name)}</td><td>${r.room.capacity}</td><td>${pill}</td><td>${day}</td></tr>`;
    }).join('');
    show(out, `<table><thead><tr><th>Room</th><th>Cap</th><th>${esc(start)}-${esc(end)}</th><th>All bookings on ${esc(date)}</th></tr></thead><tbody>${rows}</tbody></table>`);
  } catch (err) {
    show(out, esc(err.message), 'bad');
  }
});

// --- booking ----------------------------------------------------------------
$('book-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const out = $('book-result');
  const payload = {
    roomId: $('book-room').value,
    date: $('book-date').value,
    start: $('book-start').value,
    end: $('book-end').value,
    title: $('book-title').value,
    bookedBy: $('book-by').value
  };
  try {
    const { booking } = await api('/api/bookings', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    show(out, `Booked <strong>${esc(booking.title)}</strong> in ${esc(booking.roomId)} on ${esc(booking.date)} ${esc(booking.start)}-${esc(booking.end)} (id ${esc(booking.id)}).`, 'ok');
  } catch (err) {
    let extra = '';
    if (err.body && err.body.conflict) {
      const c = err.body.conflict;
      extra = ` Clashes with "${esc(c.title)}" ${esc(c.start)}-${esc(c.end)}.`;
    }
    show(out, esc(err.message) + extra, 'bad');
  }
});

// --- list + cancel ----------------------------------------------------------
async function loadBookings() {
  const date = $('list-date').value;
  const out = $('list-result');
  try {
    const { bookings } = await api(`/api/bookings?date=${encodeURIComponent(date)}`);
    if (!bookings.length) {
      show(out, `<p class="muted">No bookings on ${esc(date)}.</p>`);
      return;
    }
    const rows = bookings.map((b) => {
      const status = b.status === 'active'
        ? '<span class="pill ok">active</span>'
        : '<span class="pill bad">cancelled</span>';
      const action = b.status === 'active'
        ? `<button class="danger" data-cancel="${esc(b.id)}">Cancel</button>`
        : '<span class="muted">-</span>';
      return `<tr><td>${esc(b.start)}-${esc(b.end)}</td><td>${esc(b.roomId)}</td><td>${esc(b.title)}</td><td>${esc(b.bookedBy)}</td><td>${status}</td><td>${action}</td></tr>`;
    }).join('');
    show(out, `<table><thead><tr><th>Time</th><th>Room</th><th>Title</th><th>By</th><th>Status</th><th></th></tr></thead><tbody>${rows}</tbody></table>`);
  } catch (err) {
    show(out, esc(err.message), 'bad');
  }
}

$('list-form').addEventListener('submit', (e) => {
  e.preventDefault();
  loadBookings();
});

$('list-result').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-cancel]');
  if (!btn) return;
  const id = btn.getAttribute('data-cancel');
  btn.disabled = true;
  try {
    await api('/api/bookings/' + encodeURIComponent(id), { method: 'DELETE' });
    await loadBookings();
  } catch (err) {
    btn.disabled = false;
    alert('Cancel failed: ' + err.message);
  }
});

// --- init -------------------------------------------------------------------
(function init() {
  const t = todayISO();
  ['avail-date', 'book-date', 'list-date'].forEach((id) => { $(id).value = t; });
  loadRooms().catch((err) => alert('Could not load rooms: ' + err.message));
  loadBookings();
})();
