import { readFileSync,existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { loadTextTask } from './adapters/text-evidence.js';
import { sha256 } from './io.js';
import { canonical } from '../src/strategies/bounty/text-evidence/contracts.js';
export const dataRootV2='evaluation/data/need-evidence-v2';
export const goldPathV2='evaluation/scorers/need-evidence-gold-v2.json';
const read=(p:string)=>JSON.parse(readFileSync(p,'utf8'));
export function auditDataV2(){
 if(existsSync(`${dataRootV2}/freeze.json`)){
  const freeze=read(`${dataRootV2}/freeze.json`);
  if(freeze.version!=='need-evidence-data-freeze-v2')throw new Error('V2_DATA_FREEZE_VERSION');
  for(const [path,hash] of Object.entries(freeze.files))if(sha256(readFileSync(path))!==hash)throw new Error('V2_DATA_FREEZE_DRIFT');
 }
 const data=read(`${dataRootV2}/dataset.json`),registry=read(`${dataRootV2}/sources.json`),locations=read(`${dataRootV2}/passage-locations-private.json`),gold=read(goldPathV2);
 if(data.version!=='need-evidence-dataset-v2'||gold.version!=='need-evidence-gold-v2')throw new Error('V2_DATA_VERSION');
 const old=read('evaluation/data/text-evidence-v1/dataset.json');
 const priorSources=new Set([...old.dev,...old.heldout].flatMap((e:any)=>e.sourceIds));
 const identities:Record<string,string>={};
 for(const source of registry.sources){
  const path=resolve(source.path),bytes=readFileSync(path);
  if(priorSources.has(source.id)||identities[source.id]||sha256(bytes)!==source.sha256||bytes.length!==source.bytes)throw new Error('V2_SOURCE_IDENTITY_OR_REUSE');
  identities[source.id]=source.sha256;
 }
 if(Object.keys(identities).length!==20||new Set(Object.values(identities)).size!==20)throw new Error('V2_SOURCE_DUPLICATE');
 const families=new Map<string,string>(),tasks=new Set<string>(),sourceSplits=new Map<string,string>();
 const rows:any[]=[];const located=new Set<string>();
 for(const [split,count,familyCount] of [['D',8,4],['E',12,6]] as const){
  if(data[split].length!==count||new Set(data[split].map((e:any)=>e.family)).size!==familyCount)throw new Error('V2_SPLIT_COUNT');
  for(const kind of ['routine','bridge','conflict','insufficient_or_sequence'])if(data[split].filter((e:any)=>e.type===kind).length!==count/4)throw new Error('V2_TYPE_BALANCE');
  if(!data[split].some((e:any)=>Object.values(gold.tasks[e.taskId]).some((t:any)=>t.label==='insufficient')))throw new Error('V2_SPLIT_INSUFFICIENT_MISSING');
  for(const e of data[split]){
   const loaded=loadTextTask(e.taskPath,e.corpusPath),{task,corpus}=loaded;
   if(task.id!==e.taskId||task.family!==e.family||task.split!==(split==='D'?'dev':'test')||tasks.has(task.id)||families.has(e.family)&&families.get(e.family)!==split)throw new Error('V2_TASK_OR_FAMILY_SPLIT');
   tasks.add(task.id);families.set(e.family,split);
   const publicCorpus=corpus.snapshot(),sourceIds=publicCorpus.documents.map(d=>d.sourceId);
   if(canonical(sourceIds)!==canonical(e.sourceIds)||sourceIds.some(id=>sourceSplits.has(id)&&sourceSplits.get(id)!==split))throw new Error('V2_SOURCE_SPLIT');
   for(const doc of publicCorpus.documents){
    sourceSplits.set(doc.sourceId,split);
    const source=registry.sources.find((s:any)=>s.id===doc.sourceId&&s.family===e.family&&s.split===split);if(!source)throw new Error('V2_LINEAGE');
    const bytes=readFileSync(source.path),raw=bytes.toString('utf8');
    for(const p of doc.passages){
     const id=`${doc.id}/${p.id}`,loc=locations.locations.find((l:any)=>l.docId===doc.id&&l.passageId===p.id);
     if(!loc||loc.sourceSha256!==source.sha256||loc.textSha256!==p.textSha256||bytes.subarray(loc.startByte,loc.endByte).toString('utf8')!==p.text||raw.slice(loc.startUtf16,loc.endUtf16)!==p.text)throw new Error('V2_EXACT_SOURCE_SPAN');
     located.add(id);
    }
   }
   const expected=gold.tasks[task.id];
   if(!expected||canonical(Object.keys(expected).sort())!==canonical(task.targets.map(t=>t.id).sort()))throw new Error('V2_GOLD_TARGETS');
   for(const [id,g] of Object.entries(expected) as [string,any][]){
    if(!['supported','refuted','insufficient'].includes(g.label)||!g.necessaryFacts||!g.bundles.length||g.bundles.some((b:string[])=>g.label!=='insufficient'&&!b.length))throw new Error('V2_GOLD_BUNDLE');
    for(const ref of g.bundles.flat()){const [docId,passageId]=ref.split('/');corpus.read({docId,passageId});}
   }
   rows.push({split,taskId:task.id,family:task.family,type:e.type,targets:task.targets.length,taskSha256:sha256(readFileSync(e.taskPath)),corpusFileSha256:sha256(readFileSync(e.corpusPath)),corpusSha256:corpus.sha256});
  }
 }
 if(located.size!==60||locations.locations.length!==60||Object.keys(gold.tasks).length!==tasks.size)throw new Error('V2_UNUSED_OR_MISSING_DATA');
 return {version:'need-evidence-data-audit-v2',rows,sources:identities,targets:rows.reduce((n,r)=>n+r.targets,0),passages:located.size,
  familySplit:true,sourceSplit:true,exactByteAndUtf16Spans:true,realModelPreRuns:0,
  semanticReview:'Implementation agent checked the selected passages against all claims before freeze; no independent human review. Free-form answers require anonymous post-seal review.',
  limits:'All sources are RFCs; author-constructed templates and six passages per task may saturate the model. Natural opportunity scarcity causes D stop; no hard-task replacement.'};
}
