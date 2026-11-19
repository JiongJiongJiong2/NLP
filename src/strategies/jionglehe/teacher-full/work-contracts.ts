import { createHash } from 'node:crypto';
import type { Plan, WorkOrder } from '../protocol.js';
import type { AgentToolReceipt } from './runtime.js';
import { executesTrackedTest } from './qa-receipt-audit.js';
import type { QaReviewDecision } from './qa-receipt-audit.js';

const obj = (v: unknown): Record<string, unknown> => v !== null && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : {};
const rows = (v: unknown) => Array.isArray(v) ? v.map(obj) : [];
const identity = (a: Record<string, unknown>, b: Record<string, unknown>) => ['path', 'sha256', 'bytes', 'version', 'publicationId', 'owner'].every(k => a[k] !== undefined && a[k] === b[k]);
const good = (r: AgentToolReceipt) => !r.error && r.result !== undefined && obj(r.result).isError !== true;
const details = (r: AgentToolReceipt) => obj(obj(r.result).details);
/** Require content actually observed by this review cycle, never metadata alone. */
export function auditQaPeerInspection(input: {
  receipts: readonly AgentToolReceipt[]; stageId: string; orderId: string; reviewerId: string;
  taskIds: readonly string[]; report: {path:string;sha256:string;bytes:number;version?:number};
  imports?: readonly {agentId:string;path:string;targetPath:string;version:number;sha256:string}[];
}): boolean {
  const own = input.receipts.filter(r => good(r) && r.stageId === input.stageId && r.orderId === input.orderId && r.agentId === input.reviewerId && r.mode === 'review' && input.taskIds.includes(r.taskId));
  const importReceipts = input.receipts.filter(r=>good(r) && r.agentId===input.reviewerId && r.toolName==='import_artifacts');
  const bindings = importReceipts.flatMap(r=>rows(obj(r.result).details));
  return bindings.some(binding => {
    if (binding.agentId !== input.reviewerId || binding.path !== input.report.path || binding.version !== input.report.version || binding.sha256 !== input.report.sha256) return false;
    const exact = (b: Record<string, unknown>) => b.agentId===input.reviewerId && b.path===input.report.path && b.version===input.report.version && b.sha256===input.report.sha256;
    const latestRegistry=input.imports?.filter(b=>b.targetPath===binding.targetPath && b.agentId===input.reviewerId).at(-1);
    if(input.imports && (!latestRegistry || !exact(latestRegistry))) return false;
    let content = '', offset = 0;
    for (const r of own) {
      const args = obj(r.arguments), d = details(r);
      if (r.toolName !== 'sandbox_read' || args.path !== binding.targetPath || (args.offset ?? 0) !== offset || typeof d.content !== 'string') continue;
      const priorBinding=importReceipts.filter(i=>input.receipts.indexOf(i)<input.receipts.indexOf(r))
        .flatMap(i=>rows(obj(i.result).details)).filter(b=>b.targetPath===binding.targetPath && b.agentId===input.reviewerId).at(-1);
      if(!priorBinding || !exact(priorBinding)) continue;
      if (d.sha256 !== input.report.sha256 || d.bytes !== input.report.bytes) continue;
      content += d.content;
      // Sandbox offsets count Unicode code points, as Python slicing does.
      offset += Array.from(d.content).length;
      if (d.truncated !== true && createHash('sha256').update(content).digest('hex') === input.report.sha256 && Buffer.byteLength(content) === input.report.bytes) return true;
    }
    return false;
  });
}
/** Extend an authenticated chain with observed QA tools from its exact linked review turns.
 * Membership authenticates the observation only, never a history entry's accompanying narrative.
 */
export function authenticatedQaHistoryReceiptIds(receipts: readonly AgentToolReceipt[], decisions: readonly QaReviewDecision[], chainIds: readonly string[]): string[] {
  const failure = receipts.find(r => r.id === chainIds[3]), pass = receipts.find(r => r.id === chainIds[6]);
  if (!failure || !pass) return [...chainIds];
  const matched = decisions.filter(d => d.owner === 'dev' && d.reviewer === 'qa' && d.stageId === pass.stageId && d.orderId === pass.orderId
    && d.receiptIds.includes(d.verdict === 'revise' ? failure.id : pass.id)
    && (d.taskIds ?? [d.taskId]).includes(d.verdict === 'revise' ? failure.taskId : pass.taskId));
  if (!matched.some(d=>d.verdict==='revise') || !matched.some(d=>d.verdict==='accept')) return [...chainIds];
  const observations = receipts.filter(r => good(r) && r.agentId === 'qa' && r.stageId === pass.stageId && r.orderId === pass.orderId
    && r.mode === 'review' && matched.some(d => d.receiptIds.includes(r.id) && (d.taskIds ?? [d.taskId]).includes(r.taskId))
    && (r.toolName !== 'send_message' || obj(r.arguments).to === 'dev' && typeof obj(r.arguments).text === 'string' && !!(obj(r.arguments).text as string).trim()
    && details(r).from === 'qa' && details(r).to === 'dev' && details(r).text === obj(r.arguments).text
    && Number.isInteger(details(r).sequence) && (details(r).sequence as number) > 0));
  return [...new Set([...chainIds, ...observations.map(r => r.id)])];
}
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
    if (matrix.history !== undefined && !Array.isArray(matrix.history)) return fail('matrix.history must be an array of labelled entries. Edit and republish the changed QA matrix; preserve accepted source and current execution receipts.');
    const history: (Record<string, unknown> & {index:number})[] = rows(matrix.history).map((h, index) => ({ ...h, evidence: typeof h.evidence === 'string' ? [h.evidence] : h.evidence, index }));
    for (const h of history) {
      if (!Array.isArray(h.evidence) || h.evidence.length === 0 || h.evidence.some(e => typeof e !== 'string' || !e.startsWith('receipt:'))) return fail(`matrix.history[${h.index}].evidence must be a receipt:ID string or a nonempty array of receipt:ID strings. Edit and republish the changed QA matrix; preserve accepted source and current execution receipts.`);
      if (typeof h.message !== 'string' || !h.message.trim()) return fail(`matrix.history[${h.index}].message must be nonempty text describing historical observations. Edit and republish the changed QA matrix; preserve accepted source and current execution receipts.`);
    }
    const historicalReceipts = new Map<string, AgentToolReceipt>();
    for (const row of [...checks, ...history]) {
      for (const evidence of row.evidence as unknown[]) {
        if (typeof evidence !== 'string') return fail('Invalid evidence reference');
        if (!evidence.startsWith('receipt:')) continue;
        const referenced = input.receipts.find(r => r.id === evidence.slice(8));
        if (!referenced || referenced.stageId !== input.stageId || input.receipts.indexOf(referenced) >= input.receipts.indexOf(report)) return fail('Unknown, cross-stage or future receipt reference');
        const historical = history.some(h=>h === row);
        if (historical && (!(input.allowedHistoricalReceiptIds ?? [input.acceptedReceiptId]).includes(referenced.id)
          || input.receipts.indexOf(referenced) >= input.receipts.indexOf(check))) return fail(`matrix.history[${obj(row).index}].evidence references ${evidence}, which is not an authenticated earlier chain receipt or observed QA tool in its linked dev review decisions. Use actual allowed IDs, edit and republish the changed QA matrix; preserve accepted source and execution receipts.`);
        if (!historical && (!scoped(referenced) || input.receipts.indexOf(referenced) <= input.receipts.indexOf(accepted))) return fail('Historical receipts must be labelled separately from current checks');
        if (historical) historicalReceipts.set(referenced.id,referenced);
      }
    }
    return { status: 'verified' as const, message: 'Current QA execution and report publication observed', evidenceIds: [check.id, report.id],
      historicalObservations:[...historicalReceipts.values()].map(r=>({receiptId:r.id,toolName:r.toolName,scope:'history-only-observation' as const,
        ...(r.toolName==='sandbox_exec'?{exitCode:details(r).exitCode,timedOut:details(r).timedOut}:{}),narrativeValidated:false as const})),
      limitations:'History authenticates recorded tool observations only; accompanying narrative and task correctness are not validated. History cannot satisfy current QA execution.' };
  }
  return { status: 'verified' as const, message: 'Current QA execution observed', evidenceIds: [check.id] };
}

export type WorkContractMode = 'plan' | 'work' | 'review' | 'help';
export interface FinalQaRoleContract {
  kind: 'final-qa-current-candidate';
  candidate: 'accepted-current-B';
  evidenceScope: 'current-order-work';
  reportPath: string;
  historyScope: 'authenticated-earlier-chain-only';
  submission: 'qaReport';
}
/** The recorded plan is provenance; this typed role contract defines the current final-QA duty. */
export function renderWorkContractOrder(order: WorkOrder, mode: WorkContractMode, stageId: string) {
  const original = { ...order, dependsOn: [...order.dependsOn] };
  if (mode !== 'plan' && ['release','lead'].includes(order.owner)) {
    const primaryArtifact=order.owner==='release'?'setup/usage Markdown document':'concise final evidence summary Markdown document';
    return {order:{...original,acceptance:original.acceptance+` Primary deliverable: publish your own ${primaryArtifact}; include separately requested outputs. Cite actual current observations and exact dependency publications. Supporting private probes alone do not fulfill this artifact duty.`},
      roleContract:{kind:'bounded-document-output' as const,primaryArtifact,
        evidenceScope:'current-order-work' as const,optionalTools:['send_message','memory_note'],
        reviewDuty:'Import exact submitted primary artifact versions, read actual contents and compare citations to dependencies; give an independent verdict.'}};
  }
  if (order.owner !== 'qa' || mode === 'plan') return { order: original };
  const roleContract: FinalQaRoleContract = {kind:'final-qa-current-candidate',candidate:'accepted-current-B',
    evidenceScope:'current-order-work',reportPath:`acceptance/${stageId}.json`,historyScope:'authenticated-earlier-chain-only',submission:'qaReport'};
  return {
    roleContract,
    sourcePlanOrder: {purpose:'original-plan-provenance-only' as const, operative:false as const, orderId:original.id},
    order: { ...original,
      goal: `Verify the accepted current B publication after producer and release work using QA's own current-order tools; submit your personally judged current execution through submit_work qaReport to publish ${roleContract.reportPath}.`,
      acceptance: `Execute the accepted review's unchanged independently authored private test on exact accepted B with identical argv and cwd in this order. Then invoke submit_work({qaReport:{executionReceiptId:"actual-bare-tool-ID",status:"passed|failed|unverified",message:"your actual observation and limits"}}). Choose status yourself from observed evidence; use the bare successful execution tool ID, not a receipt: prefix. The tool publishes ${roleContract.reportPath} from your typed observation. qaReport is the ONLY top-level key; never combine it with workAction, publishPaths or githubDelivery. Preserve accepted source and test bytes. The original hand-authored matrix/publication route remains available for optional history or custom content; history is not requested by default.`,
    },
  };
}

export function workContractContext(order: WorkOrder, mode: string, context: {stageId?: string; acceptedReceipt?: AgentToolReceipt} = {}) {
  const duties = order.owner === 'qa' && mode === 'review'
    ? 'Independently review the submitted final QA current-B execution and exact QA-published matrix against this operative order. Verify current tool, source/test/command, publication and report provenance. Earlier repair-chain receipts are historical references, not unfinished QA work. Request revisions only for concrete current-order deficiencies.'
    : order.owner === 'qa' && mode === 'help'
      ? 'Advise on the current final-QA B execution or matrix publication deficiency. Preserve owner and evidence scope. Earlier repair-chain observations are historical references; advice cannot complete QA work.'
    : mode === 'review' && ['release','lead'].includes(order.owner)
      ? 'Use native tools immediately to import the exact submitted publication versions and read the primary document/summary. Compare citations and claims with current dependency evidence. Return accept or revise from your own observation with concrete limits; continue only for a needed observation or actual tool error. Do not require optional verifier publication or rerun unchanged peer QA tests. Review remains independent.'
    : mode === 'review'
    ? 'Review this owner\'s submitted current artifacts independently. For dev, author your own private test, execute it on the current candidate and return a concrete verdict. After an actual revise, retest the repaired publication using the identical script, argv and cwd. Review never substitutes for a later work order.'
    : mode === 'help'
      ? 'Provide advisory diagnosis only; assistance cannot complete another owner\'s work or inherit its receipt provenance.'
      : order.owner === 'qa'
        ? 'Run your unchanged accepted private test on exact B using identical argv/cwd in this current order. Next submit_work({qaReport:{executionReceiptId:"actual-bare-tool-ID",status:"passed|failed|unverified",message:"your QA-authored observations and limits"}}). Personally judge status; cite the actual execution ID without receipt: prefix. This typed submission publishes the required report. Use qaReport as the ONLY top-level key; never combine it with workAction or publishPaths. Do not recreate A or rerun completed tests merely to obtain a new ID. Hand-authored matrix/history is optional, not a required extra deliverable.'
        : order.owner === 'release'
          ? 'Produce a small setup/usage Markdown document as the primary release artifact. Cite exact accepted B path, SHA-256, version and publicationId and the actual QA command/path. Inspect B and verify chosen examples with your private probe/tools, then write and publish the document before done. A standalone verifier is not the release deliverable; keep optional probes private. Include separately requested outputs if any. Cite your own current publication/execution receipts and distinguish observed peer artifacts from your own output. Batch independent operations; use supplied exact manifests instead of repeated inventories. Publish the document once: publish_artifacts then workAction without publishPaths, or workAction with publishPaths for the unpublished document. Messages and memory notes are optional. Preserve accepted code and pending-not-pushed delivery limits.'
          : order.owner === 'lead'
            ? 'After final QA acceptance, inspect exact current producer and QA artifacts with your own tools and publish a concise dedicated Markdown summary artifact. Cite actual agent/order/tool receipts and exact publications, observed results and limitations. Clearly distinguish your summary from peer-owned source, docs and QA report. Submit done with your published summary path and current-order tool evidence; queue only your accepted own output if delivery is requested after review. Do not recreate producer checks. Batch independent reads; messages and memory notes are optional.'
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
  return { ...plan, orders: plan.orders.map(order => ({ ...order, dependsOn: [...order.dependsOn] })) };
}
