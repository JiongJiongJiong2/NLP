/** SSE protocol fixture, not a model. Facts are from the public synthetic policy, never private gold. */
import{createServer}from'node:http';import{digest}from'../../src/strategies/bounty/text-evidence/contracts.js';import{fixtureText}from'./fixture.js';
export async function startPipelineLoopback(o:{positive?:boolean;failure?:'auth'|'missing-usage'|'hold';onRequest?:()=>void}={}){
 let requests=0;const text=(m:any):string=>typeof m.content==='string'?m.content:(m.content??[]).filter((b:any)=>b.type==='text').map((b:any)=>b.text).join('\n');
 const server=createServer(async(req,res)=>{
  requests++;o.onRequest?.();let raw='';for await(const chunk of req)raw+=chunk;
  if(o.failure==='hold')return;if(o.failure==='auth'){res.writeHead(401);res.end('{"error":{"message":"synthetic local authentication failure"}}');return;}
  try{
   const body=JSON.parse(raw),user=text(body.messages.find((m:any)=>m.role==='user')).split('\n\nTask ID: ')[0]!,call=1+body.messages.filter((m:any)=>m.role==='assistant').length;
   let delta:any={role:'assistant'},finish='stop';
   if(user.startsWith('Return exactly'))delta.content=JSON.stringify(JSON.parse(user.split('\n').at(-1)!));
   else{
    const input=JSON.parse(user),ref={docId:'policy',passageId:'p1',passageSha256:digest(fixtureText)};
    const claims=(ids:string[])=>ids.map(targetId=>({targetId,verdict:'supported',explanation:'Public synthetic version B requires encryption.',findings:Object.fromEntries(input.task.targets.find((t:any)=>t.id===targetId).requiredFields.map((key:string)=>[key,key==='version'?'B':'required'])),citations:[ref]}));
    const tool=(name:string,args:unknown)=>{finish='tool_calls';delta.tool_calls=[{index:0,id:`local-${requests}-${call}`,type:'function',function:{name,arguments:JSON.stringify(args)}}];};
    if(o.positive&&input.phase==='final'&&input.assignment.method==='S')delta.content='INTENTIONALLY INVALID SYNTHETIC S; NO MODEL PERFORMANCE INFERENCE';
    else if(input.phase==='plan'){const ids=input.task.targets.map((t:any)=>t.id);delta.content=JSON.stringify(input.assignment.fixedPlanning?{targetIds:ids,scopeNote:'Check version B and encryption conditions.'}:{nodes:[{id:'research',actor:'researcher',targetIds:ids,instruction:'Read original synthetic policy.',dependsOn:[],estimate:1},{id:'verify',actor:'verifier',targetIds:ids,instruction:'Check applicable version.',dependsOn:input.task.id.endsWith('-dependent')?['research']:[],estimate:1}]});}
    else if(input.phase==='triage')delta.content=JSON.stringify({repair:false,actor:'owner',targetIds:[],instruction:'No blocking synthetic fixture issue.'});
    else if(call===1)tool('read_many',{references:[{docId:'policy',passageId:'p1'}]});
    else if(input.phase==='work')tool('publish_packet',{claims:claims(input.assignment.targetIds),unresolved:[]});
    else if(call===2)tool('prepare_final',{taskId:input.task.id,claims:claims(input.task.targets.map((t:any)=>t.id)).map(({explanation:_explanation,...claim})=>claim)});
    else delta.content=text(body.messages.filter((m:any)=>m.role==='tool').at(-1));
   }
   await new Promise(resolve=>setTimeout(resolve,5));res.writeHead(200,{'content-type':'text/event-stream'});res.end(`data: ${JSON.stringify({model:'loopback-fixture',choices:[{index:0,delta,finish_reason:finish}],...(o.failure==='missing-usage'?{}:{usage:{prompt_tokens:1,completion_tokens:1,total_tokens:2}})})}\n\ndata: [DONE]\n\n`);
  }catch(error){res.writeHead(500);res.end(JSON.stringify({error:{message:String(error)}}));}
 });
 await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));const address=server.address();if(!address||typeof address==='string')throw Error('LOOPBACK_LISTEN');
 return{baseUrl:`http://127.0.0.1:${address.port}/v1`,requests:()=>requests,close:async()=>{server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}};
}
