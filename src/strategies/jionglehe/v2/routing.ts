import type { ArtifactFile } from '../../../scenarios/workspace.js';

export interface CooperationObservation {
  stageId: string;
  orderId: string;
  owner: string;
  helper: string;
  topic: string;
  outcome: 'useful' | 'unhelpful';
  evidence: ArtifactFile[];
  assessment: 'peer-assessed';
  independentQuality: 'pending';
}

function nonempty(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) {
    throw new Error(`${label} must be nonempty text of at most 500 characters`);
  }
}

function validateFile(file: ArtifactFile): void {
  if (!file || typeof file !== 'object' || Array.isArray(file) ||
      Object.keys(file).some(key => !['path', 'bytes', 'sha256'].includes(key)) ||
      typeof file.path !== 'string' || !file.path || /[\\:\0<>"|?*]/u.test(file.path) ||
      !Number.isSafeInteger(file.bytes) || file.bytes < 0 ||
      typeof file.sha256 !== 'string' || !/^[a-f0-9]{64}$/u.test(file.sha256)) {
    throw new Error('Evidence must contain canonical artifact file records');
  }
  for (const segment of file.path.split('/')) {
    const lower = segment.toLowerCase();
    if (!segment || segment === '.' || segment === '..' || /[. ]$/u.test(segment) ||
        lower === '.env' || lower.startsWith('.env.') ||
        ['.git', 'node_modules', '.ssh', '.aws', 'credentials', 'credentials.json', 'id_rsa', 'id_ed25519'].includes(lower) ||
        /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(segment)) {
      throw new Error('Evidence paths must be canonical portable workspace paths');
    }
  }
}

function copyEvidence(evidence: readonly ArtifactFile[]): ArtifactFile[] {
  return evidence.map(file => ({ path: file.path, bytes: file.bytes, sha256: file.sha256 }));
}

function copyObservation(observation: CooperationObservation): CooperationObservation {
  return {
    stageId: observation.stageId, orderId: observation.orderId,
    owner: observation.owner, helper: observation.helper, topic: observation.topic,
    outcome: observation.outcome, evidence: copyEvidence(observation.evidence),
    assessment: observation.assessment, independentQuality: observation.independentQuality,
  };
}

/** Bounded lexical matching, including individual Han characters, without a model call. */
function topicWords(topic: string): Set<string> {
  return new Set(topic.toLowerCase().replace(/([\p{Script=Han}])/gu, ' $1 ')
    .split(/[^\p{L}\p{N}_]+/u).filter(Boolean).slice(0, 128));
}

/** Local peer assessments guide routing; they do not establish independent task quality. */
export class CooperationRouter {
  private readonly agentIds: string[];
  private readonly observations: CooperationObservation[] = [];
  private readonly observationIds = new Set<string>();

  constructor(agentIds: readonly string[], private readonly enabled = true) {
    if (!Array.isArray(agentIds) || typeof enabled !== 'boolean') throw new Error('Invalid routing configuration');
    for (const agentId of agentIds) nonempty(agentId, 'Agent ID');
    if (new Set(agentIds).size !== agentIds.length) throw new Error('Agent IDs must be unique');
    this.agentIds = [...agentIds];
  }

  record(observation: CooperationObservation): void {
    if (!observation || typeof observation !== 'object' || Array.isArray(observation)) {
      throw new Error('Cooperation observation must be an object');
    }
    nonempty(observation.stageId, 'Stage ID');
    nonempty(observation.orderId, 'Order ID');
    nonempty(observation.topic, 'Topic');
    if (!this.agentIds.includes(observation.owner) || !this.agentIds.includes(observation.helper) ||
        observation.owner === observation.helper) throw new Error('Owner and helper must be distinct known agents');
    if (observation.outcome !== 'useful' && observation.outcome !== 'unhelpful') throw new Error('Invalid cooperation outcome');
    if (observation.assessment !== 'peer-assessed' || observation.independentQuality !== 'pending') {
      throw new Error('Cooperation assessments must remain peer-assessed with independent quality pending');
    }
    if (!Array.isArray(observation.evidence) || observation.evidence.length === 0) throw new Error('Evidence is required');
    observation.evidence.forEach(validateFile);
    if (new Set(observation.evidence.map(file => file.path)).size !== observation.evidence.length) {
      throw new Error('Evidence paths must be unique');
    }
    const id = JSON.stringify([observation.stageId, observation.orderId, observation.owner, observation.helper]);
    if (this.observationIds.has(id)) throw new Error('Duplicate cooperation observation');
    this.observations.push(copyObservation(observation));
    this.observationIds.add(id);
  }

  recommend(owner: string, topic: string, isCurrent: (evidence: readonly ArtifactFile[]) => boolean):
    { agentId: string; reason: string; samples: number; score: number }[] {
    if (!this.agentIds.includes(owner)) throw new Error('Owner must be a known agent');
    nonempty(topic, 'Topic');
    if (typeof isCurrent !== 'function') throw new Error('Current evidence check is required');
    const words = topicWords(topic);
    const matching = this.enabled ? this.observations.filter(observation =>
      observation.owner === owner && [...topicWords(observation.topic)].some(word => words.has(word)) &&
      isCurrent(copyEvidence(observation.evidence))) : [];
    return this.agentIds.filter(agentId => agentId !== owner).map(agentId => {
      const observations = matching.filter(observation => observation.helper === agentId);
      const useful = observations.filter(observation => observation.outcome === 'useful').length;
      const samples = observations.length;
      return {
        agentId, samples, score: (useful + 1) / (samples + 2),
        reason: !this.enabled ? 'Routing memory disabled; equal prior' : samples === 0
          ? 'No current matching peer assessments; equal prior'
          : `${useful}/${samples} matching current peer assessments useful; independent quality pending`,
      };
    }).sort((a, b) => b.score - a.score);
  }

  snapshot(): readonly CooperationObservation[] { return this.observations.map(copyObservation); }
}
