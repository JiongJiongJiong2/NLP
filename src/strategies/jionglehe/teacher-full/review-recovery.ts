import type { AgentToolReceipt } from './runtime.js';

export interface ReviewRecoveryScope {
  agentId: string;
  stageId: string;
  orderId: string;
  taskIds: readonly string[];
}

/** Operational evidence only: this classification never establishes application correctness. */
export function classifyReviewRecovery(
  receipts: readonly AgentToolReceipt[],
  scope: ReviewRecoveryScope,
  services: readonly { id: string; url: string }[],
): { kind: 'sandbox-host-loopback-refused'; receiptIds: string[]; serviceIds: string[] } | undefined {
  const registered = services.filter(service => /^http:\/\/127\.0\.0\.1:\d+\/?$/u.test(service.url));
  const receiptIds: string[] = [];
  const serviceIds = new Set<string>();
  for (const receipt of receipts) {
    if (receipt.agentId !== scope.agentId || receipt.stageId !== scope.stageId || receipt.orderId !== scope.orderId
      || receipt.mode !== 'review' || !scope.taskIds.includes(receipt.taskId) || receipt.toolName !== 'sandbox_exec') continue;
    const result = receipt.result as { details?: { stdout?: unknown; stderr?: unknown } } | undefined;
    const details = result?.details;
    const output = [details?.stdout, details?.stderr, receipt.error].filter(value => typeof value === 'string').join('\n');
    if (!/connection refused|ECONNREFUSED/iu.test(output)) continue;
    const args = receipt.arguments as { argv?: unknown } | undefined;
    if (!Array.isArray(args?.argv)) continue;
    const urls = args.argv.filter((value): value is string => typeof value === 'string')
      .flatMap(value => value.match(/http:\/\/127\.0\.0\.1:\d+(?!\d)/gu) ?? []);
    // Captured socket probes print one failed port per line and may catch errors (exit 0).
    const source = args.argv.filter((value): value is string => typeof value === 'string').join('\n');
    const socketProbe = /\.connect\(\(\s*['"]127\.0\.0\.1['"]\s*,/u.test(source);
    const matches = registered.filter(service => urls.includes(service.url.replace(/\/$/u, ''))
      || (socketProbe && output.split('\n').some(line => new RegExp(`^${new URL(service.url).port} closed .*Connection refused`, 'iu').test(line))));
    if (!matches.length) continue;
    receiptIds.push(receipt.id);
    matches.forEach(service => serviceIds.add(service.id));
  }
  return receiptIds.length ? { kind: 'sandbox-host-loopback-refused', receiptIds, serviceIds: [...serviceIds] } : undefined;
}
