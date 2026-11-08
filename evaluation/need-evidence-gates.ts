export type GradeV2={taskId:string;family:string;rootPass:boolean;elapsedMs:number;usage:{logicalCalls:number};targets:{targetId:string;pass:boolean}[]};
export type ContributionV2={taskId:string;targetId:string;category:'new_necessary_fact'|'correct_reinterpretation'|'redundant'|'wrong'|'unverified';
 verified:boolean;sourceChain:string[];beforeState:string;ownerUse:string;priorVisibilityAudit:string;reviewer:string};
export function decideDevelopmentV2(points:readonly {taskId:string;family:string;eligible:boolean;C?:GradeV2;V?:GradeV2}[],contributions:readonly ContributionV2[],batchIntegrity:boolean){
 const selected=points.filter(p=>p.eligible).slice(0,4),complete=selected.length===4&&selected.every(p=>p.C&&p.V&&Number.isFinite(p.C.elapsedMs)&&Number.isFinite(p.V.elapsedMs)&&p.C.usage&&p.V.usage);
 const total=(method:'C'|'V',field:'rootPass'|'elapsedMs'|'logicalCalls')=>selected.reduce((n,p)=>n+(field==='logicalCalls'?(p[method]?.usage?.logicalCalls??Infinity):field==='rootPass'?Number(p[method]?.rootPass??false):(p[method]?.elapsedMs??Infinity)),0);
 const c=total('C','rootPass'),v=total('V','rootPass');
 const valid=contributions.filter(x=>{
  const p=selected.find(p=>p.taskId===x.taskId);
  return x.verified&&['new_necessary_fact','correct_reinterpretation'].includes(x.category)&&x.sourceChain.length>0&&x.beforeState&&x.ownerUse&&x.priorVisibilityAudit&&x.reviewer&&
   p?.C?.targets.find(t=>t.targetId===x.targetId)?.pass===false&&p?.V?.targets.find(t=>t.targetId===x.targetId)?.pass===true;
 });
 const contributionFamilies=new Set(valid.map(x=>selected.find(p=>p.taskId===x.taskId)!.family));
 const gates={integrity:batchIntegrity,complete,families:new Set(selected.map(p=>p.family)).size>=2,rootNonLoss:v>=c,contributions:contributionFamilies.size>=2};
 let strongest:'C'|'V'='C';
 if(v>c||v===c&&(total('V','elapsedMs')<total('C','elapsedMs')||total('V','elapsedMs')===total('C','elapsedMs')&&total('V','logicalCalls')<total('C','logicalCalls')))strongest='V';
 const passes=Object.values(gates).every(Boolean);
 return {gates,selected:selected.map(p=>p.taskId),validContributions:valid,strongest,
  decision:!passes?'STOP_D':strongest==='V'?'STOP_EQUIVALENT_SINGLE_AGENT_WORKFLOW':'ELIGIBLE_E_VS_C',
  attribution:'V merges same-model R/H. No helper-identity advantage is estimated. Even a useful workflow is single-agent implementable.'};
}
