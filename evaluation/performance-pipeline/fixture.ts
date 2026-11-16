import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
import { CorpusStore } from '../../src/strategies/bounty/text-evidence/corpus.js';
import { digest } from '../../src/strategies/bounty/text-evidence/contracts.js';
import type { EvidenceTask } from '../../src/strategies/bounty/performance-pipeline/contracts.js';
export const fixtureText = 'Local synthetic plumbing fixture. Version B requires encryption. Version A is obsolete. This is not a real policy or model performance benchmark.';
export function fixtureCorpus() {
  return new CorpusStore({ version: 'text-evidence-corpus-v1', id: 'pipeline-fixture', documents: [{ id: 'policy', sourceId: 'synthetic', title: 'Local synthetic version policy',
    url: 'https://example.invalid/local-fixture', publisher: 'local test fixture', publishedAt: null, retrievedAt: '2026-11-11', licenseOrUseBasis: 'Original synthetic test text',
    textSha256: digest(fixtureText), passages: [{ id: 'p1', text: fixtureText, textSha256: digest(fixtureText) }] }] });
}
export function fixtureTask(structure: EvidenceTask['structure']): EvidenceTask {
  return { id: `offline-${structure}`, family: 'synthetic-only', structure, prompt: 'Evaluate the required encryption in version B and applicable version. Synthetic engineering test.',
    targets: Array.from({ length: structure === 'easy' ? 1 : structure === 'wide' ? 4 : 2 }, (_, i) => ({ id: `t${i + 1}`, question: `Check encryption condition ${i + 1} in version B.` })),
    decisionRules: 'Version B takes priority over obsolete A. All target conditions in this synthetic fixture are the same requirement.' };
}
/** Scripted model responses exercise real Pi tools; never use as capability evidence. */
export const scriptedPipelineStream: PiRuntimeOptions['createMockStream'] = (_actor, task) => {
  let call = 0;
  const input = JSON.parse(task.prompt), source = { docId: 'policy', passageId: 'p1', passageSha256: digest(fixtureText) };
  const claims = (targets: string[]) => targets.map(targetId => ({ targetId, verdict: 'supported', explanation: 'Synthetic fixture requires encryption in B.', findings: Object.fromEntries((input.task.targets.find((t:any)=>t.id===targetId)?.requiredFields ?? []).map((key:string)=>[key,key==='version'?'B':key==='encryption'?'required':'fixture_value'])), citations: [source] }));
  return (model, context) => {
    call++;
    const tool = (name: string, args: Record<string, unknown>) => [{ type: 'toolCall' as const, id: `${task.id}-${call}`, name, arguments: args }];
    let content: AssistantMessage['content'], stopReason: AssistantMessage['stopReason'] = 'stop';
    if (input.phase === 'triage') content = [{ type: 'text', text: JSON.stringify({ repair: false, actor: 'owner', targetIds: [], instruction: 'No blocking fixture issues.' }) }];
    else if (input.phase === 'plan') {
      const targets = input.task.targets.map((t: any) => t.id);
      const nodes = [{ id: 'research', actor: 'researcher', targetIds: targets, instruction: 'Research required encryption.', dependsOn: [], estimate: 2 },
        { id: 'verify', actor: 'verifier', targetIds: targets, instruction: 'Verify version applicability.', dependsOn: (input.task.id === 'offline-dependent'||input.task.id.startsWith('fixture-')&&input.task.id.endsWith('-dependent')) ? ['research'] : [], estimate: 1 }];
      content = [{ type: 'text', text: JSON.stringify(input.assignment.fixedPlanning ? {targetIds: targets, scopeNote: 'Check version B and encryption conditions.'} : { nodes }) }];
    } else if (call === 1) {
      content = tool('read_many', { references: [{ docId: 'policy', passageId: 'p1' }] }); stopReason = 'toolUse';
    } else if (input.phase === 'work' && call === 2) {
      content = tool('publish_packet', { claims: claims(input.assignment.targetIds), unresolved: [] }); stopReason = 'toolUse';
    } else if (input.phase === 'work') content = [{ type: 'text', text: 'Published assigned synthetic evidence packet.' }];
    else if (input.task.deliveryFormat === 'structured-memo-v1' && call === 2) {
      const core = claims(input.task.targets.map((t: any) => t.id)).map(({explanation:_explanation,...claim}) => ({ ...claim, findings: Object.fromEntries((input.task.targets.find((t:any)=>t.id===claim.targetId).requiredFields ?? []).map((key:string)=>[key,key==='version'?'B':key==='encryption'?'required':'fixture_value'])) }));
      content = tool('prepare_final', { taskId: input.task.id, claims: core }); stopReason='toolUse';
    }
    else if (input.task.deliveryFormat === 'structured-memo-v1') {
      const prepared = context.messages.filter((m: any)=>m.role==='toolResult'&&m.toolName==='prepare_final').at(-1);
      const block = prepared?.role === 'toolResult' ? prepared.content.find(b=>b.type==='text') : undefined;
      const text = block?.type === 'text' ? block.text : '{}';
      content = [{type:'text',text}];
    }
    else content = [{ type: 'text', text: JSON.stringify({ taskId: input.task.id, claims: claims(input.task.targets.map((t: any) => t.id)), markdown: '# Synthetic offline result\n\nVersion B requires encryption. Source: policy/p1. Plumbing only.' }) }];
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, content, stopReason, timestamp: Date.now(),
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream(); stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: stopReason as 'stop' | 'toolUse', message }); stream.end(); return stream;
  };
};

/** Public echo and intentionally invalid S are scripted controller test cases, never measured capability. */
export const scriptedProbeStream:PiRuntimeOptions['createMockStream']=(_actor,task)=>(model)=>{
 const stream=createAssistantMessageEventStream();const payload=JSON.parse(task.prompt.split('\n').at(-1)!);
 const message:AssistantMessage={role:'assistant',content:[{type:'text',text:JSON.stringify(payload)}],api:model.api,provider:model.provider,model:model.id,stopReason:'stop',timestamp:Date.now(),usage:{input:1,output:1,totalTokens:2,cacheRead:0,cacheWrite:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
 setTimeout(()=>{stream.push({type:'done',reason:'stop',message});stream.end();},20);return stream;
};
export const scriptedInvalidRootStream:PiRuntimeOptions['createMockStream']=(_actor,_task)=>(model)=>{
 const stream=createAssistantMessageEventStream();const message:AssistantMessage={role:'assistant',content:[{type:'text',text:'INTENTIONALLY INVALID SCRIPTED BASELINE FIXTURE; NOT A REAL MODEL RESULT'}],api:model.api,provider:model.provider,model:model.id,stopReason:'stop',timestamp:Date.now(),usage:{input:1,output:1,totalTokens:2,cacheRead:0,cacheWrite:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};stream.push({type:'done',reason:'stop',message});stream.end();return stream;
};

/** Deliberate synthetic collaboration overhead makes the negative controller branch deterministic. */
export const scriptedDelayedPipelineStream:PiRuntimeOptions['createMockStream']=(actor,task)=>{
 const original=scriptedPipelineStream!(actor,task),input=JSON.parse(task.prompt);if(input.assignment?.method==='S')return original;
 return(model,context,options)=>{const output=createAssistantMessageEventStream();setTimeout(()=>{void(async()=>{for await(const event of await original(model,context,options))output.push(event);output.end();})();},5);return output;};
};
