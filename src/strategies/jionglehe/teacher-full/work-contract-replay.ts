import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { assertArtifactPathNoLinks } from '../../../scenarios/workspace.js';
import { HANDOFF_FIXTURE, HANDOFF_PACK_ID, handoffScenario } from './handoff-fixture.js';
import { auditQaReceipts, type QaBoardEvent, type QaReviewDecision } from './qa-receipt-audit.js';
import { auditQaFollowup, authenticatedQaHistoryReceiptIds } from './work-contracts.js';
import type { AgentToolReceipt } from './runtime.js';
type Row = Record<string, unknown>;
const asRecord = (v: unknown): Row => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Row : {};
const hash = (v: string) => createHash('sha256').update(v).digest('hex');
const samePublication = (a: unknown, b: unknown) => ['path', 'bytes', 'sha256', 'owner', 'version', 'publicationId'].every(k => asRecord(a)[k] !== undefined && asRecord(a)[k] === asRecord(b)[k]);
const isChild = (child: AgentToolReceipt, parent: AgentToolReceipt) => typeof parent.toolCallId === 'string' && parent.toolCallId.length > 0 && child.parentToolCallId === parent.toolCallId;
/** Read-only first-submission reconstruction. Never runs tests or changes acceptance. */
export function replayQaFirstSubmission(attemptRoot: string) {
  const scope = 'Saved first-submission provenance only; no agent test execution, simulated acceptance, task correctness or benchmark score';
  try {
    const root = resolve(attemptRoot);
    const read = (path: string) => { assertArtifactPathNoLinks(path); return readFileSync(path, 'utf8'); };
    const json = (path: string): Row => asRecord(JSON.parse(read(path)));
    const invocation = json(join(root, 'invocation.json'));
    const expectedPackHash = hash(JSON.stringify({
      scenario: handoffScenario(), fixture: HANDOFF_FIXTURE
    }));
    if (invocation.kind !== 'bounded-development-handoff' || invocation.originalTeacherFull !== false
      || invocation.attemptId !== basename(root) || asRecord(invocation.pack).id !== HANDOFF_PACK_ID
      || asRecord(invocation.pack).hash !== expectedPackHash)
      throw new Error('Attempt invocation/fixture pack provenance missing or mismatched');
    const seed = json(join(root, 'fixture-provenance.json'));
    if (seed.kind !== 'controlled-preexisting-input' || seed.version !== 'A' || seed.agentId !== 'dev'
      || seed.path !== HANDOFF_FIXTURE.path || seed.sha256 !== hash(HANDOFF_FIXTURE.content)
      || seed.bytes !== Buffer.byteLength(HANDOFF_FIXTURE.content))
      throw new Error('Trusted fixture provenance mismatch');
    const board = json(join(root, 'controller', 'task-1', 'board.json'));
    const events = board.decisions as QaBoardEvent[];
    if (!Array.isArray(events) || events.some((e, i) => !Number.isSafeInteger(e.sequence) || i > 0 && e.sequence <= events[i - 1]!.sequence))
      throw new Error('Ambiguous board timeline');
    const first = events.find(e => e.type === 'work-contract.qa-first-submission' && asRecord(e.detail).agentId === 'qa');
    if (!first)
      throw new Error('No recorded first QA submission');
    const detail = asRecord(first.detail);
    const native = events.filter(e => e.type === 'work.native-submission' && e.sequence < first.sequence && asRecord(e.detail).taskId === detail.taskId);
    if (native.length !== 1)
      throw new Error('Missing unique native first submission');
    const evidenceRoot = join(root, 'evidence');
    assertArtifactPathNoLinks(evidenceRoot);
    const all = readdirSync(evidenceRoot).filter(n => /^tool-[a-f0-9-]{36}\.json$/u.test(n)).map(n => {
      const r = json(join(evidenceRoot, n)) as unknown as AgentToolReceipt;
      if (n !== r.id + '.json')
        throw new Error('Receipt filename mismatch');
      return r;
    }).sort((a, b) => a.observedAt.localeCompare(b.observedAt));
    const submission = all.find(r => r.id === asRecord(native[0]!.detail).receiptId);
    const typed=asRecord(asRecord(submission?.arguments).qaReport);
    const isTyped=Object.keys(typed).length>0;
    if(isTyped && (Object.keys(asRecord(submission?.arguments)).length!==1 || Object.keys(typed).sort().join(',')!=='executionReceiptId,message,status'
      || typeof typed.executionReceiptId!=='string' || typeof typed.message!=='string' || !typed.message.trim() || !['passed','failed','unverified'].includes(String(typed.status)))) throw new Error('Invalid typed QA submission arguments');
    const expectedAction=isTyped ? {action:'done',summary:typed.message,evidence:['acceptance/task-1.json','receipt:'+typed.executionReceiptId]} : asRecord(submission?.arguments).workAction;
    if (!submission || submission.toolName !== 'submit_work' || submission.agentId !== 'qa' || submission.mode !== 'work' || submission.stageId !== 'task-1'
      || submission.orderId !== detail.orderId || submission.taskId !== detail.taskId || submission.error
      || asRecord(submission.result).isError === true
      || JSON.stringify(asRecord(asRecord(submission.result).details).workAction) !== JSON.stringify(expectedAction)
      || asRecord(expectedAction).action !== 'done'
      || JSON.stringify(asRecord(expectedAction).evidence) !== JSON.stringify(detail.evidence))
      throw new Error('First submission is not bound to actual native receipt');
    const turnSequence = (receipt: AgentToolReceipt) => events.find(e => e.type === 'model.returned' && asRecord(e.detail).taskId === receipt.taskId)?.sequence ?? Infinity;
    const receipts = all.filter(r => r.observedAt <= submission.observedAt && turnSequence(r) < first.sequence)
      .sort((left, right) => turnSequence(left) - turnSequence(right) || left.observedAt.localeCompare(right.observedAt) || (isChild(left, right) ? -1 : isChild(right, left) ? 1 : 0));
    for (let i = 0; i < receipts.length; i++) {
      const r = receipts[i]!;
      if (!Number.isFinite(Date.parse(r.observedAt)))
        throw new Error('Invalid receipt timestamp');
      const previous = receipts[i - 1];
      const causalTools = ['publish_artifacts', 'import_artifacts', 'sandbox_write', 'sandbox_exec', 'submit_work'];
      if (previous && r.observedAt === previous.observedAt && r.taskId === previous.taskId && causalTools.includes(r.toolName) && causalTools.includes(previous.toolName) && !(isChild(r, previous) || isChild(previous, r)))
        throw new Error('Ambiguous same-turn causal receipt order');
      const turns = events.filter(e => e.sequence < first.sequence && e.type === 'model.returned' && asRecord(e.detail).taskId === r.taskId);
      if (turns.length !== 1 || asRecord(turns[0]!.detail).agentId !== r.agentId || asRecord(turns[0]!.detail).mode !== r.mode)
        throw new Error('Receipt lacks unique original agent turn');
    }
    const snapshots = submission.publishedBefore;
    const current = snapshots ? [...snapshots] : undefined;
    // Native publication children complete inside submit_work, after its pre-call snapshot.
    const requestedPaths = isTyped ? ['acceptance/task-1.json'] : asRecord(submission.arguments).publishPaths;
    const publicationChildren = receipts.filter(r => typeof submission.toolCallId === 'string' && submission.toolCallId.length > 0 && r.parentToolCallId === submission.toolCallId && r.stageId === submission.stageId && r.mode === submission.mode && r.taskId === submission.taskId && r.agentId === 'qa' && r.orderId === submission.orderId && r.toolName === 'publish_artifacts' && !r.error);
    const reusedMetadata = asRecord(asRecord(submission.result).details).reusedPublications;
    if (requestedPaths === undefined && reusedMetadata !== undefined) throw new Error('Reused publication proof lacks requested paths');
    if (requestedPaths !== undefined) {
      if (!Array.isArray(requestedPaths) || requestedPaths.some(path => typeof path !== 'string') || new Set(requestedPaths).size !== requestedPaths.length) throw new Error('Invalid native requested publication paths');
      const reuseValue = asRecord(asRecord(submission.result).details).reusedPublications;
      const reused = reuseValue === undefined ? [] : reuseValue;
      if (!Array.isArray(reused)) throw new Error('Malformed reused publication proof');
      const reusedPaths: string[] = [];
      for (const value of reused) {
        const proof = asRecord(value);
        if (proof.path !== 'acceptance/task-1.json' || !requestedPaths.includes(proof.path) || reusedPaths.includes(proof.path)) throw new Error('Unexpected reused publication path');
        const direct = receipts.find(receipt => receipt.id === proof.receiptId);
        const snapshot = current?.find(file => samePublication(file, proof));
        const privateFile = submission.privateFilesBefore?.find(file => file.path === proof.path && file.sha256 === proof.sha256 && file.bytes === proof.bytes);
        if (!direct || !Array.isArray(asRecord(direct.arguments).paths) || !(asRecord(direct.arguments).paths as unknown[]).includes(proof.path) || direct.parentToolCallId || direct.taskId !== submission.taskId || direct.stageId !== submission.stageId || direct.orderId !== submission.orderId || direct.agentId !== 'qa' || direct.mode !== 'work' || direct.toolName !== 'publish_artifacts' || direct.error || asRecord(direct.result).isError === true || direct.observedAt >= submission.observedAt || !snapshot || !privateFile || !Array.isArray(asRecord(direct.result).details) || !(asRecord(direct.result).details as unknown[]).some(file => samePublication(file, proof))) throw new Error('Unbound reused publication proof');
        reusedPaths.push(proof.path);
      }
      const atomicPaths = requestedPaths.filter(path => !reusedPaths.includes(path));
      if (atomicPaths.length > 0) {
        if (publicationChildren.length !== 1) throw new Error('Missing unique requested native publication child');
        const child = publicationChildren[0]!;
        const childPaths = asRecord(child.arguments).paths;
        const published = asRecord(child.result).details;
        const equalPaths = (paths: unknown) => Array.isArray(paths) && paths.length === atomicPaths.length && [...paths].sort().every((path, index) => path === [...atomicPaths].sort()[index]);
        if (asRecord(child.result).isError === true || !equalPaths(childPaths) || !Array.isArray(published) || !equalPaths(published.map(file => asRecord(file).path))) throw new Error('Requested native publication child paths or result mismatch');
      } else if (publicationChildren.length) throw new Error('Unexpected atomic child for coalesced paths');
    }
    for (const child of publicationChildren) {
      const published = asRecord(child.result).details;
      if (!Array.isArray(requestedPaths) || !Array.isArray(published) || published.some(file => !requestedPaths.includes(asRecord(file).path)))
        throw new Error('Atomic publication lacks native requested paths');
      if (asRecord(child.result).isError === true || !Array.isArray(published) || !current)
        throw new Error('Atomic publication evidence incomplete');
      for (const file of published) {
        const previous = current.findIndex(f => f.path === asRecord(file).path);
        if (previous >= 0)
          current.splice(previous, 1);
        current.push(file as typeof current[number]);
      }
    }
    if (!current)
      throw new Error('No publication snapshot at original submission');
    const registry = json(join(root, 'collaboration', 'registry.json')).artifacts;
    if (!Array.isArray(registry) || current.some(f => registry.filter(a => samePublication(a, f)).length !== 1))
      throw new Error('Ambiguous original publication registry');
    const priorEvents = events.filter(e => e.sequence < first.sequence);
    const decisions = priorEvents.filter(e => e.type === 'review.decision').map(e => e.detail as QaReviewDecision);
    const chain = auditQaReceipts({
      receipts, decisions, boardEvents: priorEvents, currentArtifacts: current, candidatePath: HANDOFF_FIXTURE.path, testPath: 'qa/range-total.test.mjs', candidateASha256: hash(HANDOFF_FIXTURE.content)
    });
    if (chain.status !== 'verified')
      throw new Error('Original accepted repair chain unverified: ' + chain.message);
    const reportPath = 'acceptance/task-1.json';
    const published = current.filter(f => asRecord(f).path === reportPath && asRecord(f).owner === 'qa');
    if (published.length !== 1)
      throw new Error('Missing unique original QA report publication');
    const report = asRecord(published[0]);
    if (typeof report.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(report.sha256))
      throw new Error('Invalid report hash');
    const reportContent = read(join(root, 'collaboration', 'versions', report.sha256 + '.txt'));
    if (hash(reportContent) !== report.sha256 || Buffer.byteLength(reportContent) !== report.bytes)
      throw new Error('Original archived report bytes mismatch');
    if(isTyped) {
      const expectedContent=JSON.stringify({schemaVersion:1,scenarioId:'software',stageId:'task-1',author:'qa',checks:[{id:'private-qa-repair-retest',status:typed.status,message:typed.message,evidence:['receipt:'+typed.executionReceiptId]}]},null,2)+'\n';
      const children=receipts.filter(r=>isChild(r,submission) && r.toolName==='sandbox_write');
      const writer=children[0], publication=publicationChildren[0];
      const sameScope=(r:AgentToolReceipt)=>r.agentId==='qa' && r.mode==='work' && r.stageId===submission.stageId && r.orderId===submission.orderId && r.taskId===submission.taskId;
      if(children.length!==1 || !writer || !publication || !sameScope(writer) || writer.error || asRecord(writer.result).isError===true
        || asRecord(writer.arguments).path!==reportPath || asRecord(writer.arguments).content!==expectedContent || reportContent!==expectedContent
        || asRecord(asRecord(writer.result).details).sha256!==report.sha256 || asRecord(asRecord(writer.result).details).bytes!==report.bytes
        || writer.observedAt>publication.observedAt || publication.observedAt>submission.observedAt) throw new Error('Typed QA report lacks bound write/publication content proof');
      const execution=receipts.find(r=>r.id===typed.executionReceiptId);
      const result=asRecord(asRecord(execution?.result).details);
      if(!execution || execution.observedAt>=writer.observedAt || result.timedOut!==false || !Number.isInteger(result.exitCode) || typed.status==='passed' && result.exitCode!==0) throw new Error('Typed QA execution/status proof mismatch');
    }
    const input = {
      receipts, stageId: 'task-1', orderId: String(detail.orderId), qaAgentId: 'qa', acceptedReceiptId: chain.evidenceIds[6]!, candidatePath: HANDOFF_FIXTURE.path, testPath: 'qa/range-total.test.mjs', submittedReceiptIds: (detail.evidence as string[]).filter(e => e.startsWith('receipt:')).map(e => e.slice(8)), currentArtifacts: current, allowedHistoricalReceiptIds: authenticatedQaHistoryReceiptIds(receipts, decisions, chain.evidenceIds)
    };
    const execution = auditQaFollowup(input);
    if(isTyped && execution.status!=='verified') throw new Error('Typed QA accepted-B execution proof unverified: '+execution.message);
    const matrix = auditQaFollowup({
      ...input, reportPath, reportContent
    });
    const publicationReceipts = receipts.filter(r => r.agentId === 'qa' && r.stageId === 'task-1' && r.orderId === detail.orderId && r.mode === 'work' && r.toolName === 'publish_artifacts' && !r.error && asRecord(r.result).isError !== true && Array.isArray(asRecord(r.result).details) && (asRecord(r.result).details as unknown[]).some(f => samePublication(f, report)));
    if (publicationReceipts.length !== 1)
      throw new Error('Original report lacks unique publication receipt');
    const next = events.find(e => e.sequence > first.sequence && e.type === 'model.returned' && asRecord(e.detail).agentId === 'qa' && asRecord(e.detail).mode === 'work');
    const window = events.filter(e => e.sequence > first.sequence && (!next || e.sequence < next.sequence));
    const peer = window.find(e => e.type === 'review.decision' && asRecord(e.detail).orderId === detail.orderId);
    const rejection = window.find(e => e.type === 'work.evidence-rejected' && asRecord(e.detail).orderId === detail.orderId);
    return {
      schemaVersion: 1, scope, attemptId: invocation.attemptId, status: 'replayed', firstSubmission: {
        sequence: first.sequence, taskId: detail.taskId, orderId: detail.orderId
      }, currentExecution: execution, originalReportPublication: {
        status: 'verified', ...report, receiptId: publicationReceipts[0]!.id
      }, currentValidatorMatrix: matrix, originalOptionalHistoryRejected: !!rejection && /history/iu.test(String(asRecord(rejection.detail).reason)), currentValidatorHistoryRejected: matrix.status === 'unverified' && /history|Historical|cross-stage or future/iu.test(matrix.message), originalPeerVerdict: peer ? asRecord(peer.detail).verdict : 'not-observed', originalRejection: rejection ? asRecord(rejection.detail).reason : null, originalWholeRun: {
        boardState: board.state, taskCorrectness: 'not-validated'
      }, pins: {
        candidate: current.find(f => asRecord(f).path === HANDOFF_FIXTURE.path), privateTest: receipts.find(r => r.id === chain.evidenceIds[6])?.privateFilesBefore?.find(f => f.path === 'qa/range-total.test.mjs')
      }
    };
  }
  catch (error) {
    return {
      schemaVersion: 1, scope, status: 'unknown', reason: String(error)
    };
  }
}
