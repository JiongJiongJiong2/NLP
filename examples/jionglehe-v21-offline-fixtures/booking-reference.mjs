// MOCK-only synthetic reference; not model output and never live actor material.
function stamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) throw new TypeError('UTC required');
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new TypeError('Valid date required');
  const normalized = value.includes('.') ? value : value.replace('Z', '.000Z');
  if (new Date(time).toISOString() !== normalized) throw new TypeError('Calendar required');
  return time;
}
const states = new WeakMap();
function state(handle) {
  const found = states.get(handle);
  if (!found) throw new TypeError('Foreign handle');
  return found;
}
function interval(room, start, end) {
  if (room !== 'A' && room !== 'B') throw new TypeError('Room required');
  const from = stamp(start); const to = stamp(end);
  if (to <= from) throw new RangeError('Range required');
  return [from, to];
}
export function createStore() {
  const handle = Object.freeze({});
  states.set(handle, { records: [], nextId: 1 });
  return handle;
}
export function availability(handle, room, start, end) {
  const found = state(handle); const [from, to] = interval(room, start, end);
  return !found.records.some(record => record.room === room && record.status === 'active' && stamp(record.start) < to && stamp(record.end) > from);
}
export function book(handle, room, start, end) {
  const found = state(handle);
  if (!availability(handle, room, start, end)) throw new Error('Conflict');
  const record = { id: 'booking-' + found.nextId, room, start, end, status: 'active' };
  found.nextId++; found.records.push(record);
  return { ...record };
}
export function cancel(handle, id) {
  const record = state(handle).records.find(candidate => candidate.id === id);
  if (!record || record.status !== 'active') return false;
  record.status = 'cancelled'; return true;
}
export function listBookings(handle) { return state(handle).records.map(record => ({ ...record })); }
