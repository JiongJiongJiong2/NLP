import { randomUUID } from 'node:crypto';
import type { CollaborationStrategy, StrategyContext, TaskResult, ArtifactReceipt } from '../../core/contracts.js';
import { emptyUsage } from '../../core/contracts.js';
import { ArtifactRuntime } from '../../runtime/artifact-runtime.js';
import { ArtifactService } from '../../services/artifacts.js';
import { contentHash } from '../../services/workspaces.js';
import { BountySession } from './coordination.js';
import { OwnerDecisionSchema, BidDecisionSchema, IntegrationSchema, parseDecision } from './v2-protocol.js';

export const artifactProfile = { version: 'artifact-foundation-v2', codeCalls: 12, codeMs: 180000, codeTokens: 8192,
  decisionTokens: 1024, decisionMs: 30000, ownerRounds: 6, requests: 3, maxDispatches: 48, maxTools: 256 };
export function createArtifactStrategy(method: 'single' | 'fixed' | 'bounty', service: ArtifactService, runtime: ArtifactRuntime,
  profile = artifactProfile, resumed?: { description: string; baseHash: string; contractId: string; actor: string }): CollaborationStrategy {
  return { id: `${method}.artifact-foundation.v2`, async run(context) {
    const root = context.tasks[0]!; const owner = context.agents[0]!.id; const budget = context.budget!;
    const rootBase = contentHash(service.files.read(owner)); let ownerRounds = 0, requests = 0, rotate = 0;
    const publicProgress: Record<string, unknown>[] = [];
    const session = new BountySession(owner, context.agents.map((a) => a.id), service.files, context.emit, { autoIntegrate: false });
    const possible = (calls = 1, dispatches = 1) => !context.signal?.aborted && budget.snapshot().remainingCalls >= calls
      && budget.snapshot().remainingDispatches >= dispatches && budget.snapshot().remainingTools > 0 && budget.snapshot().remainingMs > 100;
    const failure = (reason: string): TaskResult => ({ taskId: root.id, agentId: owner, status: 'failed', answer: '', error: reason,
      elapsedMs: 0, usage: emptyUsage(), execution: { status: context.signal?.aborted ? 'cancelled' : 'failed', reason } });
    const state = (actor: string) => ({ ...service.state(actor, budget), source: service.files.read(actor), publicExamples: service.files.publicCases,
      ownerRounds, requests, limits: profile, publicProgress, canRequestHelp: possible(4, 4) && requests < profile.requests,
      eligibleActions: possible() ? ['continue','request_help','finish','stop'] : ['stop'] });
    const execute = async (actor: string, kind: 'code' | 'decision', prompt: string, rootExecution = false, grant?: (id: string) => void) => {
      if (!possible()) return undefined;
      const id = rootExecution ? root.id : `artifact-${kind}-${randomUUID()}`;
      if (kind === 'code') {
        if (grant) grant(id); else service.grant({ actor, workUnitId: id, scope: actor === owner ? 'root' : 'work', goalId: root.id, baseHash: rootBase });
      }
      const remaining = budget.snapshot();
      runtime.planned.set(id, { kind, calls: rootExecution ? remaining.remainingCalls : kind === 'code' ? Math.min(profile.codeCalls, Math.max(1, remaining.remainingCalls - 1)) : 1,
        wallMs: rootExecution ? remaining.remainingMs : kind === 'code' ? profile.codeMs : profile.decisionMs,
        outputTokens: kind === 'code' ? profile.codeTokens : profile.decisionTokens });
      const instruction = kind === 'code' ? 'You have supplied source and public examples. Use atomic hash-bound edits, optionally small append/exact replacements. Draft syntax errors are diagnostics. check_submit checks and delivers in ONE operation; successful submission ends the unit without prose. Do not repeatedly rewrite identical content. No unrelated counting tools are needed.'
        : 'Return ONLY strict schema JSON, no markdown or tools. Identity is scheduler-bound.';
      const result = await context.execute({ ...root, id, rootTaskId: root.id, outputKind: kind === 'code' ? 'artifact' : 'text',
        prompt: `${root.prompt}\n${instruction}\nWork: ${prompt}\nExplicit current/recovery state: ${JSON.stringify(state(actor))}` }, context.agents.find((a) => a.id === actor)!);
      publicProgress.push({ workUnitId: id, actor, kind, status: result.status, error: result.error, submittedHash: result.artifact?.artifactHash ?? null });
      return result;
    };
    const finish = (receipt: ArtifactReceipt) => context.completeArtifact!(root.id, receipt);
    const integrate = async (ref: string) => {
      const decision = await execute(owner, 'decision', `Schema: ${JSON.stringify(IntegrationSchema)}\nChoose integrate or reject this PUBLICLY verified delivery; hidden correctness is unknown. Helper source: ${service.files.artifact(ref)}`);
      if (!decision) return undefined;
      const parsed = parseDecision(IntegrationSchema, decision.answer); context.emit('member.bounty.artifact.integration_decision', { ...parsed, ref });
      if (parsed.action !== 'integrate') return undefined;
      await service.import(owner, ref, 'Owner explicitly chose integrate', context.signal);
      const id = `integrated-${randomUUID()}`; service.grant({ actor: owner, workUnitId: id, scope: 'root', goalId: root.id, baseHash: rootBase });
      budget.consumeTool(); const committed = await service.submit(owner, id, contentHash(service.files.read(owner)), context.signal, budget);
      if (committed.receipt) { context.emit('member.bounty.artifact.integrated', { ref, receipt: committed.receipt }); return finish(committed.receipt); }
    };
    try {
      if (method === 'single') {
        const result = await execute(owner, 'code', 'Solve and submit the original task.', true);
        return [result ?? failure('No root execution resources')];
      }
      if (method === 'fixed') {
        await execute(owner, 'decision', 'Analyze the original requirements and return a concise JSON plan.');
        let delivered: ArtifactReceipt | undefined;
        for (const actor of context.agents.slice(1).map((a) => a.id)) {
          if (delivered) await service.import(actor, delivered.ref, 'Fixed handoff for review', context.signal);
          const result = await execute(actor, 'code', delivered ? 'Review, correct and submit the handed-off implementation.' : 'Implement and submit the solution.');
          if (result?.artifact) delivered = result.artifact;
        }
        const final = delivered ? await integrate(delivered.ref) : undefined;
        return [final ?? failure('Fixed pipeline ended without an integrated root submission')];
      }
      const deliver = async (description: string, baseHash: string) => {
        session.phase = 'owner'; budget.consumeTool(); const post = session.tools(owner, root.id).find((t) => t.name === 'post_bounty')!;
        await post.execute(randomUUID(), { description }, context.signal);
        const contract = session.ledger.board().filter((r) => r.status === 'open').at(-1)!;
        const base = service.files.export(owner); if (base.sha256 !== baseHash) throw new Error('Posted base changed');
        session.phase = 'bidding'; const peers = context.agents.slice(1).map((a) => a.id);
        for (const actor of peers) {
          const result = await execute(actor, 'decision', `Schema: ${JSON.stringify(BidDecisionSchema)}\nVoluntarily bid or decline. Contract: ${JSON.stringify(contract)}\nPublished source: ${service.files.artifact(base.ref)}`);
          try { const bid = parseDecision(BidDecisionSchema, result?.answer ?? ''); context.emit('member.bounty.artifact.bid_decision', { actor, ...bid });
            if (bid.action === 'bid') { budget.consumeTool(); await session.tools(actor, root.id).find((t) => t.name === 'bid_bounty')!.execute(randomUUID(), { bountyId: contract.id, plan: bid.plan! }, context.signal); }
          } catch (error) { context.emit('member.bounty.artifact.protocol_error', { actor, phase: 'bid', error: String(error) }); }
        }
        const willing = session.bidders(contract.id); const actor = [...peers.slice(rotate % peers.length), ...peers.slice(0, rotate % peers.length)].find((a) => willing.includes(a));
        if (!actor || !possible(2, 2)) { const row = session.ledger.get(contract.id); session.ledger.cancel(row.id, row.version, 'No willing helper or insufficient recovery resources'); return undefined; }
        rotate++; session.assign(contract.id, actor, profile.codeMs + 5000); session.phase = 'solving';
        await service.import(actor, base.ref, 'Exact published contract base', context.signal);
        const result = await execute(actor, 'code', `Deliver this contract through check_submit. ${description}`, false,
          (id) => session.grantArtifactDelivery(service, contract.id, actor, id));
        budget.consumeTool(); await session.verify(contract.id, context.signal);
        const row = session.ledger.get(contract.id);
        if (row.status === 'accepted' && result?.artifact) return integrate(result.artifact.ref);
        if (['open','claimed','submitted'].includes(row.status)) session.ledger.cancel(row.id, row.version, 'Work ended without a valid delivery; another helper remains eligible');
        context.emit('member.bounty.artifact.delivery_failed', { actor, contract: row.id, state: service.state(actor, budget), resources: budget.snapshot() });
      };
      if (resumed) {
        if (rootBase !== resumed.baseHash) throw new Error('Snapshot target hash mismatch');
        session.ledger.post(owner, { id: resumed.contractId, kind: 'SOLVE', description: resumed.description,
          target: { id: 'candidate', revision: 1, artifactHash: resumed.baseHash }, acceptanceSpec: 'Pass immutable public examples under the original specification' });
        session.assign(resumed.contractId, resumed.actor, profile.codeMs + 5000); session.phase = 'solving';
        const base = service.files.export(owner); await service.import(resumed.actor, base.ref, 'Restored historical claim point, with seeded prior root usage', context.signal);
        context.emit('member.bounty.artifact.snapshot_restored', { contractId: resumed.contractId, actor: resumed.actor, baseHash: resumed.baseHash, resources: budget.snapshot() });
        const result = await execute(resumed.actor, 'code', `Deliver the already claimed historical contract through check_submit. ${resumed.description}`, false,
          (id) => session.grantArtifactDelivery(service, resumed.contractId, resumed.actor, id));
        budget.consumeTool(); await session.verify(resumed.contractId, context.signal);
        const row = session.ledger.get(resumed.contractId);
        const final = row.status === 'accepted' && result?.artifact ? await integrate(result.artifact.ref) : undefined;
        return [final ?? failure('Snapshot helper did not produce an explicitly integrated root submission')];
      }
      while (possible() && ownerRounds <= profile.ownerRounds && requests <= profile.requests) {
        const result = await execute(owner, 'decision', `Schema: ${JSON.stringify(OwnerDecisionSchema)}\nHelp is OPTIONAL. Choose continue/request_help/finish/stop and compare a concrete peer contribution in helpAssessment. No hidden feedback exists.`);
        let choice;
        try { choice = parseDecision(OwnerDecisionSchema, result?.answer ?? ''); } catch { context.emit('member.bounty.artifact.protocol_error', { phase: 'owner', resources: budget.snapshot() }); continue; }
        context.emit('member.bounty.artifact.decision', { ...choice, resources: budget.snapshot(), recovery: service.state(owner) });
        if (choice.action === 'stop') return [failure('Owner stopped without submission')];
        if (choice.action === 'finish') {
          const id = `finish-${randomUUID()}`; service.grant({ actor: owner, workUnitId: id, scope: 'root', goalId: root.id, baseHash: rootBase });
          budget.consumeTool(); const value = await service.submit(owner, id, contentHash(service.files.read(owner)), context.signal, budget);
          if (value.receipt) return [finish(value.receipt)]; continue;
        }
        if (choice.action === 'continue') {
          if (++ownerRounds > profile.ownerRounds) return [failure('Configured owner work limit reached')];
          const work = await execute(owner, 'code', 'Work on the original task; submit when the current candidate is ready.');
          if (work?.artifact) return [finish(work.artifact)];
          continue;
        }
        if (++requests > profile.requests || !possible(4, 4)) return [failure(`Help cannot run: ${JSON.stringify(budget.snapshot())}`)];
        const final = await deliver(choice.description!, contentHash(service.files.read(owner))); if (final) return [final];
      }
      return [failure(`Root resources or configured work limits exhausted: ${JSON.stringify(budget.snapshot())}`)];
    } finally { await session.close(); }
  } };
}
