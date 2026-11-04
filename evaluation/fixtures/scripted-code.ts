import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import type { Task } from '../../src/core/contracts.js';
import type { WorkspaceStore } from '../../src/services/workspaces.js';
import type { CodeProblem } from '../adapters/code.js';

/** Known reference repairs for TOOL PLUMBING only; never model capability data. */
export const referenceRepairs: Record<string, string> = {
  'code-dedup-01': 'export function solve(lines) { return [...new Set(lines)]; }',
  'code-days-01': 'export function solve(rows) { const users=new Map(); for(const r of rows){if(!users.has(r.user))users.set(r.user,new Set());users.get(r.user).add(r.date);} return Object.fromEntries([...users].map(([u,days])=>[u,days.size])); }',
  'code-intervals-01': 'export function solve(xs) { const out=[]; for(const x of [...xs].sort((a,b)=>a[0]-b[0])) { const last=out.at(-1); if(last && x[0]<last[1])last[1]=Math.max(last[1],x[1]);else out.push([...x]);}return out; }',
  'code-csv-01': 'export function solve(line) { const out=[];let field="",quoted=false;for(let i=0;i<line.length;i++){const c=line[i];if(c===String.fromCharCode(34)){if(quoted && line[i+1]===c){field+=c;i++;}else quoted=!quoted;}else if(c===","&&!quoted){out.push(field);field="";}else field+=c;}out.push(field);return out; }',
  'code-topo-01': 'export function solve(jobs) { const done=new Set(),out=[];while(out.length<jobs.length){const next=jobs.filter(j=>!done.has(j.name)&&j.deps.every(x=>done.has(x))).map(j=>j.name).sort()[0];if(next===undefined)return null;done.add(next);out.push(next);}return out; }',
};

export function scriptedCodeStream(problem: CodeProblem, task: Task, store: WorkspaceStore, method: string, repairSource = referenceRepairs[problem.id]): StreamFn {
  type Action = { name: string; args: () => Record<string, unknown> };
  const action = (name: string, args: Record<string, unknown> = {}): Action => ({ name, args: () => args });
  const read = action('read_file', { name: 'candidate.js' });
  const check = action('run_public');
  const publish = action('export_artifact');
  const repair = action('write_file', { name: 'candidate.js', text: repairSource! });
  const incoming: Action = { name: 'import_artifact', args: () => ({ ref: store.list().at(-1)?.ref ?? 'sha256:unavailable' }) };
  let actions: Action[];
  if (task.id.includes('-plan-')) actions = [read, check];
  else if (task.id.includes('-implement-')) actions = [read, repair, check, publish];
  else if (task.id.includes('-review-')) actions = [action('list_artifacts'), incoming, check, publish];
  else if (task.id.startsWith('bounty-owner-')) actions = [read, check, action('post_bounty', { description: 'Public examples fail. Please repair candidate.js and verify the original specification.' })];
  else if (task.id.startsWith('bounty-bid-')) actions = [action('read_board'), action('bid_bounty', { bountyId: 'solve-1', plan: 'Repair the implementation and run the public examples.' })];
  else if (task.id.startsWith('bounty-solve-')) actions = [read, repair, check, action('submit_bounty', { bountyId: 'solve-1' })];
  else if (method === 'single') actions = [read, repair, check, publish];
  else if (method === 'fixed') actions = [action('list_artifacts'), incoming, check, publish];
  else actions = [check, publish];
  let step = 0;
  return (model) => {
    const stream = createAssistantMessageEventStream();
    const selected = actions[step++];
    const message: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(),
      content: selected ? [{ type: 'toolCall', id: `fixture-${step}`, name: selected.name, arguments: selected.args() }]
        : [{ type: 'text', text: 'SCRIPTED TOOL FIXTURE: work round ended; published artifacts are candidates, not correctness claims.' }],
      stopReason: selected ? 'toolUse' : 'stop',
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    stream.push({ type: 'start', partial: message });
    stream.push({ type: 'done', reason: selected ? 'toolUse' : 'stop', message });
    stream.end();
    return stream;
  };
}
