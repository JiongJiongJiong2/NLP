import { phaseLimits, type Phase } from './v2-phases.js';

export type TimingProfile = 'current' | 'relaxed';
export interface TimingPolicy {
  profile: TimingProfile;
  phases: Record<Phase, { calls: number; wallMs: number }>;
  helpMinRemainingMs: number;
  offerMinRemainingMs: number;
  reservation: { mode: 'legacy' | 'serial-path'; verificationMarginMs: number; postHelpDecisions: number; initialDecisions: number };
}

/** Fresh, deeply frozen member-local policy; no global switching between runs. */
export function timingPolicy(profile: TimingProfile = 'current'): TimingPolicy {
  if (!['current', 'relaxed'].includes(profile)) throw new Error('Unknown v2 timing profile.');
  const phases = structuredClone(phaseLimits);
  if (profile === 'relaxed') {
    for (const phase of ['offer', 'decision', 'bid', 'integrate'] as const) phases[phase].wallMs = 30000;
    phases.owner_work.wallMs = phases.solve.wallMs = 120000;
  }
  const reservation = { mode: profile === 'current' ? 'legacy' as const : 'serial-path' as const,
    verificationMarginMs: 5000, postHelpDecisions: 2, initialDecisions: 2 };
  // Two bids + helper + integration + next decision/correction + final + verification.
  const serialHelp = 2 * phases.bid.wallMs + phases.solve.wallMs + phases.integrate.wallMs
    + reservation.postHelpDecisions * phases.decision.wallMs + phases.final.wallMs + reservation.verificationMarginMs;
  const helpMinRemainingMs = profile === 'current' ? 100000 : serialHelp;
  const offerMinRemainingMs = profile === 'current' ? 110000
    : phases.offer.wallMs + reservation.initialDecisions * phases.decision.wallMs + helpMinRemainingMs;
  for (const limit of Object.values(phases)) Object.freeze(limit);
  Object.freeze(phases); Object.freeze(reservation);
  return Object.freeze({ profile, phases, helpMinRemainingMs, offerMinRemainingMs, reservation });
}

export interface HelpResources {
  remainingCalls: number; remainingMs: number; requests: number; dispatches: number; maxTasks: number; aborted: boolean;
}

/** Same v2 guards, with only the remaining-time threshold parameterized. */
export function helpFeasibility(policy: TimingPolicy, resources: HelpResources) {
  const reasons: string[] = [];
  if (resources.aborted) reasons.push('episode_cancelled');
  if (resources.requests >= 2) reasons.push('request_limit');
  if (resources.remainingCalls < 11) reasons.push('call_reserve');
  if (resources.remainingMs < policy.helpMinRemainingMs) reasons.push('time_reserve');
  if (resources.dispatches + 4 >= Math.min(12, resources.maxTasks)) reasons.push('dispatch_capacity');
  return { canScheduleHelp: reasons.length === 0, reasons, helpMinRemainingMs: policy.helpMinRemainingMs };
}
