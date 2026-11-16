"""Offline data preparation only. Knows gold; never import/run from model execution."""
import hashlib, json
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
OLD=ROOT.parent/'text-evidence-v1'
def sha(b):return hashlib.sha256(b if isinstance(b,bytes) else b.encode()).hexdigest()
def write(p,x):
 if isinstance(x,dict) and 'prompt' in x and 'targets' in x:
  x=dict(x);x['deliveryFormat']='structured-memo-v1'
  x['prompt']='Produce one integrated evidence memo evaluating all scenario propositions. Return labels, every requested finding, and actual full-passage references. Record applicable scope and conditions in those requested findings. Use prepare_final to obtain canonical Markdown/JSON, and submit that exact JSON as your actual root text. No free-form reasoning narrative is part of this experimental deliverable.'
 p.write_text(json.dumps(x,ensure_ascii=False,indent=2)+'\n')
def corpus(name,rfcs):
 docs=[];manifest=[]
 for number in rfcs:
  source=OLD/'raw'/f'rfc{number}.txt'
  if not source.exists():source=ROOT.parent/'need-evidence-v2'/'sources'/f'rfc{number}.txt'
  raw=source.read_bytes();text=raw.decode().removeprefix('\ufeff').replace('\r\n','\n')
  passages=[]
  for i,start in enumerate(range(0,len(text),3500)):
   value=text[start:start+3500];passages.append({'id':f'p{i+1:04d}','text':value,'textSha256':sha(value)})
   manifest.append({'sourceId':f'rfc{number}','passageId':f'p{i+1:04d}','startUnicode':start,'endUnicode':start+len(value),'originalSha256':sha(raw),'passageSha256':sha(value)})
  docs.append({'id':f'rfc{number}','sourceId':f'rfc{number}','title':f'RFC {number} complete frozen source', 'url':f'https://www.rfc-editor.org/rfc/rfc{number}.txt','publisher':'RFC Editor','publishedAt':None,'retrievedAt':'reused-local-snapshot-2026-11-11','licenseOrUseBasis':'Original RFC copyright and legal statements preserved in full source; local course research snapshot.', 'textSha256':sha('\n\n'.join(p['text'] for p in passages)),'passages':passages})
 data={'version':'text-evidence-corpus-v1','id':f'performance-dev-{name}','documents':docs}
 write(ROOT/'public'/f'{name}-corpus.json',data);write(ROOT/'private'/f'{name}-source-manifest.json',manifest)
 return data

def evidence_requirements(data,anchors):
 requirements=[]
 for number,needle in anchors:
  doc=next(d for d in data['documents'] if d['id']==f'rfc{number}')
  text=''.join(p['text'] for p in doc['passages']);positions=[];start=0
  while True:
   pos=text.find(needle,start)
   if pos<0:break
   positions.append(pos);start=pos+1
  assert positions,(number,needle)
  alternatives={tuple(f"rfc{number}/{doc['passages'][i]['id']}" for i in range(pos//3500,(pos+len(needle)-1)//3500+1)) for pos in positions}
  requirements.append([list(refs) for refs in sorted(alternatives)])
 return requirements
