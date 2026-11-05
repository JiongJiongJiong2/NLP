import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import type { ArtifactReceipt, ResourceAccount } from '../../core/contracts.js';
import type { ArtifactService } from '../../services/artifacts.js';
import { contentHash } from '../../services/workspaces.js';

export const artifactIntegrationVersion = 'artifact-integration-v1';
export const ArtifactIntegrationSchema = Type.Object({
  action:Type.Union([Type.Literal('integrate'),Type.Literal('reject')]),
  candidateHash:Type.String({pattern:'^[a-f0-9]{64}$'}),
  reasonCategory:Type.Union(['accept_public_candidate','semantics','insufficient_information','prefer_current','candidate_syntax'].map(x=>Type.Literal(x))),
  reason:Type.String({minLength:1,maxLength:1200}),
},{additionalProperties:false});
export function buildIntegrationInput(service:ArtifactService, owner:string, receipt:ArtifactReceipt, originalTask:string,
  resources:ReturnType<ResourceAccount['snapshot']>, expected:{actor:string;goalId:string;baseHash:string}, signal?:AbortSignal) {
  const proposedCandidate=service.verifiedDelivery(receipt,expected,signal),state=service.state(owner);
  return {version:artifactIntegrationVersion,originalTask,
    currentOwner:{role:'current_owner_draft' as const,hash:state.draftHash,syntax:state.syntax,source:service.files.read(owner)},
    proposedCandidate:{role:'proposed_helper_delivery' as const,...proposedCandidate},resources};
}
export type IntegrationInput=ReturnType<typeof buildIntegrationInput>;
/** The mixed variant is ONLY a declared, safe diagnostic input control. Same facts/schema in both. */
export function integrationPrompt(input:IntegrationInput, layout:'bound'|'mixed'='bound') {
  const instruction=`Return ONLY strict JSON matching ${JSON.stringify(ArtifactIntegrationSchema)}. Review exactly proposedCandidate.hash. Service syntax/public facts are version-bound; public checks do not establish hidden correctness. You may reject for semantics, insufficient information or preference for the current version. No tools or extra decision call.`;
  if(layout==='mixed') { const {source,...facts}=input.proposedCandidate;
    return `${input.originalTask}\n${instruction}\nChoose integrate or reject. Helper source: ${source}\nVerified proposedCandidate: ${JSON.stringify(facts)}\nExplicit current/recovery state: ${JSON.stringify({...input.currentOwner,pending:input.currentOwner.syntax.status==='valid'?'Check and submit current version, or edit against its hash':'Repair draft syntax before check/submit',resources:input.resources})}`; }
  return `${instruction}\nIntegration input (${artifactIntegrationVersion}): ${JSON.stringify(input)}`;
}
export function parseArtifactIntegration(answer:string, input:IntegrationInput):Static<typeof ArtifactIntegrationSchema> {
  let parsed:unknown;try {parsed=JSON.parse(answer);}catch {throw new Error('INTEGRATION_JSON_INVALID');}
  if(!Value.Check(ArtifactIntegrationSchema,parsed))throw new Error('INTEGRATION_SCHEMA_INVALID');
  if(parsed.candidateHash!==input.proposedCandidate.hash)throw new Error('INTEGRATION_CANDIDATE_MISMATCH');
  if(parsed.reasonCategory==='candidate_syntax'&&input.proposedCandidate.syntax.status==='valid')throw new Error('INTEGRATION_SYNTAX_CONTRADICTION');
  return parsed;
}
