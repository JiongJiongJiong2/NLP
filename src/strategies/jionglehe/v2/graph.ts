import { parsePlan, type Plan, type WorkOrder } from '../protocol.js';

function readReplacement(text: string): Record<string, unknown> {
  if (typeof text !== 'string' || text.length > 32000) throw new Error('Reply must be text of at most 32000 characters');
  const source = text.trim();
  const fenced = /^```json[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(source);
  let value: unknown;
  try { value = JSON.parse(fenced ? fenced[1]! : source); }
  catch { throw new Error('Reply must contain one valid JSON object'); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Reply must be a JSON object');
  const reply = value as Record<string, unknown>;
  if (!Object.hasOwn(reply, 'summary') || !Object.hasOwn(reply, 'orders')) throw new Error('Replan requires summary and orders');
  if (Object.keys(reply).some(key => key !== 'summary' && key !== 'orders')) throw new Error('Unexpected field in reply');
  return reply;
}

/** Validate a complete replacement of pending work while preserving accepted work. */
export function parseReplan(
  text: string,
  agentIds: readonly string[],
  accepted: readonly WorkOrder[],
  pending: readonly WorkOrder[],
): Plan {
  if (pending.length === 0) throw new Error('Replanning requires at least one pending work order');
  const current = parsePlan(JSON.stringify({ summary: 'Current work graph', orders: [...accepted, ...pending] }), agentIds);
  const reply = readReplacement(text);
  if (!Array.isArray(reply.orders) || reply.orders.length < 1 || reply.orders.length > 8) {
    throw new Error('Provide between 1 and 8 replacement work orders');
  }
  const acceptedOrders = current.orders.slice(0, accepted.length);
  const acceptedIds = new Set(acceptedOrders.map(order => order.id));
  for (const order of reply.orders) {
    if (order && typeof order === 'object') {
      const id = (order as Record<string, unknown>).id;
      if (typeof id === 'string' && acceptedIds.has(id)) throw new Error('Accepted work orders cannot be replaced');
    }
  }
  const combined = parsePlan(JSON.stringify({ summary: reply.summary, orders: [...acceptedOrders, ...reply.orders] }), agentIds);
  return { summary: combined.summary, orders: combined.orders.slice(acceptedOrders.length) };
}
