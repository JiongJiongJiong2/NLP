import { createHash } from 'node:crypto';
import type { AgentToolReceipt } from './runtime.js';

/** Receipt IDs and timestamps are provenance, never evidence of novelty. */
export function novelWorkProgress(receipts: readonly AgentToolReceipt[], taskId: string, agentId: string, stageId: string, orderId: string): string[] {
  const seen = new Set<string>();
  const useful = new Set(['sandbox_write','publish_artifacts','sandbox_exec','browser_run','fetch_source','search_web','acceptance_checklist']);
  const stable = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(stable);
    if (!value || typeof value !== 'object') return value;
    if ('details' in value) return stable((value as {details:unknown}).details);
    if ('type' in value && (value as {type:unknown}).type==='text' && 'text' in value) { try { return stable(JSON.parse((value as {text:string}).text)); } catch { return value; } }
    return Object.fromEntries(Object.entries(value).filter(([key]) => !['id','receiptId','toolCallId','observedAt','timestamp','durationMs','elapsedMs','publicationId','publishedAt','version','serviceId','brokerId','evidenceFile','evidencePath','requestId','sourceId','screenshotPath'].includes(key)).sort(([a],[b])=>a.localeCompare(b)).map(([key,item])=>[key,stable(item)]));
  };
  const found: string[] = [];
  let checklistRemaining: number | undefined;
  for (const receipt of receipts) {
    if(receipt.agentId!==agentId || receipt.stageId!==stageId || receipt.orderId!==orderId || receipt.mode!=='work' || !useful.has(receipt.toolName)) continue;
    if(receipt.result===undefined && !receipt.error) continue;
    if(receipt.toolName==='acceptance_checklist') {
      const details=(receipt.result as {details?:{remaining?:unknown[];invalid?:unknown[]}}|undefined)?.details;
      if(!details || !Array.isArray(details.remaining) || details.invalid?.length) continue;
      const advances=checklistRemaining===undefined ? Array.isArray((receipt.arguments as {checks?:unknown[]}).checks) && (receipt.arguments as {checks:unknown[]}).checks.length>0 : details.remaining.length<checklistRemaining;
      checklistRemaining=Math.min(checklistRemaining??Infinity,details.remaining.length);
      if(advances && receipt.taskId===taskId) found.push(receipt.id);
      continue;
    }
    const args=receipt.arguments as {path?:string;content?:string;paths?:string[]};
    if(receipt.toolName==='sandbox_write') {
      if(receipt.error || typeof args.content!=='string') continue;
      const hash=createHash('sha256').update(args.content).digest('hex');
      if(receipt.privateFilesBefore?.some(file=>file.path===args.path && file.sha256===hash)) continue;
    }
    // Executions that observe failures are useful; unchanged repeated failures are not.
    const signature=JSON.stringify(stable(receipt.toolName==='sandbox_write' ? {tool:receipt.toolName,path:args.path,sha256:createHash('sha256').update(args.content!).digest('hex')} : {tool:receipt.toolName,arguments:receipt.arguments,result:receipt.result,error:receipt.error}));
    if(!seen.has(signature) && receipt.taskId===taskId) found.push(receipt.id);
    seen.add(signature);
  }
  return found;
}
