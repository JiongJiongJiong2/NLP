import { randomUUID } from 'node:crypto';
import type { CollaborationStrategy, StrategyContext, TaskResult } from '../../core/contracts.js';
import { AgentRegistry } from '../../core/registry.js';
import { contentHash } from '../../services/workspaces.js';
import { BountySession } from './coordination.js';
import { PhaseRuntime, type Phase } from './v2-phases.js';
import { helpFeasibility, timingPolicy, type TimingPolicy } from './v2-timing.js';
import { BidDecisionSchema, IntegrationSchema, OfferSchema, OwnerDecisionSchema, parseDecision } from './v2-protocol.js';

const JSON_ONLY = 'Return ONLY a JSON object matching the schema below. No tools, markdown or extra prose. All necessary public state is provided. Identity is bound by the scheduler.';

export class BountyV2 implements CollaborationStrategy {
  readonly id = 'bounty.solve.v2';
  readonly decisions: Record<string, unknown>[] = [];
  readonly serviceTimings: { phase: string; elapsedMs: number }[] = [];
  readonly offers: Record<string, unknown>[] = [];
  readonly decisionDiagnostics: Record<string, unknown>[] = [];
  readonly timing: TimingPolicy;
  private readonly evidence = new Map<string, { artifactHash: string; code: string }>();
  stopReason = 'not_started';
  private calls = 0; private dispatches = 0; private ownerRounds = 0; private requests = 0; private operations = 0;
  private summary = ''; private roundRobin = 0;
  constructor(readonly session: BountySession, readonly phases: PhaseRuntime,
    readonly policy: { totalModelCalls: number; deadline: number; maxTasks: number; timingProfile?: 'current' | 'relaxed' }) {
    this.timing = timingPolicy(policy.timingProfile);
  }
  get diagnostics() { return { stopReason: this.stopReason, decisions: this.decisions, phases: this.phases.records,
    serviceTimings: this.serviceTimings, offers: this.offers, decisionDiagnostics: this.decisionDiagnostics,
    ownerWorkRounds: Math.min(this.ownerRounds, 3), dispatches: this.dispatches,
    decisionEvidence: [...this.evidence.values()], coordinationOperations: this.operations, requests: this.requests }; }

  async run(context: StrategyContext): Promise<TaskResult[]> {
    if (context.tasks.length !== 1 || context.agents.length !== 3) throw new Error('Bounty v2 requires one root and three agents.');
    const root = context.tasks[0]!; const owner = this.session.owner; const files = this.session.files;
    const registry = new AgentRegistry(context.agents);
    const candidates = registry.compatible(root);
    if (candidates.length !== 3 || root.agentId && root.agentId !== owner) throw new Error('All v2 members must satisfy root routing.');
    const remainingMs = () => this.policy.deadline - performance.now();
    const phaseLimits = this.timing.phases;
    const feasibility = () => {
      const resources = { remainingCalls: this.policy.totalModelCalls - this.calls, remainingMs: remainingMs(),
        requests: this.requests, dispatches: this.dispatches, maxTasks: this.policy.maxTasks, aborted: Boolean(context.signal?.aborted) };
      return { ...resources, ownerWorkRounds: Math.min(this.ownerRounds, 3), ...helpFeasibility(this.timing, resources) };
    };
    const canDispatch = () => !context.signal?.aborted && this.dispatches < Math.min(11, this.policy.maxTasks - 1)
      && this.calls < this.policy.totalModelCalls - 2 && remainingMs() > phaseLimits.final.wallMs + 5;
    const event = (type: string, data: Record<string, unknown>, actor = owner) => context.emit(`member.bounty.v2.${type}`, data, { agentId: actor, taskId: root.id });
    const execute = async (phase: Phase, actor: string, instruction: string): Promise<TaskResult | undefined> => {
      const final = phase === 'final';
      if (!final && !canDispatch()) return undefined;
      const calls = Math.max(0, Math.min(phaseLimits[phase].calls, this.policy.totalModelCalls - this.calls - (final ? 0 : 2)));
      if (!final && calls < 1) return undefined;
      const id = final ? root.id : `bounty2-${phase}-${randomUUID()}`;
      const wallMs = Math.max(1, Math.min(phaseLimits[phase].wallMs, remainingMs() - (final ? 0 : phaseLimits.final.wallMs)));
      this.phases.planned.set(id, { phase, calls, wallMs });
      this.dispatches++;
      const decisionBefore = phase === 'decision' ? feasibility() : undefined;
      const result = await context.execute({ ...root, id,
        prompt: `${root.prompt}\n\nV2 PHASE: ${phase}. ${instruction}` }, registry.get(actor));
      this.calls += result.usage.modelCalls;
      if (decisionBefore) {
        let action: string = 'protocol_error';
        try { action = parseDecision(OwnerDecisionSchema, result.answer).action; } catch { /* Diagnostic only. */ }
        const diagnostic = { sourceTaskId: id, beforeDecision: decisionBefore, afterDecision: feasibility(), action };
        this.decisionDiagnostics.push(diagnostic); event('decision_resources', diagnostic);
      }
      this.summary = JSON.stringify({ phase, status: result.status, error: result.error, summary: result.answer.slice(0, 800) });
      return result;
    };
    const check = async () => {
      const started = performance.now();
      const result = await files.check(owner, context.signal);
      this.evidence.set(result.artifactHash, { artifactHash: result.artifactHash, code: files.read(owner) });
      const timing = { phase: 'public_check', elapsedMs: performance.now() - started };
      this.serviceTimings.push(timing); event('public_checked', { ...timing, artifactHash: result.artifactHash, passed: result.passed, checks: result.checks });
      return result;
    };
    const operation = async (actor: string, name: string, params: Record<string, unknown>) => {
      this.operations++;
      const tool = this.session.tools(actor, root.id).find((tool) => tool.name === name)!;
      event('coordination_operation', { name, parameters: params }, actor);
      return tool.execute(randomUUID(), params, context.signal);
    };
    const state = (checked: Awaited<ReturnType<typeof check>>) => ({
      candidate: files.read(owner), publicExamples: files.publicCases, publicResult: { passed: checked.passed, checks: checked.checks, artifactHash: checked.artifactHash },
      lastRound: this.summary, board: this.session.ledger.board(), ownerRounds: this.ownerRounds, helpRequests: this.requests,
      availablePeers: candidates.filter((agent) => agent.id !== owner).map((agent) => ({ id: agent.id, capabilities: agent.capabilities })),
      peerOffers: this.offers,
      remainingCalls: this.policy.totalModelCalls - this.calls, remainingMs: Math.round(remainingMs()),
      helpEstimatedCalls: 9, finalReserveCalls: 2, finalReserveMs: phaseLimits.final.wallMs,
    });
    let lastHash = ''; let unchanged = 0;
    try {
      this.stopReason = 'bounded_loop';
      const initial = await check();
      if (!initial.passed && canDispatch() && this.policy.totalModelCalls - this.calls >= 13 && remainingMs() > this.timing.offerMinRemainingMs) {
        const peer = candidates.find((agent) => agent.id !== owner)!;
        const offer = await execute('offer', peer.id, `${JSON_ONLY}\nSchema: ${JSON.stringify(OfferSchema)}\nYou are an idle peer assessing the original PUBLIC input, before any help contract exists. Offer a concrete independently useful implementation or check, or decline if you have nothing useful to add. This is not an assignment or a claim. The owner may ignore your proposal. Do not promise unmeasured superiority.\nPublic source: ${files.read(owner)}\nPublic examples: ${JSON.stringify(files.publicCases)}`);
        try {
          const parsed = parseDecision(OfferSchema, offer?.answer ?? '');
          const record = { ...parsed, actor: peer.id, sourceTaskId: offer!.taskId };
          this.offers.push(record); event('peer_offer', record, peer.id);
        } catch { event('protocol_error', { phase: 'offer' }, peer.id); }
      }
      while (canDispatch()) {
        this.session.phase = 'owner';
        const checked = await check();
        const prompt = `${JSON_ONLY}\nSchema: ${JSON.stringify(OwnerDecisionSchema)}\nChoose continue, request_help, finish or stop. Help is OPTIONAL; do not post merely to exercise the mechanism. In helpAssessment explicitly compare the next self-work step with a concrete independent contribution a peer could make, and explain why that tradeoff supports your choice; 'no useful contribution' is valid. Reconsider this tradeoff after failed or bounded work rounds, rather than just restating the code plan. Public examples do not prove full correctness. Use only the original spec and public evidence; no hidden feedback exists. A request needs description.\nState: ${JSON.stringify(state(checked))}`;
        let response = await execute('decision', owner, prompt);
        if (!response) break;
        let decision;
        try { decision = parseDecision(OwnerDecisionSchema, response.answer); }
        catch {
          event('protocol_error', { phase: 'decision', error: response.error ?? 'Invalid decision JSON' });
          if (!canDispatch()) { this.stopReason = 'decision_protocol_error'; break; }
          response = await execute('decision', owner, `${prompt}\nYour previous decision was invalid. One charged correction is allowed; return only valid JSON.`);
          try { decision = parseDecision(OwnerDecisionSchema, response?.answer ?? ''); }
          catch { this.stopReason = 'decision_protocol_error'; break; }
        }
        const recorded = { ...decision, sourceTaskId: response!.taskId, publicHash: checked.artifactHash, publicPassed: checked.passed };
        this.decisions.push(recorded); event('decision', recorded);
        if (decision.action === 'finish' && checked.passed) { this.stopReason = 'owner_finished'; break; }
        if (decision.action === 'stop') { this.stopReason = 'owner_stopped'; break; }
        if (decision.action === 'finish') { event('decision_rejected', { reason: 'Public examples are not passing.' }); continue; }
        if (decision.action === 'continue') {
          if (++this.ownerRounds > 3) { this.stopReason = 'owner_round_limit'; break; }
          const before = contentHash(files.read(owner));
          await execute('owner_work', owner, `Make concrete progress in candidate.js. You have at most 4 calls and ${phaseLimits.owner_work.wallMs / 1000} seconds this round. Source and public examples are below; redundant file reads, text_stats and read_shared are unnecessary. Edit, optionally run_public, then end with a SHORT handoff. Do not delegate through prose; the next explicit decision chooses cooperation.\n${JSON.stringify(state(checked))}`);
          const after = contentHash(files.read(owner));
          unchanged = before === after && after === lastHash ? unchanged + 1 : 0; lastHash = after;
          if (unchanged >= 2) { this.stopReason = 'no_progress'; break; }
          continue;
        }
        // Do not create an unserviceable contract near the episode boundary.
        if (!feasibility().canScheduleHelp) {
          event('request_not_scheduled', { reason: 'Insufficient reserved resources or request limit reached.', ...feasibility() });
          this.stopReason = 'help_resources_unavailable'; break;
        }
        this.requests++;
        const base = files.export(owner);
        await operation(owner, 'post_bounty', { description: decision.description! });
        const contract = this.session.ledger.board().filter((row) => row.status === 'open').at(-1)!;
        this.session.phase = 'bidding';
        for (const agent of candidates.filter((agent) => agent.id !== owner)) {
          const bid = await execute('bid', agent.id, `${JSON_ONLY}\nSchema: ${JSON.stringify(BidDecisionSchema)}\nVolunteer only if you have a concrete useful plan; you may decline. Contract: ${JSON.stringify(contract)}\nPublished owner source: ${files.artifact(base.ref)}`);
          try {
            const parsed = parseDecision(BidDecisionSchema, bid?.answer ?? '');
            event('bid_decision', { ...parsed, bountyId: contract.id, sourceTaskId: bid!.taskId }, agent.id);
            if (parsed.action === 'bid') await operation(agent.id, 'bid_bounty', { bountyId: contract.id, plan: parsed.plan! });
          } catch { event('protocol_error', { phase: 'bid', bountyId: contract.id }, agent.id); }
        }
        const willing = this.session.bidders(contract.id);
        const peers = candidates.filter((agent) => agent.id !== owner).map((agent) => agent.id);
        const helper = [...peers.slice(this.roundRobin % peers.length), ...peers.slice(0, this.roundRobin % peers.length)].find((id) => willing.includes(id));
        if (!helper || !canDispatch()) {
          const row = this.session.ledger.get(contract.id); this.session.ledger.cancel(row.id, row.version, 'No eligible willing helper or no phase capacity.');
          event('unfilled', { bountyId: contract.id }); continue;
        }
        this.roundRobin++;
        this.session.assign(contract.id, helper); this.session.phase = 'solving';
        files.import(helper, base.ref);
        event('base_transferred', { bountyId: contract.id, ref: base.ref }, helper);
        await execute('solve', helper, `You accepted ${contract.id}: ${contract.description}. The exact posted owner version has been imported into your candidate.js. Repair or review it against the original spec. Use write_file, run_public and submit_bounty with bountyId=${contract.id}. No need to re-read supplied source. End briefly.\nPublished source: ${files.artifact(base.ref)}\nPublic examples: ${JSON.stringify(files.publicCases)}`);
        const verifyStarted = performance.now();
        try { await this.session.verify(contract.id, context.signal); }
        catch (error) {
          const row = this.session.ledger.get(contract.id);
          if (['open', 'claimed', 'submitted'].includes(row.status)) this.session.ledger.cancel(row.id, row.version, 'Verification could not settle safely.');
          event('verification_error', { bountyId: row.id, error: error instanceof Error ? error.message : String(error) });
        }
        this.serviceTimings.push({ phase: 'verification', elapsedMs: performance.now() - verifyStarted });
        const delivered = this.session.ledger.get(contract.id);
        if (['open', 'claimed'].includes(delivered.status)) {
          this.session.ledger.cancel(delivered.id, delivered.version, 'Worker round ended without a valid submission.');
          event('delivery_missing', { bountyId: delivered.id });
        }
        if (delivered.status === 'accepted' && delivered.submission) {
          const ref = delivered.submission.evidenceRef;
          const merge = await execute('integrate', owner, `${JSON_ONLY}\nSchema: ${JSON.stringify(IntegrationSchema)}\nChoose whether to integrate this PUBLICLY verified helper candidate. You may reject; do not assume hidden correctness. Original owner source: ${files.artifact(base.ref)}\nHelper source: ${files.artifact(ref)}\nVerifier: ${JSON.stringify(delivered.verification)}`);
          try {
            const parsed = parseDecision(IntegrationSchema, merge?.answer ?? '');
            event('integration_decision', { ...parsed, bountyId: contract.id, ref, sourceTaskId: merge!.taskId });
            if (parsed.action === 'integrate') { files.import(owner, ref); event('integrated', { bountyId: contract.id, ref }); }
          } catch { event('protocol_error', { phase: 'integrate', bountyId: contract.id }); }
        }
      }
      this.session.phase = 'final';
      event('stopped', { reason: this.stopReason, spentCalls: this.calls, dispatches: this.dispatches });
      const checked = await check();
      const final = await execute('final', owner, `Execution is ending. No file tools are available in this final phase. Do not repeat analysis or read tools. Return one short sentence describing the CURRENT submission and unresolved issues. Current candidate SHA256=${checked.artifactHash}, public checks=${checked.passed}, stop=${this.stopReason}. The actual file, not prose, will be frozen and independently scored.`);
      return [final!];
    } finally { await this.session.close(); }
  }
}
