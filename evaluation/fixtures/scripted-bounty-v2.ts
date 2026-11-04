import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import type { Task } from '../../src/core/contracts.js';
import type { WorkspaceStore } from '../../src/services/workspaces.js';
import type { CodeProblem } from '../adapters/code.js';

export const developmentRepairs: Record<string, string> = {
  'dev-rational-01': `export function solve(s){try{let i=0;const t=[];while(i<s.length){if(/\\s/.test(s[i])){i++;continue}const m=s.slice(i).match(/^(\\d+(?:\\.\\d+)?|[()+*/-])/);if(!m)throw 0;t.push(m[0]);i+=m[0].length}i=0;const gcd=(a,b)=>b?gcd(b,a%b):a;const norm=(a,b)=>{if(b===0n)throw 0;if(b<0n){a=-a;b=-b}const g=gcd(a<0n?-a:a,b);return[a/g,b/g]};function atom(){if(t[i]==='+'||t[i]==='-'){const neg=t[i++]==='-';const[a,b]=atom();return[neg?-a:a,b]}if(t[i]==='('){i++;const x=expr();if(t[i++]!==')')throw 0;return x}const n=t[i++];if(!n||!/^\\d+(?:\\.\\d+)?$/.test(n))throw 0;const[a,b='']=n.split('.');return norm(BigInt(a+b),10n**BigInt(b.length))}function mul(){let[a,b]=atom();while(t[i]==='*'||t[i]==='/'){const op=t[i++],[c,d]=atom();[a,b]=op==='*'?norm(a*c,b*d):norm(a*d,b*c)}return[a,b]}function expr(){let[a,b]=mul();while(t[i]==='+'||t[i]==='-'){const op=t[i++],[c,d]=mul();[a,b]=norm(a*d+(op==='+'?c*b:-c*b),b*d)}return[a,b]}const[a,b]=expr();if(i!==t.length)throw 0;return{num:String(a),den:String(b)}}catch{return null}}`,
  'dev-patch-01': `export function solve({document,ops}){try{let doc=JSON.parse(JSON.stringify(document));const clone=x=>JSON.parse(JSON.stringify(x));const ptr=p=>{if(typeof p!=='string')throw 0;if(p==='')return[];if(p[0]!=='/')throw 0;return p.slice(1).split('/').map(x=>{if(/~(?![01])/.test(x))throw 0;return x.replace(/~1/g,'/').replace(/~0/g,'~')})};const index=(x,n,add)=>{if(add&&x==='-')return n;if(!/^(0|[1-9]\\d*)$/.test(x))throw 0;const k=Number(x);if(k>n||(!add&&k===n))throw 0;return k};const get=ks=>{let x=doc;for(const k of ks){if(!x||typeof x!=='object')throw 0;if(Array.isArray(x))x=x[index(k,x.length,false)];else{if(!Object.hasOwn(x,k))throw 0;x=x[k]}}return x};const change=(ks,op,value)=>{if(!ks.length){if(op==='remove')throw 0;doc=clone(value);return}const parent=get(ks.slice(0,-1)),k=ks.at(-1);if(!parent||typeof parent!=='object')throw 0;if(Array.isArray(parent)){const j=index(k,parent.length,op==='add');if(op==='add')parent.splice(j,0,clone(value));else if(op==='remove')parent.splice(j,1);else parent[j]=clone(value)}else{if(op!=='add'&&!Object.hasOwn(parent,k))throw 0;if(op==='remove')delete parent[k];else Object.defineProperty(parent,k,{value:clone(value),writable:true,enumerable:true,configurable:true})}};const eq=(a,b)=>{if(a===b)return true;if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;const ka=Object.keys(a),kb=Object.keys(b);return ka.length===kb.length&&ka.every(k=>Object.hasOwn(b,k)&&eq(a[k],b[k]))};for(const o of ops){const ks=ptr(o.path);if(['add','replace','test'].includes(o.op)&&!Object.hasOwn(o,'value'))throw 0;if(o.op==='test'){if(!eq(get(ks),o.value))throw 0}else if(o.op==='copy'||o.op==='move'){const from=ptr(o.from),v=clone(get(from));if(o.op==='move'){if(from.length<ks.length&&from.every((x,i)=>x===ks[i]))throw 0;if(from.length===ks.length&&from.every((x,i)=>x===ks[i]))continue;change(from,'remove')}change(ks,'add',v)}else if(['add','remove','replace'].includes(o.op))change(ks,o.op,o.value);else throw 0}return{ok:true,value:doc}}catch{return{ok:false}}}`,
};

/** Scripted fixture decisions are explicit and never used for a live provider. */
export function scriptedV2(problem: CodeProblem, task: Task, files: WorkspaceStore, scenario: string): StreamFn {
  const phase = task.id.startsWith('bounty2-') ? task.id.split('-')[1]! : 'final';
  let index = 0;
  return (model) => {
    const stream = createAssistantMessageEventStream();
    let text = ''; let tool: { name: string; arguments: Record<string, unknown> } | undefined;
    if (phase === 'offer') text = JSON.stringify(scenario === 'decline' ? { action: 'decline', reason: 'No useful independent plan' } : { action: 'offer', reason: 'Can independently implement the missing logic', plan: 'Supply a tested candidate under the original public specification' });
    else if (phase === 'decision') {
      const repaired = files.read('A') !== problem.seed || problem.id === 'dev-window-01';
      text = scenario === 'malformed' ? 'invalid' : JSON.stringify(scenario === 'loop' ? { action: 'continue', reason: 'More work' }
        : repaired ? { action: 'finish', reason: 'Publicly checked candidate is ready' }
          : scenario === 'no-help' ? { action: 'stop', reason: 'No useful progress; stopping without help' }
            : { action: 'request_help', reason: 'Need independent implementation', description: 'Repair this exact published source under the original public specification' });
    } else if (phase === 'bid') text = JSON.stringify(scenario === 'decline' ? { action: 'decline', reason: 'No useful plan' } : { action: 'bid', reason: 'Can implement the missing logic', plan: 'Repair and test the original public examples' });
    else if (phase === 'integrate') text = JSON.stringify({ action: scenario === 'reject' ? 'reject' : 'integrate', reason: 'Reviewed the public candidate' });
    else if (phase === 'solve') {
      const actions = [
        { name: 'write_file', arguments: { name: 'candidate.js', text: scenario === 'invalid-help' ? 'export function solve(){return null}' : developmentRepairs[problem.id]! } },
        { name: 'run_public', arguments: {} }, { name: 'submit_bounty', arguments: { bountyId: 'solve-1' } },
      ];
      tool = actions[index++]; text = 'Fixture delivery complete';
    } else text = 'Scripted fixture round ended';
    if (phase === 'decision' && scenario !== 'malformed') text = JSON.stringify({ ...JSON.parse(text), helpAssessment: 'Scripted fixture explicitly evaluates a peer contribution; this is not a live model decision.' });
    const output: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), content: tool ? [{ type: 'toolCall', id: `v2-${index}`, ...tool }] : [{ type: 'text', text }],
      stopReason: tool ? 'toolUse' : 'stop', usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    stream.push({ type: 'start', partial: output }); stream.push({ type: 'done', reason: tool ? 'toolUse' : 'stop', message: output }); stream.end();
    return stream;
  };
}
