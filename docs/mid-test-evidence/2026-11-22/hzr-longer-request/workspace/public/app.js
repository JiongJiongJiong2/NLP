'use strict';

// Simple frontend. Authentication uses the browser's built-in HTTP Basic
// prompt: the first API call returns 401 and the browser asks for credentials,
// which are then cached for subsequent same-origin requests.

const $ = (id) => document.getElementById(id);
const state = { date: new Date().toISOString().slice(0, 10), rooms: [] };

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.conflict = body.conflict;
    throw err;
  }
  return body;
}

function setMessage(text, kind) {
  const el = $('message');
  el.textContent = text || '';
  el.className = kind || '';
}

function renderGrid(availability) {
  const slots = availability[0] ? availability[0].slots : [];
  let html = '<table><thead><tr><th class="room">Room</th>';
  for (const s of slots) html += `<th>${s.start}</th>`;
  html += '</tr></thead><tbody>';
  for (const room of availability) {
    html += `<tr><td class="room">${room.roomName}<br><span class="tag">cap ${room.capacity}</span></td>`;
    for (const s of room.slots) {
      const cls = s.free ? 'free' : 'busy';
      const title = s.free ? 'Free' : `Booked: ${s.title || ''}`;
      html += `<td class="slot ${cls}" title="${title}" data-room="${room.roomId}" data-start="${s.start}" data-end="${s.end}" data-free="${s.free}"></td>`;
    }
    html += '</tr>';
  }
  html += '</tbody></table>';
  $('grid').innerHTML = html;
  document.querySelectorAll('td.slot.free').forEach((td) => {
    td.addEventListener('click', () => {
      $('b-room').value = td.dataset.room;
      $('b-start').value = td.dataset.start;
      $('b-end').value = td.dataset.end;
      $('b-title').focus();
    });
  });
}

function renderBookings(bookings) {
  const ul = $('bookings');
  if (!bookings.length) {
    ul.innerHTML = '<li>No bookings for this date.</li>';
    return;
  }
  ul.innerHTML = bookings
    .map((b) => {
      const time = `${b.start_ts.slice(11, 16)}–${b.end_ts.slice(11, 16)}`;
      const cancelled = b.status === 'cancelled';
      const cancelBtn = cancelled
        ? '<span class="tag cancelled">cancelled</span>'
        : `<button class="danger" data-cancel="${b.id}">Cancel</button>`;
      return `<li><span class="meta"><strong>${time}</strong> · ${b.room_name} · ${b.title} <span class="tag">${b.user_name || ''}</span></span>${cancelBtn}</li>`;
    })
    .join('');
  ul.querySelectorAll('[data-cancel]').forEach((btn) => {
    btn.addEventListener('click', () => cancelBooking(Number(btn.dataset.cancel)));
  });
}

async function load() {
  $('status').textContent = 'Loading…';
  try {
    const [me, rooms, availability, bookings] = await Promise.all([
      api('/api/me'),
      api('/api/rooms'),
      api(`/api/availability?date=${state.date}`),
      api(`/api/bookings?date=${state.date}`),
    ]);
    $('who').textContent = `Signed in as ${me.displayName || me.username}`;
    state.rooms = rooms;
    $('b-room').innerHTML = rooms.map((r) => `<option value="${r.id}">${r.name}</option>`).join('');
    renderGrid(availability.rooms);
    renderBookings(bookings);
    $('status').textContent = `Updated ${new Date().toLocaleTimeString()}`;
  } catch (e) {
    $('status').textContent = '';
    setMessage(`Could not load data: ${e.message}`, 'err');
  }
}

async function book() {
  setMessage('');
  const payload = {
    roomId: Number($('b-room').value),
    title: $('b-title').value,
    startTs: `${state.date}T${$('b-start').value}:00`,
    endTs: `${state.date}T${$('b-end').value}:00`,
  };
  if (!payload.title.trim()) return setMessage('Please enter a title.', 'err');
  if (!(payload.endTs > payload.startTs)) return setMessage('End time must be after start time.', 'err');
  try {
    await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });
    setMessage('Booking created.', 'ok');
    $('b-title').value = '';
    await load();
  } catch (e) {
    if (e.status === 409) {
      setMessage('That slot is already booked — the room is busy for part of that time.', 'err');
    } else {
      setMessage(`Booking failed: ${e.message}`, 'err');
    }
  }
}

async function cancelBooking(id) {
  setMessage('');
  try {
    await api(`/api/bookings/${id}/cancel`, { method: 'POST' });
    setMessage('Booking cancelled — the slot is now free.', 'ok');
    await load();
  } catch (e) {
    setMessage(`Cancel failed: ${e.message}`, 'err');
  }
}

$('date').value = state.date;
$('date').addEventListener('change', (e) => {
  state.date = e.target.value;
  load();
});
$('refresh').addEventListener('click', load);
$('b-submit').addEventListener('click', book);
load();
