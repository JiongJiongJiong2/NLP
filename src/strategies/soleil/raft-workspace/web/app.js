import { WorkspaceSession } from './workspace-client.js';

const $=s=>document.querySelector(s);
const statusText={queued:'待处理',working:'进行中',waiting_for_input:'等你回答',interrupted:'执行中断',partial:'部分完成',completed:'已完成',awaiting_review:'已完成',reviewing:'检查中',awaiting_approval:'已完成',needs_changes:'需要修改',approved:'已完成',closed:'已归档',failed:'失败',planned:'等待接手',started:'处理中',skipped:'未执行'};
const emptyState=()=>({messages:[],tasks:[],questions:[],artifacts:[],uploads:[],agents:[],provider:'mock',model:'mock'});
let state=emptyState(),questionsKey='',previewRequest,workspaces=[],workspaceFormTarget=null,workspaceSaving=false,directoryKey='',directoryVersion=0;
const session=new WorkspaceSession({
  onState:data=>{state=data;render()},
  onReset:()=>{
    previewRequest?.abort();if($('#preview').open)$('#preview').close();
    state=emptyState();questionsKey='';$('#questions').replaceChildren();
    $('#input').value=session.composer().text;$('#file-filter').value='';
    $('#messages').scrollTop=0;render();
  },
  onConnection:status=>{$('#connection').textContent=({connecting:'连接中',connected:'实时连接',reconnecting:'重连中',failed:'连接失败'})[status]||status},
});
const composer=()=>session.composer();
const readyUploadIds=(draft=composer())=>draft.uploads.filter(file=>file.status==='ready').map(file=>file.id);
function node(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e}
function downloadUrl(path){return session.url(`/api/artifact?path=${encodeURIComponent(path)}`)}
function basename(path){return path.split('/').at(-1)}
function avatarClass(id){return id==='board-dispatcher'?'dispatcher':id==='worker-b'?'b':id==='worker-c'?'c':''}
function notify(text){const t=$('#toast');t.textContent=text;t.classList.add('on');setTimeout(()=>t.classList.remove('on'),3200)}
function linkButton(text,href,cls='secondary'){const a=node('a',`btn ${cls}`,text);a.href=href;a.setAttribute('download','');return a}
// Build document content with DOM text nodes; generated Markdown cannot inject HTML.
function inline(parent,text){const pattern=/\[([^\]]+)\]\(([^)]+)\)|\*\*([^*]+)\*\*|`([^`]+)`/g;let start=0;for(const m of text.matchAll(pattern)){parent.append(document.createTextNode(text.slice(start,m.index)));if(m[1]){let url;try{url=new URL(m[2])}catch{}if(url&&['http:','https:'].includes(url.protocol)){const a=node('a','',m[1]);a.href=url.href;a.target='_blank';a.rel='noopener noreferrer';parent.append(a)}else parent.append(document.createTextNode(m[1]))}else parent.append(node(m[3]?'strong':'code','',m[3]||m[4]));start=m.index+m[0].length}parent.append(document.createTextNode(text.slice(start)))}
function markdown(text){const body=node('div','body'),lines=text.split('\n');let list,paragraph,code,table;for(let i=0;i<lines.length;i++){const line=lines[i];if(line.startsWith('```')){if(code)code=undefined;else{code=node('pre','');body.append(code)}list=paragraph=table=undefined;continue}if(code){code.textContent+=(code.textContent?'\n':'')+line;continue}if(!line.trim()){list=paragraph=table=undefined;continue}const heading=line.match(/^(#{1,6})\s+(.+)$/),bullet=line.match(/^\s*([-*]|\d+\.)\s+(.+)$/);if(heading){const h=node('h'+Math.min(heading[1].length,3),'');inline(h,heading[2]);body.append(h);list=paragraph=table=undefined}else if(bullet){const tag=/\d/.test(bullet[1])?'ol':'ul';if(!list||list.tagName.toLowerCase()!==tag){list=node(tag,'');body.append(list)}const li=node('li','');inline(li,bullet[2]);list.append(li);paragraph=table=undefined}else if(line.trim().startsWith('|')&&line.trim().endsWith('|')){if(/^\|[\s:|\-]+\|$/.test(line.trim()))continue;if(!table){table=node('table','');body.append(table)}const row=node('tr','');for(const value of line.trim().slice(1,-1).split('|')){const cell=node('td','');inline(cell,value.trim());row.append(cell)}table.append(row);list=paragraph=undefined}else{if(!paragraph){paragraph=node('p','');body.append(paragraph)}else paragraph.append(node('br'));inline(paragraph,line);list=table=undefined}}return body}
function attachments(paths){const files=(paths||[]).filter(path=>state.artifacts.some(f=>f.path===path));const wrap=node('div','attachments');for(const path of files){const item=node('span','attachment'),open=node('button','',basename(path));open.type='button';open.onclick=()=>openPreview(path);const save=node('a','','下载');save.href=downloadUrl(path);save.setAttribute('download','');item.append(open,save);wrap.append(item)}return wrap}
function renderMessages(){const list=$('#messages'),atBottom=list.scrollHeight-list.scrollTop-list.clientHeight<70,scroll=list.scrollTop;list.replaceChildren();if(!state.messages.length)list.append(node('div','empty','发送任务后，这里会展示各 Worker 的接手、文件交接与最终成果。'));for(const m of state.messages){if(m.authorId==='workspace'&&(/Work is ready\. Request a peer review|Your approval is required|Task approved\. Close/.test(m.text)))continue;const row=node('article',`message ${m.kind==='system'?'system':''} ${m.activity?'activity':''}`);if(m.kind!=='system')row.append(node('span',`avatar ${avatarClass(m.authorId)}`,m.authorId==='human'?'Y':m.authorId==='board-dispatcher'?'D':m.authorId.slice(-1).toUpperCase()));const content=node('div','');if(m.kind!=='system'){const head=node('div','author',m.authorId==='human'?'你':m.authorName);if(m.activity)head.append(node('span','activity-label','协作动态'));head.append(node('time','',new Date(m.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})));content.append(head)}content.append(markdown(m.text));if(m.artifacts?.length)content.append(attachments(m.artifacts));if(m.uploadIds?.length)content.append(uploadAttachments(m.uploadIds));row.append(content);list.append(row)}list.scrollTop=atBottom?list.scrollHeight:scroll}
function renderProducts(){const root=$('#artifacts'),query=$('#file-filter').value.trim().toLowerCase();root.replaceChildren();$('#artifact-count').textContent=state.artifacts.length;$('#download-all').hidden=!state.artifacts.length;for(const file of state.artifacts){if(query&&!file.path.toLowerCase().includes(query))continue;const card=node('article','product'),top=node('div','product-top'),ext=basename(file.path).split('.').at(-1).toUpperCase();top.append(node('span','file-icon',ext.length<7?ext:'FILE'),node('div','product-name',basename(file.path)));const detail=node('div','meta',`${file.path.includes('/')?file.path.slice(0,file.path.lastIndexOf('/'))+' · ':''}${file.bytes<1024?file.bytes+' B':(file.bytes/1024).toFixed(1)+' KB'}`),actions=node('div','actions'),view=node('button','btn secondary','查看');view.onclick=()=>openPreview(file.path);actions.append(view,linkButton('下载',downloadUrl(file.path),'plain'));card.append(top,detail,actions);root.append(card)}if(!root.childNodes.length)root.append(node('div','empty',state.artifacts.length?'没有匹配的文件。':'文件生成后会出现在这里，可直接预览和下载。'))}
statusText.partial='部分完成';
function renderTasks(){const root=$('#tasks');root.replaceChildren();$('#count').textContent=state.tasks.length;for(const task of state.tasks){const card=node('article','task'),line=node('div','task-line');line.append(node('span',`badge ${['queued','working','reviewing','waiting_for_input'].includes(task.status)?'pending':['partial','failed','needs_changes','interrupted'].includes(task.status)?'failed':''}`,statusText[task.status]||task.status),node('span','meta',new Date(task.createdAt).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})));card.append(line,node('div','tasktitle',task.title));if(Number.isFinite(task.elapsedMs))card.append(node('div','meta',`实际用时 ${(task.elapsedMs/1000).toFixed(1)} 秒`));if(task.intent){const details=node('details',''),summary=node('summary','','任务理解与约束');details.append(summary,node('div','step',task.intent.objective));for(const constraint of task.intent.constraints||[])details.append(node('div','meta',constraint));for(const goal of task.intent.goals||[])details.append(node('div','step',[goal.description,...goal.requirements].join('；')));card.append(details)}if(task.steps?.length){const details=node('details',''),summary=node('summary','',`${task.steps.filter(s=>s.status==='completed').length}/${task.steps.length} 个步骤完成`);details.append(summary);for(const step of task.steps){details.append(node('div','step',`@${step.agentId} · ${statusText[step.status]||step.status}\n${step.prompt.split('\n')[0].slice(0,100)}${step.error?'\n'+step.error:''}`));const checkpoint=task.checkpoints?.find(item=>item.taskId===step.id);if(checkpoint?.nextAction)details.append(node('div','meta',`后续工作：${checkpoint.nextAction}`))}card.append(details)}if(task.error)card.append(node('div','meta',task.error));const actions=node('div','actions');if(task.artifacts?.some(path=>state.artifacts.some(f=>f.path===path)))actions.append(linkButton('下载本次成果 ZIP',session.url(`/api/artifacts.zip?taskId=${encodeURIComponent(task.id)}`)));if(['partial','failed','interrupted','needs_changes'].includes(task.status)){const retry=node('button','btn secondary','继续（新尝试）');retry.onclick=()=>act(`/api/tasks/${task.id}/continue`);actions.append(retry)}if(actions.childNodes.length)card.append(actions);root.append(card)}if(!state.tasks.length)root.append(node('div','empty','执行完成后自动交付，无需手动发起审查。'))}
function renderQuestions(){const root=$('#questions');const nextKey=JSON.stringify((state.questions||[]).filter(q=>q.status==='pending').map(q=>({...q,taskStatus:state.tasks.find(t=>t.id===q.taskId)?.status})));if(nextKey===questionsKey)return;questionsKey=nextKey;root.replaceChildren();$('#input').placeholder=state.questions.some(q=>q.status==='pending'&&state.tasks.some(t=>t.id===q.taskId&&t.status==='waiting_for_input'))?'当前有待答问题：直接发送可回答，也可使用对应表单。':'描述你要完成的任务，或继续讨论上一份成果…';for(const q of state.questions){if(q.status!=='pending')continue;const form=node('form','question'),label=node('label','',`@${q.agentId}：${q.text}`),input=node('textarea',''),button=node('button','btn primary','提交回答');input.setAttribute('aria-label',`回答：${q.text}`);input.maxLength=10000;const draft=composer();input.value=draft.questions.get(q.id)||'';input.oninput=()=>draft.questions.set(q.id,input.value);button.type='submit';form.append(label);if(state.tasks.some(t=>t.id===q.taskId&&['failed','interrupted'].includes(t.status)))form.append(node('div','meta','原尝试已结束，提交回答将建立新的受限尝试。'));form.append(input,button);form.onsubmit=async e=>{e.preventDefault();const answer=input.value.trim();if(answer){await sendQuestion(q.id,answer)}};root.append(form)}}
function render(){renderDirectory();$('#model').textContent=state.provider==='mock'?'离线演示（非能力评测）':state.model;const root=$('#agents');root.replaceChildren();for(const agent of state.agents){const row=node('div','agent'),info=node('span','',agent.id==='board-dispatcher'?'派发 Agent':agent.id),active=state.tasks.some(t=>['working','waiting_for_input'].includes(t.status)&&t.steps?.some(s=>s.agentId===agent.id&&s.status==='started'));info.append(node('small','',active?'正在处理任务':'就绪'));row.append(node('span',`avatar ${avatarClass(agent.id)}`,agent.id==='board-dispatcher'?'D':agent.id.slice(-1).toUpperCase()),info);root.append(row)}renderMessages();renderProducts();renderTasks();renderQuestions();renderUploadLibrary();renderUploadDrafts()}
async function openPreview(path){previewRequest?.abort();const controller=new AbortController();previewRequest=controller;const dialog=$('#preview'),body=$('#preview-body');body.replaceChildren();$('#preview-title').textContent=basename(path);$('#preview-download').textContent='下载文件';$('#preview-download').href=downloadUrl(path);$('#preview-note').textContent=path;if(!dialog.open)dialog.showModal();const ext=path.split('.').at(-1).toLowerCase(),url=downloadUrl(path)+'&preview=1';if(['html','htm'].includes(ext)){const frame=node('iframe','');frame.title=basename(path);frame.setAttribute('sandbox','allow-scripts');frame.referrerPolicy='no-referrer';frame.src=url;body.append(frame);$('#preview-note').textContent='页面预览 · 不会启动后端服务';return}if(['png','jpg','jpeg','gif','webp'].includes(ext)){const img=node('img','');img.src=url;img.alt=basename(path);body.append(img);return}body.append(node('div','empty','正在加载…'));try{const response=await fetch(url,{signal:controller.signal});if(!response.ok)throw Error('文件暂时无法读取，请刷新后重试');const text=await response.text();if(controller.signal.aborted)return;body.replaceChildren(['md','markdown'].includes(ext)?markdown(text):node('pre','',text));if(['py','ts','js','sh'].includes(ext))$('#preview-note').textContent='源文件预览 · 运行方式请查看交付中的 README'}catch(error){if(!controller.signal.aborted)body.replaceChildren(node('div','empty',error.message))}}
$('#preview-close').onclick=()=>$('#preview').close();$('#preview').addEventListener('close',()=>{previewRequest?.abort();$('#preview-body').replaceChildren()});$('#preview').addEventListener('click',e=>{if(e.target===$('#preview')){const rect=e.target.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)e.target.close()}});
async function act(url,body={}){
  const id=session.id,version=session.version;
  try{return await session.post(url,body)}
  catch(error){if(session.isCurrent(id,version))notify(error.message);return null}
}
$('#form').onsubmit=async e=>{
  e.preventDefault();if(!canSubmit())return;
  const draft=composer();draft.text=$('#input').value;
  if(!draft.text.trim()){notify('请填写你希望根据文件完成的任务');return}
  draft.sending=true;renderUploadDrafts();
  const response=await act('/api/messages',{text:draft.text,uploadIds:readyUploadIds(draft)});
  if(response){draft.text='';draft.uploads=[]}
  draft.sending=false;
  if(composer()===draft){$('#input').value=draft.text;renderUploadDrafts()}
};
$('#input').oninput=()=>{composer().text=$('#input').value};
$('#input').onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing)e.preventDefault()};
$('#file-filter').oninput=renderProducts;
function uploadAttachments(ids){const wrap=node('div','attachments');for(const id of ids){const file=(state.uploads||[]).find(f=>f.id===id);if(!file)continue;const item=node('span','attachment source'),open=node('button','',`资料 · ${file.name}`),save=node('a','','下载原件');open.type='button';open.onclick=()=>openUploadPreview(file.id);save.href=session.url(`/api/uploads/${id}/original`);save.setAttribute('download','');item.append(open,save);wrap.append(item)}return wrap}
function renderUploadDrafts(){
  const draft=composer(),root=$('#upload-drafts');root.replaceChildren();
  for(const file of draft.uploads){
    const row=node('div',`upload-draft ${file.status==='error'?'error':''}`),info=node('div','upload-name',file.name);
    info.append(node('small','',file.status==='ready'?`已解析 · ${file.characters.toLocaleString()} 字符`:file.status==='error'?file.error:'上传并解析中…'));
    const remove=node('button','','移除');remove.type='button';remove.disabled=draft.uploading||draft.sending;
    remove.setAttribute('aria-label',`移除附件 ${file.name}`);
    remove.onclick=()=>{draft.uploads=draft.uploads.filter(item=>item!==file);if(composer()===draft)renderUploadDrafts()};
    row.append(info,remove);root.append(row);
  }
  const unavailable=!session.state;
  $('#send-message').disabled=unavailable||draft.uploading||draft.sending;
  $('#file-input').disabled=unavailable||draft.uploading||draft.sending;
  $('#attach-file').classList.toggle('disabled',unavailable||draft.uploading||draft.sending);
  $('#input').disabled=unavailable||draft.sending;
}
function addExistingUpload(file){const draft=composer();if(draft.uploading||draft.sending||!session.state)return;if(draft.uploads.some(item=>item.id===file.id)){notify('该文件已经附在当前消息中');return}if(draft.uploads.length>=8){notify('每条消息最多附上 8 个文件');return}draft.uploads.push({...file,status:'ready'});renderUploadDrafts()}
function renderUploadLibrary(){const root=$('#upload-library');root.replaceChildren();$('#upload-count').textContent=(state.uploads||[]).length;for(const file of [...(state.uploads||[])].reverse()){const card=node('div','source-card'),actions=node('div','actions'),view=node('button','btn plain','查看资料'),attach=node('button','btn secondary','附到消息');view.onclick=()=>openUploadPreview(file.id);attach.onclick=()=>addExistingUpload(file);actions.append(view,attach);card.append(node('strong','',file.name),node('div','meta',`已提取 ${file.characters.toLocaleString()} 字符${file.pages?' · '+file.pages+' 页':''}`),actions);root.append(card)}if(!root.childNodes.length)root.append(node('div','empty','上传的原文件和提取文字会保存在这里，可再次附到消息中。'))}
async function uploadFiles(files){
  const draft=composer(),id=session.id,selected=Array.from(files);
  if(!session.state||draft.uploading||draft.sending||!selected.length)return;
  if(draft.uploads.length+selected.length>8){notify('每条消息最多附上 8 个文件');return}
  draft.uploading=true;
  for(const file of selected){
    const upload={name:file.name,status:'uploading'};draft.uploads.push(upload);
    if(composer()===draft)renderUploadDrafts();
    try{
      if(!file.size||file.size>5*1024*1024)throw Error('单个文件须为 1 字节至 5 MB');
      const response=await fetch(session.url(`/api/uploads?name=${encodeURIComponent(file.name)}`,id),{method:'POST',headers:{'content-type':'application/octet-stream'},body:file}),data=await response.json();
      if(!response.ok)throw Error(data.error||'上传失败');
      Object.assign(upload,data.file,{status:'ready'});
      if(session.isCurrent(id)&&session.state){state.uploads=[...(state.uploads||[]).filter(item=>item.id!==data.file.id),data.file];renderUploadLibrary()}
    }catch(error){upload.status='error';upload.error=error.message}
    if(composer()===draft)renderUploadDrafts();
  }
  draft.uploading=false;if(composer()===draft)renderUploadDrafts();
}
function canSubmit(){const draft=composer();if(!session.state){notify('请先选择可用的工作区');return false}if(draft.uploading||draft.sending){notify('请等待文件解析或消息发送完成');return false}if(draft.uploads.some(file=>file.status==='error')){notify('请先移除解析失败的文件，再重新上传或发送');return false}return true}
async function sendQuestion(id,answer){
  if(!canSubmit())return;
  const draft=composer();draft.sending=true;renderUploadDrafts();
  const response=await act(`/api/questions/${id}/answer`,{answer,uploadIds:readyUploadIds(draft)});
  if(response){draft.uploads=[];if(response.data.questions.find(item=>item.id===id)?.status==='answered')draft.questions.delete(id)}
  draft.sending=false;if(composer()===draft)renderUploadDrafts();
}
async function openUploadPreview(id){const file=(state.uploads||[]).find(f=>f.id===id);if(!file)return;previewRequest?.abort();const controller=new AbortController();previewRequest=controller;$('#preview-title').textContent=file.name;$('#preview-download').textContent='下载原文件';$('#preview-download').href=session.url(`/api/uploads/${id}/original`);$('#preview-note').textContent=`上传资料 · ${file.characters.toLocaleString()} 字符${file.pages?' · '+file.pages+' 页':''}。${file.notes.join(' ')}`;const body=$('#preview-body');body.replaceChildren(node('div','empty','正在加载提取文字…'));if(!$('#preview').open)$('#preview').showModal();try{const response=await fetch(session.url(`/api/uploads/${id}/text`),{signal:controller.signal});if(!response.ok)throw Error('资料暂时无法读取，请重新上传');const text=await response.text();if(!controller.signal.aborted)body.replaceChildren(/\.(md|markdown)$/i.test(file.name)?markdown(text):node('pre','source-text',text))}catch(error){if(!controller.signal.aborted)body.replaceChildren(node('div','empty',error.message))}}
$('#file-input').onchange=async e=>{const files=Array.from(e.target.files);e.target.value='';await uploadFiles(files)};const composeForm=$('#form');composeForm.ondragover=e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();composeForm.classList.add('dragging')}};composeForm.ondragleave=()=>composeForm.classList.remove('dragging');composeForm.ondrop=e=>{if(e.dataTransfer.files.length){e.preventDefault();composeForm.classList.remove('dragging');uploadFiles(e.dataTransfer.files)}};
function renderDirectory(){
  const selected=workspaces.find(workspace=>workspace.id===session.id);
  const key=JSON.stringify([session.id,workspaces]);
  if(key===directoryKey)return;directoryKey=key;
  const select=$('#workspace-select'),list=$('#workspace-list');select.replaceChildren();list.replaceChildren();
  if(!selected){const option=node('option','','选择工作区');option.value='';option.disabled=true;option.selected=true;select.append(option)}
  for(const workspace of workspaces){
    const option=node('option','',workspace.name);option.value=workspace.id;option.selected=workspace.id===session.id;select.append(option);
    const button=node('button','workspace-link');button.type='button';button.setAttribute('aria-label',`打开工作区 ${workspace.name}`);
    if(workspace.id===session.id)button.setAttribute('aria-current','page');
    button.append(node('span','workspace-glyph','W'),node('span','',workspace.name));button.onclick=()=>selectWorkspace(workspace.id);list.append(button);
  }
  $('#workspace-title').textContent=selected?`# ${selected.name}`:'选择工作区';
  $('#workspace-subtitle').textContent=selected?.id==='default'?'保留原有对话与成果，可以继续发送新任务。':'本项目独立保存任务、资料、记忆和成果，可随时继续。';
  $('#delivery-title').textContent=selected?`${selected.name} · 交付成果`:'交付成果';
  $('#rename-workspace').disabled=!selected;
  if(selected)$('#download-all').href=session.url('/api/artifacts.zip');else $('#download-all').removeAttribute('href');
}
async function loadDirectory(){
  const version=++directoryVersion,response=await fetch('/api/workspaces'),data=await response.json();
  if(!response.ok)throw Error(data.error||'无法读取工作区列表');
  if(version===directoryVersion){workspaces=data.workspaces;renderDirectory()}
  return data;
}
async function selectWorkspace(id,push=true){
  if(!id)return;
  if(session.id)composer().text=$('#input').value;
  if(push){const url=new URL(location.href);url.searchParams.set('workspace',id);history.pushState({},'',url)}
  try{await session.select(id)}catch(error){notify(error.message);$('#messages').replaceChildren(node('div','empty',error.message));renderUploadDrafts()}
}
function showWorkspaceForm(rename=false){
  const selected=workspaces.find(workspace=>workspace.id===session.id);
  if(rename&&!selected)return;
  workspaceFormTarget=rename?selected.id:null;
  $('#workspace-form-title').textContent=rename?'重命名工作区':'新建工作区';
  $('#workspace-form-note').textContent=rename?'更新名称后，对话、任务和交付成果继续保留。':'为一个项目创建独立空间。现有历史工作区仍可正常使用。';
  $('#workspace-save').textContent=rename?'保存名称':'创建工作区';
  $('#workspace-name').value=rename?selected.name:'';$('#workspace-form-error').textContent='';
  $('#workspace-dialog').showModal();$('#workspace-name').focus();
}
$('#new-workspace').onclick=()=>showWorkspaceForm();
$('#rename-workspace').onclick=()=>showWorkspaceForm(true);
$('#workspace-select').onchange=event=>selectWorkspace(event.target.value);
$('#workspace-cancel').onclick=()=>{if(!workspaceSaving)$('#workspace-dialog').close()};
$('#workspace-dialog').addEventListener('cancel',event=>{if(workspaceSaving)event.preventDefault()});
$('#workspace-form').onsubmit=async event=>{
  event.preventDefault();if(workspaceSaving)return;
  const name=$('#workspace-name').value.trim(),target=workspaceFormTarget;
  if(!name){$('#workspace-form-error').textContent='请填写工作区名称';return}
  workspaceSaving=true;$('#workspace-save').disabled=true;$('#workspace-cancel').disabled=true;$('#workspace-form-error').textContent='';
  try{
    const saved=data=>{directoryVersion++;workspaces=data.workspaces;renderDirectory();$('#workspace-dialog').close()};
    if(!target)await session.createWorkspace(name,{onCreated:saved,select:id=>selectWorkspace(id)});
    else{
      const response=await fetch(`/api/workspaces/${encodeURIComponent(target)}/rename`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name})}),data=await response.json();
      if(!response.ok)throw Error(data.error||'无法保存工作区');saved(data);
    }
  }catch(error){$('#workspace-form-error').textContent=error.message}
  finally{workspaceSaving=false;$('#workspace-save').disabled=false;$('#workspace-cancel').disabled=false}
};
window.addEventListener('popstate',()=>selectWorkspace(new URL(location.href).searchParams.get('workspace')||'default',false));
window.addEventListener('focus',()=>{loadDirectory().catch(()=>{})});
window.addEventListener('beforeunload',()=>session.close());
async function init(){
  try{const directory=await loadDirectory();await selectWorkspace(new URL(location.href).searchParams.get('workspace')||directory.defaultWorkspaceId,false)}
  catch(error){$('#connection').textContent='连接失败';notify(error.message)}
}
init();
