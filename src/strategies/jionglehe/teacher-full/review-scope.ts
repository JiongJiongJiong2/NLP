import type { WorkOrder } from '../protocol.js';
import type { AgentToolReceipt } from './runtime.js';

function details(receipt:AgentToolReceipt):unknown {
  const result=receipt.result as {details?:unknown;content?:{text?:string}[]}|undefined;
  if(result?.details!==undefined)return result.details;
  try{return JSON.parse(result?.content?.find(item=>item.text)?.text??'null');}catch{return undefined;}
}

function hasSnapshot(receipt:AgentToolReceipt,file:{path:string;sha256:string}):boolean {
  return receipt.privateFilesBefore?.some(snapshot=>snapshot.path===file.path&&snapshot.sha256===file.sha256)===true;
}

function boundBrowserService(receipt:AgentToolReceipt,index:number,importIndex:number,
  receipts:readonly AgentToolReceipt[],file:{path:string;sha256:string},successful?:(receipt:AgentToolReceipt)=>boolean):boolean {
  if(receipt.toolName!=='browser_run')return true;
  const browser=details(receipt) as {serviceId?:unknown}|undefined;
  if(typeof browser?.serviceId!=='string')return false;
  return receipts.some((start,startIndex)=>{
    if(startIndex<=importIndex||startIndex>=index||start.toolName!=='sandbox_start_service')return false;
    if(start.agentId!==receipt.agentId||start.orderId!==receipt.orderId||start.mode!=='review'||start.error||successful&&!successful(start))return false;
    const service=details(start) as {id?:unknown}|undefined;
    return service?.id===browser.serviceId&&hasSnapshot(start,file);
  });
}

export function plausiblePeerExecution(receipt:AgentToolReceipt):boolean {
  const result=receipt.result as {details?:Record<string,unknown>;content?:{text?:string}[]}|undefined;
  let detail=result?.details;
  if(!detail)try{detail=JSON.parse(result?.content?.find(item=>item.text)?.text??'{}') as Record<string,unknown>;}catch{return false;}
  if(receipt.toolName==='browser_run')return detail?.execution==='completed'&&detail.passed===true&&typeof detail.assertions==='number'&&detail.assertions>0;
  if(receipt.toolName!=='sandbox_exec'||detail?.exitCode!==0||detail.timedOut===true)return false;
  const args=receipt.arguments as {argv?:unknown;cwd?:unknown};
  if(!Array.isArray(args.argv)||args.argv.length<2||!args.argv.every(item=>typeof item==='string'))return false;
  if(args.cwd!==undefined&&typeof args.cwd!=='string')return false;
  const [program,...parameters]=args.argv as string[];
  const executable=program!.split(/[\\/]/).at(-1)!.replace(/\.exe$/i,'');
  if(['node','python','python3','pytest','npx','vitest','jest','curl'].includes(executable))return !parameters.includes('--version');
  return executable==='npm'&&['test','run'].includes(parameters[0]!);
}

export function currentOrderInspection(input: {
  files: readonly {path:string;sha256:string;version?:number}[];
  imports: readonly {path:string;targetPath:string;sha256:string;version:number}[];
  receipts: readonly AgentToolReceipt[]; reviewer:string;orderId:string;taskIds:readonly string[]; executable:boolean;
  successful?: (receipt:AgentToolReceipt)=>boolean;
}): boolean {
  if(!input.files.length)return false;
  return input.files.every(file=>{
    const imported=input.imports.some(item=>item.path===file.path&&item.targetPath===file.path&&item.sha256===file.sha256&&(file.version===undefined||item.version===file.version));
    const importIndex=input.receipts.findIndex(receipt=>{
      if(receipt.agentId!==input.reviewer||receipt.orderId!==input.orderId||receipt.mode!=='review'||!input.taskIds.includes(receipt.taskId)||receipt.toolName!=='import_artifacts'||receipt.error||input.successful&&!input.successful(receipt))return false;
      const imports=details(receipt);
      return Array.isArray(imports)&&imports.some(item=>item.agentId===input.reviewer&&item.path===file.path&&item.targetPath===file.path&&item.sha256===file.sha256&&(file.version===undefined||item.version===file.version));
    });
    return imported&&importIndex>=0&&input.receipts.some((receipt,index)=>index>importIndex&&receipt.agentId===input.reviewer&&receipt.mode==='review'&&receipt.orderId===input.orderId&&input.taskIds.includes(receipt.taskId)&&!receipt.error&&(!input.successful||input.successful(receipt))
      &&(input.executable?['sandbox_exec','browser_run'].includes(receipt.toolName):receipt.toolName==='sandbox_read')
      &&(!input.executable||plausiblePeerExecution(receipt))
      &&boundBrowserService(receipt,index,importIndex,input.receipts,file,input.successful)
      &&(input.executable || (typeof receipt.arguments==='object' && receipt.arguments!==null && 'path' in receipt.arguments && receipt.arguments.path===file.path))
      &&hasSnapshot(receipt,file));
  });
}

/** Peer review covers one handoff; the original final tester retains end-to-end acceptance. */
export function scopedPeerReviewInstruction(order: WorkOrder): string {
  return [
    `Review ONLY current order ${order.id}: goal ${order.goal}; acceptance ${order.acceptance}.`,
    'Do not require future orders, the whole application, or global final acceptance to be completed before accepting this order. The original final tester still owns every original final requirement unchanged.',
    'Inspect the exact published candidate version named in this request. When execution is applicable, import that version into YOUR OWN sandbox and run the relevant checks through your tools. Never treat the owner sandbox or a previous import as your tested candidate.',
    'For browser acceptance, start your own service after importing the current candidate, then browse that exact service ID. Creator services and old services remain useful observations but cannot certify your imported version; alternatively execute your own current-version tests.',
    'Report concrete issues against this order to its owner with verdict revise. After repair, import the fresh published version and retest; cite the current version, tool invocation, observed result and evidence in your reason. A stale receipt or test of an earlier version cannot support acceptance.',
    'Accept is a scoped peer assessment, never validated end-to-end quality. Do not alter candidate files while reviewing.',
  ].join('\n');
}
