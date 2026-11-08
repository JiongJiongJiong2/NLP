import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import json,hashlib,datetime
root=Path('evaluation/data/text-evidence-v1/raw')
numbers=[8259,7493,4627,5321,6409,1034,1035,8200,4443,3986,8089,9110,9111,8446,9325,6455,7692,8949,8746,9562,8141,7252,7641,2083,1950]
def fetch(n):
 url=f'https://www.rfc-editor.org/rfc/rfc{n}.txt';p=root/f'rfc{n}.txt'
 if not p.exists():
  subprocess.run(['curl','--fail','--silent','--show-error','--max-time','60',url,'-o',str(p)],check=True)
 b=p.read_bytes();return dict(rfc=n,url=url,path=str(p),bytes=len(b),sha256=hashlib.sha256(b).hexdigest(),retrievedAt=datetime.datetime.now(datetime.timezone.utc).isoformat())
with ThreadPoolExecutor(max_workers=3) as pool:
 rows=list(pool.map(fetch,numbers))
(root/'retrieval-manifest.json').write_text(json.dumps(rows,indent=2)+'\n')
print([(r['rfc'],r['bytes']) for r in rows])
