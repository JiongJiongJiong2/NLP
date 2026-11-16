/** Descriptive amortization only, no claim of causal or population transfer benefit. */
interface Row{status?:string;persistedElapsedMs?:number;logicalCalls?:number;tokenUsage:string;knownTokenTotals:{totalTokens:number}|null;memoryCondition?:string;rootPass:boolean}
export function memoryAmortization(history:Row[],transfer:Row[]){
 const warm=transfer.filter(r=>r.memoryCondition==='warm'),cold=transfer.filter(r=>r.memoryCondition==='cold');
 const total=(rows:Row[],key:'persistedElapsedMs'|'logicalCalls')=>rows.every(r=>r[key]!==undefined)?rows.reduce((s,r)=>s+r[key]!,0):null;
 const tokens=(rows:Row[])=>rows.every(r=>r.tokenUsage==='complete'&&r.knownTokenTotals!==null)?rows.reduce((s,r)=>s+r.knownTokenTotals!.totalTokens,0):null;
 const estimate=(h:number|null,w:number|null,c:number|null)=>{const saving=w!==null&&c!==null&&warm.length&&cold.length?c/cold.length-w/warm.length:null;return{historyCost:h,warmTotal:w,coldTotal:c,meanSavingPerTransferRoot:saving,breakEvenTransferRoots:h!==null&&saving!==null&&saving>0?Math.ceil(h/saving):null};};
 return{historyRoots:history.length,warmRoots:warm.length,coldRoots:cold.length,qualityDifference:transfer.every(r=>r.status==='submitted'||r.status==='failed')?warm.filter(r=>r.rootPass).length-cold.filter(r=>r.rootPass).length:null,
  elapsedMs:estimate(total(history,'persistedElapsedMs'),total(warm,'persistedElapsedMs'),total(cold,'persistedElapsedMs')),calls:estimate(total(history,'logicalCalls'),total(warm,'logicalCalls'),total(cold,'logicalCalls')),tokens:estimate(tokens(history),tokens(warm),tokens(cold)),
  limitation:'Descriptive fixed-set cost division; no extrapolated benefit when saving<=0, missing data or synthetic tokens. Break-even does not establish quality noninferiority; small paired uncertainty remains primary.'};
}
