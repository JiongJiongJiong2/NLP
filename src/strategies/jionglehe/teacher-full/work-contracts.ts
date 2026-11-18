import { createHash } from 'node:crypto';
import type { Plan, WorkOrder } from '../protocol.js';
import type { AgentToolReceipt } from './runtime.js';
import { executesTrackedTest } from './qa-receipt-audit.js';

const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const rows = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
const identity = (a: Record<string, unknown>, b: Record<string, unknown>) => ['path', 'sha256', 'bytes', 'version', 'publicationId', 'owner'].every(k => a[k] !== undefined && a[k] === b[k]);
const good = (r: AgentToolReceipt) => !r.error && r.result !== undefined && obj(r.result).isError !== true;
const details = (r: AgentToolReceipt) => obj(obj(r.result).details);
export interface QaFollowupInput {
  receipts: readonly AgentToolReceipt[]; stageId: string; orderId: string; qaAgentId: string;
  acceptedReceiptId: string; candidatePath: string; testPath: string;
  submittedReceiptIds: readonly string[];
  currentArtifacts: readonly unknown[]; reportPath?: string; reportContent?: string;
  scenarioId?: string; requirementId?: string;
  allowedHistoricalReceiptIds?: readonly string[];
}
/** Checks current execution provenance; earlier review receipts are references only. */
export function auditQaFollowup(input: QaFollowupInput) {
  const fail = (message: string) => ({ status: 'unverified' as const, message, evidenceIds: [] as string[] });
  if (new Set(input.receipts.map(r => r.id)).size !== input.receipts.length) return fail('Duplicate runtime receipt IDs');
  const accepted = input.receipts.find(r => r.id === input.acceptedReceiptId);
  if (!accepted || !good(accepted) || accepted.agentId !== input.qaAgentId || accepted.mode !== 'review'
    || accepted.stageId !== input.stageId || accepted.toolName !== 'sandbox_exec'
    || details(accepted).exitCode !== 0 || details(accepted).timedOut !== false
    || !executesTrackedTest(obj(accepted.arguments), input.testPath)) return fail('Missing accepted QA B execution receipt');
  const file = accepted.publishedBefore?.map(obj).find(f => f.path === input.candidatePath);
  const test = accepted.privateFilesBefore?.find(f => f.path === input.testPath);
  if (!file || file.owner === input.qaAgentId || !test || !input.currentArtifacts.map(obj).some(f => identity(f, file))
    || !accepted.privateFilesBefore?.some(f => f.path === file.path && f.sha256 === file.sha256 && f.bytes === file.bytes)) return fail('Accepted B publication is no longer current or private source is unbound');
  const scoped = (r: AgentToolReceipt) => r.stageId === input.stageId && r.orderId === input.orderId && r.agentId === input.qaAgentId && r.mode === 'work' && good(r);
  let reportMatrix: Record<string, unknown> | undefined;
  if (input.reportPath) {
    try { reportMatrix = obj(JSON.parse(input.reportContent ?? '')); } catch { return fail('Missing or invalid current QA matrix content'); }
  }
  const matchingEvidence = rows(reportMatrix?.checks).find(c => c.id === (input.requirementId ?? 'private-qa-repair-retest'))?.evidence;
  const check = input.receipts.find(r => scoped(r) && input.receipts.indexOf(r) > input.receipts.indexOf(accepted)
    && (!input.reportPath || Array.isArray(matchingEvidence) && matchingEvidence.includes('receipt:' + r.id))
    && input.submittedReceiptIds.includes(r.id) && r.toolName === 'sandbox_exec' && executesTrackedTest(obj(r.arguments), input.testPath)
    && JSON.stringify(obj(r.arguments).argv) === JSON.stringify(obj(accepted.arguments).argv)
    && (obj(r.arguments).cwd ?? '.') === (obj(accepted.arguments).cwd ?? '.')
    && obj(obj(r.result).details).exitCode === 0 && obj(obj(r.result).details).timedOut === false
    && r.privateFilesBefore?.some(f => f.path === file.path && f.sha256 === file.sha256 && f.bytes === file.bytes)
    && r.publishedBefore?.map(obj).some(f => identity(f, file))
    && r.privateFilesBefore?.some(f => f.path === test.path && f.sha256 === test.sha256 && f.bytes === test.bytes));
  if (!check) return fail('Missing submitted current QA work-order execution on accepted B with unchanged command and private test');
  if (input.reportPath) {
    if (typeof input.reportContent !== 'string') return fail('Missing current QA matrix content');
    let matrix: Record<string, unknown>;
    try { matrix = obj(JSON.parse(input.reportContent)); } catch { return fail('QA matrix is not valid JSON'); }
    const checks = rows(matrix.checks);
    if (matrix.schemaVersion !== 1 || matrix.scenarioId !== (input.scenarioId ?? 'software') || matrix.stageId !== input.stageId
      || matrix.author !== input.qaAgentId || !Array.isArray(matrix.checks) || checks.length === 0
      || checks.some(c => typeof c.id !== 'string' || !c.id || !['passed', 'failed', 'unverified'].includes(c.status as string)
        || typeof c.message !== 'string' || !c.message.trim() || !Array.isArray(c.evidence) || c.evidence.some(e => typeof e !== 'string'))
      || new Set(checks.map(c => c.id)).size !== checks.length) return fail('QA matrix schema, author, scenario or stage is invalid');
    const current = checks.find(c => c.id === (input.requirementId ?? 'private-qa-repair-retest'));
    if (current?.status !== 'passed' || !(current.evidence as string[]).includes('receipt:' + check.id)) return fail('Matching passed requirement must cite the submitted current QA execution');
    const sha256 = createHash('sha256').update(input.reportContent).digest('hex');
    const bytes = Buffer.byteLength(input.reportContent);
    const report = input.receipts.find(r => scoped(r) && r.toolName === 'publish_artifacts' && input.receipts.indexOf(r) > input.receipts.indexOf(check)
      && rows(obj(r.result).details).some(f => f.path === input.reportPath && f.owner === input.qaAgentId && f.sha256 === sha256 && f.bytes === bytes
        && input.currentArtifacts.map(obj).some(current => identity(current, f))));
    if (!report) return fail('Missing exact current QA-published matrix after execution');
    const history = matrix.history === undefined ? [] : rows(matrix.history);
    if (matrix.history !== undefined && (!Array.isArray(matrix.history) || history.some(h => !Array.isArray(h.evidence)
      || typeof h.message !== 'string' || !h.message.trim()))) return fail('Malformed labelled QA history');
    for (const row of [...checks, ...history]) {
      for (const evidence of row.evidence as unknown[]) {
        if (typeof evidence !== 'string') return fail('Invalid evidence reference');
        if (!evidence.startsWith('receipt:')) continue;
        const referenced = input.receipts.find(r => r.id === evidence.slice(8));
        if (!referenced || referenced.stageId !== input.stageId || input.receipts.indexOf(referenced) >= input.receipts.indexOf(report)) return fail('Unknown, cross-stage or future receipt reference');
        if (history.includes(row) && (!(input.allowedHistoricalReceiptIds ?? [input.acceptedReceiptId]).includes(referenced.id)
          || input.receipts.indexOf(referenced) > input.receipts.indexOf(accepted))) return fail('History must cite authenticated original QA chain receipts');
        if (!history.includes(row) && (!scoped(referenced) || input.receipts.indexOf(referenced) <= input.receipts.indexOf(accepted))) return fail('Historical receipts must be labelled separately from current checks');
      }
    }
    return { status: 'verified' as const, message: 'Current QA execution and report publication observed', evidenceIds: [check.id, report.id] };
  }
  return { status: 'verified' as const, message: 'Current QA execution observed', evidenceIds: [check.id] };
}

export function workContractContext(order: WorkOrder, mode: string, context: {stageId?: string; acceptedReceipt?: AgentToolReceipt} = {}) {
  const duties = mode === 'review'
    ? 'Review this owner\'s submitted current artifacts independently. For dev, author your own private test, execute it on the current candidate and return a concrete verdict. After an actual revise, retest the repaired publication using the identical script, argv and cwd. Review never substitutes for a later work order.'
    : mode === 'help'
      ? 'Provide advisory diagnosis only; assistance cannot complete another owner\'s work or inherit its receipt provenance.'
      : order.owner === 'qa'
        ? `Perform final QA only on the currently accepted B publication after producer and release work. Use your own current-order sandbox_exec with the exact argv, cwd and unchanged independently authored private test from the accepted QA review; preserve exact private B bytes. Earlier A failure and repair are history, so do not recreate A. Publish acceptance/${context.stageId ?? 'task-1'}.json in that exact path. The passed private-qa-repair-retest check must cite receipt:<your current successful sandbox_exec ID>. Put authenticated earlier chain receipts only in a separate history array of {evidence, message}. Submit done citing your current successful execution receipt and the matrix path. Missing execution or publication remains incomplete.`
        : order.owner === 'release'
          ? 'Use the exact accepted developer publication for release documentation; identify its path, SHA-256, version and publicationId. Do not modify accepted code or claim a push from pending-not-pushed delivery.'
          : order.owner === 'lead'
            ? 'Summarize current producer and final QA evidence after final QA acceptance. Preserve actual agent, order and tool provenance; report limitations explicitly.'
            : 'Complete the independently planned developer task, publish current artifacts, and stop for QA review. Repair only after an actual revise; do not edit accepted work during delivery.';
  return { orderId: order.id, owner: order.owner, mode, obligation: 'Perform this order using your own current tool invocations. Earlier accepted review receipts are references only.', duties,
    ...(context.acceptedReceipt ? {acceptedExecution: {receiptId:context.acceptedReceipt.id,arguments:context.acceptedReceipt.arguments,
      privateFilesBefore:context.acceptedReceipt.privateFilesBefore,publishedBefore:context.acceptedReceipt.publishedBefore}} : {}) };
}
/** Validate responsibilities without inventing the planner\'s tasks, goals, IDs or dependencies. */
export function attachWorkContracts(plan: Plan, acceptedOrders: readonly WorkOrder[] = []): Plan {
  const all = [...acceptedOrders, ...plan.orders];
  const byId = new Map(all.map(order => [order.id, order]));
  if (byId.size !== all.length) throw new Error('Work contracts cannot replace accepted work or duplicate order IDs');
  if (all.length !== 4 || !['dev', 'release', 'qa', 'lead'].every(role => all.filter(o => o.owner === role).length === 1)) throw new Error('Work contracts require one independently planned order per dev, release, qa and lead role');
  if (all.some(o => o.owner === o.reviewer) || all.find(o => o.owner === 'dev')!.reviewer !== 'qa') throw new Error('Work contracts require independent reviewers and qa review of dev');
  const ancestors = (id: string, visiting = new Set<string>()): Set<string> => {
    if (visiting.has(id)) throw new Error('Work contracts dependencies contain a cycle');
    const order = byId.get(id);
    if (!order) throw new Error('Work contracts reference an unknown dependency');
    const next = new Set(visiting).add(id), result = new Set<string>();
    for (const dependency of order.dependsOn) {
      result.add(dependency);
      for (const ancestor of ancestors(dependency, next)) result.add(ancestor);
    }
    return result;
  };
  all.forEach(o => ancestors(o.id));
  const qa = all.find(o => o.owner === 'qa')!, lead = all.find(o => o.owner === 'lead')!;
  const dev = all.find(o => o.owner === 'dev')!, release = all.find(o => o.owner === 'release')!;
  if (!ancestors(release.id).has(dev.id)) throw new Error('Work contracts require release documentation to follow accepted dev work');
  if (!all.filter(o => ['dev', 'release'].includes(o.owner)).every(o => ancestors(qa.id).has(o.id))
    || !ancestors(lead.id).has(qa.id)) throw new Error('Work contracts require producers and release before final qa, and final qa before lead');
  return { ...plan, orders: plan.orders.map(order => ({ ...order, dependsOn: [...order.dependsOn], acceptance: ['dev', 'qa', 'lead'].includes(order.owner) ? order.acceptance + '\nCurrent-order tools must establish completion; reference receipts cannot replace current work.' : order.acceptance })) };
}
