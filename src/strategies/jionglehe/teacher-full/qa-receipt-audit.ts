import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import type { AgentToolReceipt } from './runtime.js';
import type { TeacherStageCheck } from './adapter.js';

type ObjectValue = Record<string, unknown>;
export interface QaReviewDecision {
  taskId: string; orderId: string; stageId: string; owner: string; reviewer: string;
  verdict: 'revise' | 'accept'; receiptIds: readonly string[];
  taskIds?: readonly string[]; sequence?: number;
}
export interface QaBoardEvent { sequence: number; type: string; detail: unknown }
export interface QaReceiptAuditInput {
  receipts: readonly AgentToolReceipt[]; decisions: readonly QaReviewDecision[];
  candidatePath: string; testPath: string; candidateASha256: string;
  boardEvents?: readonly QaBoardEvent[];
  currentArtifacts: readonly unknown[];
}
const object = (value: unknown): ObjectValue => value !== null && typeof value === 'object' ? value as ObjectValue : {};
const array = (value: unknown): ObjectValue[] => Array.isArray(value) ? value.map(object) : [];
const details = (receipt: AgentToolReceipt) => object(object(receipt.result).details);
const files = (receipt: AgentToolReceipt) => array(object(receipt.result).details);
const good = (receipt: AgentToolReceipt) => !receipt.error && receipt.result !== undefined && object(receipt.result).isError !== true;
const hash = (content: string) => createHash('sha256').update(content).digest('hex');
const same = (left: unknown, right: unknown) => JSON.stringify(left) === JSON.stringify(right);

export function executesTrackedTest(args: ObjectValue, testPath: string): boolean {
  const argv = args.argv;
  if (!Array.isArray(argv) || argv[0] !== 'node') return false;
  const script = argv.length === 2 ? argv[1] : argv.length === 3 && argv[1] === '--test' ? argv[2] : undefined;
  if (typeof script !== 'string' || script.startsWith('-') || script.includes('\\')) return false;
  const cwd = args.cwd ?? '';
  if (typeof cwd !== 'string' || cwd.includes('\\') || posix.isAbsolute(cwd) || cwd.split('/').includes('..')) return false;
  const workspace = '/workspace';
  const resolved = posix.resolve(workspace, cwd, script);
  return resolved.startsWith(workspace + '/') && resolved === posix.resolve(workspace, testPath);
}

function outcome(verified: boolean, message: string, evidenceIds: string[] = []) {
  return { status: verified ? 'verified' as const : 'unverified' as const, message, evidenceIds,
    checks: [{ id: 'private-qa-repair-retest', status: verified ? 'passed' : 'unverified', evidence: [...evidenceIds], message }] as TeacherStageCheck[] };
}

/** Read-only postrun comparison against runtime's immutable saved receipts. */
export function auditSavedQaReceipts(input: QaReceiptAuditInput, directory: string) {
  try {
    for (const receipt of input.receipts) {
      if (!/^tool-[a-f0-9-]{36}$/u.test(receipt.id)
        || !same(JSON.parse(readFileSync(join(directory, receipt.id + '.json'), 'utf8')), receipt)) {
        return outcome(false, 'Missing, changed or invalid saved runtime receipt');
      }
    }
    return auditQaReceipts(input);
  } catch { return outcome(false, 'Missing, changed or invalid saved runtime receipt'); }
}

/** Runtime provenance check, not a test runner or task-correctness scorer. */
export function auditQaReceipts(input: QaReceiptAuditInput) {
  return auditQaChain(input, true);
}

/** Authenticates only the completed QA chain; never asserts queued delivery. */
export function auditAcceptedQaReceipts(input: QaReceiptAuditInput) {
  return auditQaChain(input, false);
}

function auditQaChain(input: QaReceiptAuditInput, requireDelivery: boolean) {
  const receipts = input.receipts;
  const events = input.boardEvents ?? [];
  const index = (receipt: AgentToolReceipt) => receipts.indexOf(receipt);
  const privateHash = (receipt: AgentToolReceipt, path: string) => receipt.privateFilesBefore?.find(file => file.path === path)?.sha256;
  const eventFor = (type: string, taskId: string) => events.find(event => event.type === type && object(event.detail).taskId === taskId);
  const scoped = (receipt: AgentToolReceipt, decision: QaReviewDecision, actor: string, mode: string) => good(receipt)
    && receipt.stageId === decision.stageId && receipt.orderId === decision.orderId && receipt.agentId === actor && receipt.mode === mode;
  const reviewChecks = (decision: QaReviewDecision) => receipts.filter(receipt => scoped(receipt, decision, 'qa', 'review')
    && decision.receiptIds.includes(receipt.id) && (decision.taskIds ?? [decision.taskId]).includes(receipt.taskId) && receipt.toolName === 'sandbox_exec');
  if (new Set(receipts.map(receipt => receipt.id)).size !== receipts.length) return outcome(false, 'Duplicate runtime receipt IDs');
  if (!/^[a-f0-9]{64}$/u.test(input.candidateASha256)) return outcome(false, 'Missing trusted seed SHA');

  function matchPair(revise: QaReviewDecision, accept: QaReviewDecision, failure: AgentToolReceipt, pass: AgentToolReceipt) {
    const failed = details(failure), passed = details(pass);
    const argsA = object(failure.arguments), argsB = object(pass.arguments);
    if (failed.timedOut !== false || passed.timedOut !== false || !Number.isInteger(failed.exitCode) || failed.exitCode === 0
      || passed.exitCode !== 0 || index(failure) >= index(pass) || !executesTrackedTest(argsA, input.testPath)
      || !same(argsA.argv, argsB.argv) || (argsA.cwd ?? '.') !== (argsB.cwd ?? '.')) return;
    const oldHash = privateHash(failure, input.candidatePath), newHash = privateHash(pass, input.candidatePath);
    const testHash = privateHash(failure, input.testPath);
    if (oldHash !== input.candidateASha256 || !newHash || newHash === oldHash || !testHash || testHash !== privateHash(pass, input.testPath)) return;
    const authored = receipts.find(receipt => scoped(receipt, revise, 'qa', 'review') && index(receipt) < index(failure)
      && revise.receiptIds.includes(receipt.id) && (revise.taskIds ?? [revise.taskId]).includes(receipt.taskId)
      && receipt.toolName === 'sandbox_write' && object(receipt.arguments).path === input.testPath
      && typeof object(receipt.arguments).content === 'string' && hash(object(receipt.arguments).content as string) === testHash
      && details(receipt).sha256 === testHash);
    const revised = eventFor('review.decision', revise.taskId), accepted = eventFor('review.decision', accept.taskId);
    if (!authored || !revised || !accepted || revised.sequence >= accepted.sequence
      || !same(revised.detail, revise) || !same(accepted.detail, accept)) return;
    const publication = (sha256: string, before: AgentToolReceipt) => receipts.find(receipt => scoped(receipt, revise, 'dev', 'work')
      && receipt.toolName === 'publish_artifacts' && index(receipt) < index(before)
      && files(receipt).some(file => file.path === input.candidatePath && file.sha256 === sha256
        && before.publishedBefore?.some(current => {
          const observed = object(current);
          return observed.path === file.path && observed.sha256 === file.sha256 && observed.bytes === file.bytes
            && observed.version === file.version && observed.publicationId === file.publicationId && observed.owner === file.owner;
        })));
    const pubA = publication(oldHash, failure), pubB = publication(newHash, pass);
    if (!pubA || !pubB || index(pubB) <= index(failure)) return;
    const fileA = files(pubA).find(file => file.path === input.candidatePath)!;
    const fileB = files(pubB).find(file => file.path === input.candidatePath)!;
    if (typeof fileA.version !== 'number' || typeof fileB.version !== 'number' || fileB.version <= fileA.version) return;
    const finalCurrent = input.currentArtifacts.map(object).some(file => file.path === fileB.path && file.sha256 === fileB.sha256
      && file.bytes === fileB.bytes && file.version === fileB.version && file.owner === fileB.owner && file.publicationId === fileB.publicationId);
    if (!finalCurrent) return;
    const observedPublication = (receipt: AgentToolReceipt, expected: ObjectValue) => receipt.publishedBefore?.some(file => {
      const current = object(file);
      return current.path === expected.path && current.sha256 === expected.sha256 && current.version === expected.version
        && current.publicationId === expected.publicationId && current.owner === 'dev';
    });
    if (!observedPublication(failure, fileA) || !observedPublication(pass, fileB)) return;
    const repairedTurn = eventFor('model.returned', pubB.taskId);
    if (!repairedTurn || repairedTurn.sequence <= revised.sequence || repairedTurn.sequence >= accepted.sequence
      || object(repairedTurn.detail).agentId !== 'dev' || object(repairedTurn.detail).mode !== 'work') return;
    const imported = (publicationReceipt: AgentToolReceipt, check: AgentToolReceipt, decision: QaReviewDecision) => receipts.find(receipt => scoped(receipt, decision, 'qa', 'review')
      && decision.receiptIds.includes(receipt.id) && (decision.taskIds ?? [decision.taskId]).includes(receipt.taskId)
      && receipt.toolName === 'import_artifacts' && index(receipt) > index(publicationReceipt) && index(receipt) < index(check)
      && files(receipt).some(file => file.path === input.candidatePath && file.targetPath === input.candidatePath
        && files(publicationReceipt).some(published => published.path === file.path && published.version === file.version && published.sha256 === file.sha256)));
    const importA = imported(pubA, failure, revise), importB = imported(pubB, pass, accept);
    if (!importA || !importB) return;
    const deliveries = receipts.filter(receipt => receipt.stageId === revise.stageId && receipt.toolName === 'request_github_delivery' && good(receipt));
    // A must never have been queued, including through an unrelated order.
    if (deliveries.some(receipt => array(details(receipt).artifacts).some(file => file.path === input.candidatePath && file.sha256 === oldHash))) return;
    if (!requireDelivery) {
      if (deliveries.length) return;
      const workAccepted = events.find(event => event.type === 'work.accepted' && object(event.detail).orderId === accept.orderId && event.sequence > accepted.sequence);
      if (!workAccepted) return;
      return [pubA.id, importA.id, authored.id, failure.id, pubB.id, importB.id, pass.id];
    }
    const delivery = deliveries.find(receipt => scoped(receipt, accept, 'dev', 'work') && index(receipt) > index(pass)
      && details(receipt).status === 'pending-not-pushed' && typeof details(receipt).requestId === 'string'
      && array(details(receipt).artifacts).some(file => file.path === input.candidatePath && file.sha256 === newHash));
    if (!delivery || !observedPublication(delivery, fileB)) return;
    const deliveryTurn = eventFor('model.returned', delivery.taskId);
    const workAccepted = events.find(event => event.type === 'work.accepted' && object(event.detail).orderId === accept.orderId && event.sequence > accepted.sequence);
    const queued = events.find(event => event.type === 'work.delivery-queued' && object(event.detail).orderId === accept.orderId
      && object(event.detail).status === 'pending-not-pushed' && array(object(event.detail).artifacts).some(file => file.path === input.candidatePath && file.sha256 === newHash));
    if (!deliveryTurn || !workAccepted || !queued || deliveryTurn.sequence <= workAccepted.sequence || queued.sequence <= deliveryTurn.sequence
      || object(deliveryTurn.detail).agentId !== 'dev' || object(deliveryTurn.detail).mode !== 'work') return;
    return [pubA.id, importA.id, authored.id, failure.id, pubB.id, importB.id, pass.id, delivery.id];
  }

  for (const revise of input.decisions.filter(decision => decision.verdict === 'revise' && decision.owner === 'dev' && decision.reviewer === 'qa')) {
    const accepts = input.decisions.filter(decision => decision.verdict === 'accept' && decision.owner === 'dev' && decision.reviewer === 'qa'
      && decision.stageId === revise.stageId && decision.orderId === revise.orderId);
    for (const accept of accepts) {
      for (const failure of reviewChecks(revise)) {
        for (const pass of reviewChecks(accept)) {
          const ids = matchPair(revise, accept, failure, pass);
          if (ids) return outcome(true, requireDelivery ? 'Observed seeded A private failure, unchanged-test repair retest, and postreview queued B only; no push or task correctness claimed' : 'Observed seeded A private failure, unchanged-test repair retest and actual peer acceptance; delivery remains unverified', ids);
        }
      }
    }
  }
  return outcome(false, 'Missing authenticated seed, review rounds, exact private tests/imports, repair turn, or postreview queued B');
}
