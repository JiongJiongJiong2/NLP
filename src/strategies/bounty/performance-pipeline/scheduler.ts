import type { Plan } from './contracts.js';
type Node = Plan['nodes'][number];
/** Start each dependent as soon as its own prerequisites finish, without a wave barrier. */
export async function scheduleGraph(plan: Plan, execute: (node: Node) => Promise<boolean>, signal?: AbortSignal) {
  const status = new Map<string, 'running' | 'passed' | 'failed' | 'skipped'>();
  const active = new Set<Promise<void>>(), actors = new Set<string>();
  const critical = new Map<string, number>();
  function weight(n: Node): number {
    const known = critical.get(n.id); if (known !== undefined) return known;
    const value = n.estimate + Math.max(0, ...plan.nodes.filter(x => x.dependsOn.includes(n.id)).map(weight));
    critical.set(n.id, value); return value;
  }
  plan.nodes.forEach(weight); // Caller validates acyclicity before entering.
  while (status.size < plan.nodes.length || active.size) {
    for (const n of plan.nodes.filter(n => !status.has(n.id))) {
      if (signal?.aborted || n.dependsOn.some(d => ['failed', 'skipped'].includes(status.get(d) ?? ''))) status.set(n.id, 'skipped');
    }
    const ready = plan.nodes.filter(n => !status.has(n.id) && n.dependsOn.every(d => status.get(d) === 'passed'))
      .sort((a, b) => weight(b) - weight(a) || a.id.localeCompare(b.id));
    for (const node of ready) {
      if (actors.has(node.actor)) continue;
      actors.add(node.actor); status.set(node.id, 'running');
      const work = Promise.resolve().then(() => execute(node)).then(passed => { status.set(node.id, passed ? 'passed' : 'failed'); }, () => { status.set(node.id, 'failed'); })
        .finally(() => { actors.delete(node.actor); active.delete(work); });
      active.add(work);
    }
    if (!active.size) {
      for (const n of plan.nodes) if (!status.has(n.id)) status.set(n.id, 'skipped');
      break;
    }
    await Promise.race(active);
  }
  return Object.fromEntries(status);
}
