import { CorpusSchema, parse, digest, corpusHash, type Corpus, type CorpusDocument, type Reference } from './contracts.js';
export const retrievalVersion='terms-nfkc-unicode-v1-page5-snippet600-read3';
export const terms=(s:string)=>[...new Set(s.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu)??[])];
export class CorpusStore {
 private readonly data:Corpus;
 readonly sha256:string;
 private readonly index=new Map<string,{doc:CorpusDocument;passage:CorpusDocument['passages'][number]}>();
 constructor(input:unknown){
  this.data=parse(CorpusSchema,input);const docs=new Set<string>();
  for(const d of this.data.documents){
   if(docs.has(d.id)||!/^https?:\/\//.test(d.url))throw new Error('CORPUS_DUPLICATE_OR_URL');docs.add(d.id);
   // Document bytes = passage texts joined with exactly two LF, in manifest order.
   if(d.textSha256!==digest(d.passages.map(p=>p.text).join('\n\n')))throw new Error('DOCUMENT_HASH_MISMATCH');
   for(const p of d.passages){const key=`${d.id}/${p.id}`;
    if(this.index.has(key)||Array.from(p.text).length>4000||p.textSha256!==digest(p.text))throw new Error('PASSAGE_HASH_LENGTH_OR_DUPLICATE');
    this.index.set(key,{doc:d,passage:p});
   }
  }
  this.sha256=corpusHash(this.data);
 }
 snapshot(){return structuredClone(this.data);}
 read(ref:{docId:string;passageId:string;passageSha256?:string}){
  const found=this.index.get(`${ref.docId}/${ref.passageId}`);if(!found)throw new Error('UNKNOWN_PASSAGE');
  if(ref.passageSha256!==undefined&&ref.passageSha256!==found.passage.textSha256)throw new Error('STALE_PASSAGE_HASH');
  const {doc:d,passage:p}=found;
  return {reference:{docId:d.id,passageId:p.id,passageSha256:p.textSha256} as Reference,text:p.text,sourceId:d.sourceId,title:d.title,url:d.url,publisher:d.publisher,publishedAt:d.publishedAt};
 }
 search(query:string,offset=0){
  const tokens=terms(query);if(!tokens.length)throw new Error('EMPTY_QUERY');
  const rows=[...this.index.values()].map(({doc:d,passage:p})=>{
   const words=terms(`${d.title} ${p.text}`);const score=tokens.filter(t=>words.includes(t)).length;
   return{reference:{docId:d.id,passageId:p.id,passageSha256:p.textSha256},sourceId:d.sourceId,title:d.title,score,
    snippet:Array.from(p.text).slice(0,600).join(''),truncated:Array.from(p.text).length>600,key:`${d.id}/${p.id}`};
  }).filter(r=>r.score>0).sort((a,b)=>b.score-a.score||(a.key<b.key?-1:a.key>b.key?1:0));
  return{version:retrievalVersion,query,offset,total:rows.length,nextOffset:offset+5<rows.length?offset+5:null,results:rows.slice(offset,offset+5)};
 }
}
