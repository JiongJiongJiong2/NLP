import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve, relative, isAbsolute } from 'node:path';

type Row = Record<string, unknown>;
const obj = (v: unknown): Row => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const rows = (v: unknown): Row[] => Array.isArray(v) ? v.map(obj) : [];
const count = (v: unknown): number | null => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : null;

/** Read-only saved observations, never a validator, test runner, or Mid_Test scorer. */
export function buildWorkContractMetrics(attemptRoot: string) {
  const limitations: string[] = [];
  const read = (path: string): Row => {
    try { return obj(JSON.parse(readFileSync(path, 'utf8'))); }
    catch { limitations.push('Missing or unreadable saved evidence: ' + relative(attemptRoot, path)); return {}; }
  };
  const state = read(join(attemptRoot, 'session-state.json'));
  const board = read(join(attemptRoot, 'controller', 'task-1', 'board.json'));
  const audit = read(join(attemptRoot, 'handoff-audit.json'));
  const directory = typeof state.directory === 'string' ? resolve(state.directory) : undefined;
  const suffix = directory ? relative(resolve(attemptRoot), directory) : '..';
  const report = directory && !isAbsolute(suffix) && suffix !== '..' && !suffix.startsWith('..\\') && !suffix.startsWith('../')
    ? read(join(directory, 'session-report.json')) : {};
  if (!Object.keys(report).length) limitations.push('Session report unavailable; no guessed timing or usage.');
  const events = rows(board.decisions).sort((a, b) => Number(a.sequence) - Number(b.sequence));
  const accepted = new Map(rows(board.accepted).map(work => [String(obj(work.order).id), obj(work.order)]));
  let active = new Map<string, Row>();
  for (const event of events) {
    const detail = obj(event.detail);
    if (event.type === 'plan.created') active = new Map(rows(obj(detail.plan).orders).map(order => [String(order.id), order]));
    if (event.type === 'plan.revised') active = new Map(rows(detail.orders).map(order => [String(order.id), order]));
  }
  // Final pending plus accepted retain completed orders across replacement plans.
  for (const order of rows(board.pending)) active.set(String(order.id), order);
  for (const [id, order] of accepted) active.set(id, order);
  const hasBoard = Object.keys(board).length > 0;
  const firstQaSubmissions = [...active.values()].filter(order => order.owner === 'qa').map(order => {
    const first = events.find(event => {
      const detail = obj(event.detail);
      if (event.type === 'work-contract.qa-first-submission') return detail.orderId === order.id;
      if (event.type !== 'work.native-submission' || detail.agentId !== 'qa' || typeof detail.receiptId !== 'string'
        || !/^tool-[a-f0-9-]{36}$/u.test(detail.receiptId)) return false;
      const receipt = read(join(attemptRoot, 'evidence', detail.receiptId + '.json'));
      return receipt.orderId === order.id && obj(obj(receipt.arguments).workAction).action === 'done';
    });
    if (!first) return { orderId: order.id, submission: 'n/a', draftValidation: 'n/a', peerVerdict: 'n/a' };
    const taskId = obj(first.detail).taskId;
    // A later owner work turn belongs to a repair/next draft, never this first draft.
    const nextTurn = events.find(event => event.sequence! > first.sequence! && event.type === 'model.returned'
      && obj(event.detail).agentId === 'qa' && obj(event.detail).mode === 'work');
    const window = events.filter(event => event.sequence! > first.sequence! && (!nextTurn || event.sequence! < nextTurn.sequence!));
    const rejected = window.find(event => event.type === 'work.evidence-rejected' && obj(event.detail).orderId === order.id);
    const review = window.find(event => event.type === 'review.decision' && obj(event.detail).orderId === order.id);
    const verified = window.some(event => event.type === 'work-contract.qa-verified' && obj(event.detail).orderId === order.id);
    return { orderId: order.id, taskId, sequence: first.sequence, submission: 'submitted',
      draftValidation: rejected ? 'rejected' : review || verified ? 'passed' : 'unavailable',
      peerVerdict: review ? obj(review.detail).verdict === 'accept' ? 'accepted' : 'rejected' : 'n/a',
      ...(rejected ? { reason: obj(rejected.detail).reason } : {}) };
  });
  const modelEvents = events.filter(event => event.type === 'model.returned');
  const validUsage = modelEvents.every(event => count(obj(obj(event.detail).usage).modelCalls) !== null);
  const observedCalls = validUsage && hasBoard ? modelEvents.reduce((sum, event) => sum + count(obj(obj(event.detail).usage).modelCalls)!, 0) : null;
  const reportCalls = count(obj(report.usage).modelCalls);
  const budgetCalls = count(obj(state.budget).modelCalls);
  const usageReconciled = observedCalls !== null && reportCalls !== null && budgetCalls !== null
    && observedCalls === reportCalls && reportCalls === budgetCalls && report.usageComplete === true && obj(state.budget).usageComplete === true;
  if (!usageReconciled) limitations.push('Saved model.returned usage does not fully reconcile with session report and budget; queue split unavailable.');
  const queue = events.find(event => event.type === 'work.delivery-queued' && obj(event.detail).status === 'pending-not-pushed'
    && active.get(String(obj(event.detail).orderId))?.owner === 'dev');
  const sumSide = (after: boolean) => modelEvents.filter(event => after ? event.sequence! > queue!.sequence! : event.sequence! <= queue!.sequence!)
    .reduce((sum, event) => sum + count(obj(obj(event.detail).usage).modelCalls)!, 0);
  const toolRoles = new Set<string>();
  // Participation requires observed current work, rather than role names in a plan.
  try {
    for (const name of readdirSync(join(attemptRoot, 'evidence')).filter(name => /^tool-[a-f0-9-]{36}\.json$/u.test(name))) {
      const receipt = read(join(attemptRoot, 'evidence', name));
      if (receipt.stageId === 'task-1' && receipt.mode === 'work' && !receipt.error && receipt.result !== undefined
        && obj(receipt.result).isError !== true && active.get(String(receipt.orderId))?.owner === receipt.agentId
        && ['publish_artifacts', 'sandbox_exec', 'browser_run', 'fetch_source', 'search_web', 'send_message'].includes(String(receipt.toolName))) {
        toolRoles.add(String(receipt.agentId));
      }
    }
  } catch { limitations.push('Saved tool receipts unavailable; four-role participation unverified.'); }
  const roles = ['lead', 'dev', 'qa', 'release'];
  const fullParticipation = roles.every(role => toolRoles.has(role));
  const allAccepted = hasBoard && active.size > 0 && accepted.size === active.size;
  const quality = obj(state.quality);
  const stage = rows(report.stages).find(stage => stage.stageId === 'task-1');
  const stageQuality = rows(quality.stages).find(stage => stage.stageId === 'task-1');
  const stageVerified = stage?.execution === 'completed' && stageQuality?.passed === true && stageQuality.status === 'passed'
    && board.state === 'validated' && allAccepted && fullParticipation && audit.status === 'verified' && usageReconciled;
  const overallVerified = stageVerified && report.execution === 'completed' && quality.passed === true && quality.status === 'passed'
    && Array.isArray(state.cleanupErrors) && state.cleanupErrors.length === 0 && !state.error;
  const start = Date.parse(String(state.startedAt)), end = Date.parse(String(obj(state.budget).settledAt));
  return { schemaVersion: 1, kind: 'bounded-development-work-contract-metrics', scope: 'saved observations; no task correctness or Mid_Test score',
    attemptId: state.attemptId ?? null, firstQaSubmissions,
    workOrders: { accepted: hasBoard ? accepted.size : null, total: hasBoard ? active.size : null,
      rate: hasBoard && active.size ? accepted.size / active.size : null },
    evidenceRejections: { total: hasBoard ? events.filter(event => event.type === 'work.evidence-rejected').length : null,
      qa: hasBoard ? events.filter(event => event.type === 'work.evidence-rejected' && active.get(String(obj(event.detail).orderId))?.owner === 'qa').length : null },
    timing: { totalSessionElapsedMs: Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null,
      scenarioElapsedMs: typeof report.elapsedMs === 'number' ? report.elapsedMs : null },
    modelCalls: { observed: observedCalls, sessionReport: reportCalls, settledBudget: budgetCalls, usageReconciled,
      queueSequence: queue?.sequence ?? null, throughDevDeliveryQueued: queue && usageReconciled ? sumSide(false) : null,
      afterDevDeliveryQueued: queue && usageReconciled ? sumSide(true) : null },
    boundedVerification: { protocolAudit: audit.status ?? 'unavailable', stage: stageVerified ? 'verified' : 'unverified',
      overall: overallVerified ? 'verified' : 'unverified', fullFourRoleParticipation: fullParticipation,
      observedWorkToolRoles: roles.filter(role => toolRoles.has(role)) }, limitations };
}
