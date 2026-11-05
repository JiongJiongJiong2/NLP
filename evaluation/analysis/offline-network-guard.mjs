// Offline verification only: the shared Pi transport uses fetch. No credentials are logged.
import { appendFileSync } from 'node:fs';
const original=globalThis.fetch;
const log=process.env.NLP_OFFLINE_NETWORK_LOG;
globalThis.fetch=async(input,init)=>{
 const url=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 const allowed=['127.0.0.1','localhost','[::1]'].includes(url.hostname);
 if(log)appendFileSync(log,JSON.stringify({pid:process.pid,origin:url.origin,allowed})+'\n');
 if(!allowed)throw new Error('OFFLINE_GUARD_EXTERNAL_REQUEST_BLOCKED');
 return original(input,init);
};
