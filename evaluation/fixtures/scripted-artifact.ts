import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { PiRuntimeOptions } from '../../src/runtime/pi-runtime.js';
import { contentHash } from '../../src/services/workspaces.js';
import { developmentRepairs } from './scripted-bounty-v2.js';

/** Explicit plumbing fixture. A live provider cannot select it. */
export function artifactFixture(scenario: 'normal'|'gate-fail'|'recovery' = 'normal'): NonNullable<PiRuntimeOptions['createMockStream']> {
  let ownerDecisions = 0;
  return (agent,task) => {
    let step=0;
    const root=task.rootTaskId??task.id;
    const supplied=JSON.parse(task.prompt.split('Explicit current/recovery state: ')[1]??'{}');
    const code=developmentRepairs[root]??supplied.source;
    const integration=JSON.parse(task.prompt.split('Integration input (artifact-integration-v1): ')[1]??'null');
    const isCode=task.outputKind==='artifact';
    let decision:any={plan:'Inspect the original specification'};
    if(!isCode&&task.prompt.includes('helpAssessment')) {
      ownerDecisions++;
      decision=ownerDecisions<=4?{action:'continue',reason:'Try self work',helpAssessment:'No useful contribution yet'}:
        {action:'request_help',reason:'Need a peer after failed self work',description:'Repair original task',helpAssessment:'A fresh peer can implement'};
    }else if(!isCode&&task.prompt.includes('Voluntarily bid'))decision={action:'bid',reason:'Can implement',plan:'Write, check and submit'};
    else if(integration)decision={action:'integrate',candidateHash:integration.proposedCandidate.hash,reasonCategory:'accept_public_candidate',reason:'Reviewed the publicly checked source'};
    return (model) => {
      const stream=createAssistantMessageEventStream();let text=JSON.stringify(decision);let tool:{name:string;arguments:any}|undefined;
      if(isCode) {
        if(scenario==='gate-fail'&&model.maxTokens===8192&&root==='dev-patch-01')text='No submission';
        else if(scenario==='recovery'&&(agent.id==='A'||agent.id==='B'))text='Unable to deliver in this unit';
        else if(step===(supplied.source===code?0:1))tool={name:'run_checks',arguments:{expectedHash:contentHash(code),mode:'public'}};
        else if(step===(supplied.source===code?1:2))tool={name:'run_checks',arguments:{expectedHash:contentHash(code),mode:'custom',cases:[{input:{}}]}};
        else if(step>0)tool={name:'check_submit',arguments:{expectedHash:contentHash(code)}};
        else tool={name:'edit_file',arguments:{baseHash:supplied.draftHash,operationId:`edit-${task.id}`,mode:'replace',text:code}};
      }
      step++;
      const message:AssistantMessage={role:'assistant',api:model.api,provider:model.provider,model:model.id,timestamp:Date.now(),
        content:tool?[{type:'toolCall',id:`artifact-fixture-${step}`,...tool}]:[{type:'text',text}],stopReason:tool?'toolUse':'stop',
        usage:{input:0,output:0,cacheRead:0,cacheWrite:0,totalTokens:0,cost:{input:0,output:0,cacheRead:0,cacheWrite:0,total:0}}};
      stream.push({type:'start',partial:message});stream.push({type:'done',reason:tool?'toolUse':'stop',message});stream.end();return stream;
    };
  };
}
