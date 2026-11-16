// MOCK-only synthetic reference; not model output and never live actor material.
function stamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)) throw new TypeError('UTC required');
  const time = Date.parse(value);
  if (!Number.isFinite(time)) throw new TypeError('Valid date required');
  const normalized = value.includes('.') ? value : value.replace('Z', '.000Z');
  if (new Date(time).toISOString() !== normalized) throw new TypeError('Calendar required');
  return time;
}
const empty = () => ({ activeCount: 0, reservedMinutes: 0, cancelledCount: 0, cancellationRate: 0 });
export function summarize(records, from, to) {
  const start = stamp(from); const end = stamp(to);
  if (end <= start) throw new RangeError('Range required');
  const byRoom = { A: empty(), B: empty() }; const totals = empty();
  for (const record of records) {
    const recordStart = stamp(record.start); const recordEnd = stamp(record.end);
    if (recordStart >= end || recordEnd <= start) continue;
    const metrics = byRoom[record.room];
    if (record.status === 'active') {
      metrics.activeCount++;
      metrics.reservedMinutes += (Math.min(recordEnd, end) - Math.max(recordStart, start)) / 60000;
    } else if (record.status === 'cancelled') metrics.cancelledCount++;
  }
  for (const metrics of Object.values(byRoom)) {
    metrics.cancellationRate = metrics.cancelledCount / (metrics.activeCount + metrics.cancelledCount) || 0;
    totals.activeCount += metrics.activeCount;
    totals.reservedMinutes += metrics.reservedMinutes;
    totals.cancelledCount += metrics.cancelledCount;
  }
  totals.cancellationRate = totals.cancelledCount / (totals.activeCount + totals.cancelledCount) || 0;
  return { byRoom, totals };
}
