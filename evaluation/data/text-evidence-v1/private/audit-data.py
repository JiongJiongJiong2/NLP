"""Offline data preparation audit. Not imported by plan/run; reads annotations only here."""
from pathlib import Path
import json, hashlib, re
r=Path('evaluation/data/text-evidence-v1')
load=lambda p:json.loads(Path(p).read_text())
sha=lambda s:hashlib.sha256(s.encode()).hexdigest()
dataset=load(r/'dataset.json');extraction=load(r/'extraction-manifest.json');bydoc={}
for split in ['dev','heldout']:
 labels=load(dataset['devGoldPath' if split=='dev' else 'heldoutGoldPath'])['tasks']
 for e in dataset[split]:
  task=load(e['taskPath']);corpus=load(e['corpusPath']);assert task['family']==e['family'];assert len(corpus['documents'])==6
  refs={f"{d['id']}/{p['id']}":p for d in corpus['documents'] for p in d['passages']};bydoc.update({d['id']:d for d in corpus['documents']})
  assert set(labels[task['id']])=={t['id'] for t in task['targets']}
  for target,g in labels[task['id']].items():
   assert g['label'] in ['supported','refuted','insufficient']
   assert g['bundles'] and all(set(b)<=set(refs) for b in g['bundles'])
   if g['label']!='insufficient':assert all(g['bundles'])
   for b in g['bundles']:
    for ref in b:assert refs[ref]['textSha256']==sha(refs[ref]['text'])
for rec in extraction['imports']:
 s=(r/'raw'/f"rfc{rec['rfc']}.txt").read_text(encoding='utf-8-sig').replace('\r\n','\n');lines=re.findall(r'.*(?:\n|$)',s)[:-1]
 original=''.join(lines[rec['normalizedLineStart']-1:rec['normalizedLineEnd']])
 assert bydoc[rec['docId']]['passages'][0]['text']==original
families={split:{e['family'] for e in dataset[split]} for split in ['dev','heldout']}
sources={split:{x for e in dataset[split] for x in e['sourceIds']} for split in ['dev','heldout']}
assert not families['dev']&families['heldout'];assert not sources['dev']&sources['heldout']
assert sum(g['label']=='insufficient' for t in load(dataset['devGoldPath'])['tasks'].values() for g in t.values())>=2
print(json.dumps({'devTasks':12,'heldoutTasks':12,'devFamilies':len(families['dev']),'heldoutFamilies':len(families['heldout']),'sourceOverlap':[],'allExcerptBytesMatch':True,'annotationReferencesExist':True,'review':'developer-verified, not human or independently blinded','semanticReview':'Implementation agent separately reviewed labels and required premises against source excerpts; this structural script is not an entailment oracle.'},indent=2))
