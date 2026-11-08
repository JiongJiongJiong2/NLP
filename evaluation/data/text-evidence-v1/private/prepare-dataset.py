from pathlib import Path
import json,hashlib,re
R=Path('evaluation/data/text-evidence-v1');raw=R/'raw'
sha=lambda s:hashlib.sha256(s.encode() if isinstance(s,str) else s).hexdigest()
canonical=lambda v:json.dumps(v,ensure_ascii=False,sort_keys=True,separators=(',',':'))
def save(p,v):
 p=Path(p);p.parent.mkdir(parents=True,exist_ok=True);p.write_text(json.dumps(v,ensure_ascii=False,indent=2)+'\n')
# Frozen unmodified contiguous excerpts. Raw line offsets use splitlines(keepends=True).
def doc(number,name,start,end):
 b=(raw/f'rfc{number}.txt').read_bytes();s=b.decode('utf-8-sig').replace('\r\n','\n');lines=re.findall(r'.*(?:\n|$)',s)[:-1];text=''.join(lines[start-1:end])
 assert text.strip() and len(text)<=4000,(name,len(text))
 d=dict(id=name,sourceId=f'ietf-rfc{number}',title=f'IETF RFC {number}: excerpt {name} (original lines {start}-{end})',url=f'https://www.rfc-editor.org/rfc/rfc{number}.txt',publisher='IETF / RFC Editor; authors and legal notices preserved in the accompanying full raw RFC',publishedAt=None,retrievedAt='2026-11-08',licenseOrUseBasis='Unmodified attributed RFC excerpt, IETF Trust TLP section 3.c.iii; full original with authorship and all notices retained in raw/. Older RFC notices apply as stated in each original.',textSha256=sha(text),passages=[dict(id='p1',text=text,textSha256=sha(text))])
 return d,dict(docId=name,rfc=number,normalizedLineStart=start,normalizedLineEnd=end,rawSha256=sha(b),passageSha256=sha(text))
def get(number,needle,before=0,count=30):
 s=(raw/f'rfc{number}.txt').read_text(encoding='utf-8-sig').replace('\r\n','\n');lines=re.findall(r'.*(?:\n|$)',s)[:-1]
 # Literal line/subsequence locating; no content rewriting.
 positions=[i for i,l in enumerate(lines) if needle in l]
 assert positions,(number,needle)
 i=positions[-1]+1-before
 return(number,i,i+count-1)
def target(q,label,*bundles):return dict(question=q,label=label,bundles=[list(b) for b in bundles] if bundles else [[]])
def bundle(*names):return tuple(n+'/p1' for n in names)
# Families chosen by topic and evidence topology before any model execution, not by performance.
F=[]
def family(name,split,structure,docs,tasks):F.append((name,split,structure,docs,tasks))
family('json-profile','dev','branch',[
 (8259,'json-grammar',248,265),(8259,'json-encoding',480,502),(7493,'ijson-chars-numbers',120,155),(7493,'ijson-members',157,185),(4627,'legacy-json-grammar',70,95),(4627,'legacy-json-encoding',250,267)], [
 [target('Under the controlling JSON revision, a standalone number is a JSON text and inter-system network JSON must use UTF-8 without a sender-added BOM.','supported',bundle('json-grammar','json-encoding')),
 target('For I-JSON, encoding a string in UTF-8 is sufficient to permit an unpaired surrogate escape.','refuted',bundle('ijson-chars-numbers'))],
 [target('For current JSON inter-system exchange, UTF-16 remains an equally conforming wire encoding merely because the older RFC permits it.','refuted',bundle('json-encoding')),
 target('I-JSON forbids duplicate member names and cannot guarantee exact numeric interchange for all unsigned 64-bit integers.','supported',bundle('ijson-members','ijson-chars-numbers')),
 target('The frozen excerpts establish the required SHA-256 signing canonicalization algorithm for I-JSON.','insufficient')]])
family('smtp-submission','dev','branch',[
 (5321,'smtp-case',860,882),(5321,'smtp-limits',3480,3518),(5321,'smtp-envelope',1323,1355),(6409,'submission-port',306,327),(6409,'submission-domains',414,438),(6409,'submission-auth',438,465)], [
 [target('Without extensions, SMTP limits a local part to 64 octets and a complete command line including CRLF to 512 octets.','supported',bundle('smtp-limits')),
 target('For message submission, port 587 is reserved; an SMTP implementation must preserve the case of mailbox local parts.','supported',bundle('submission-port','smtp-case'))],
 [target('A site may choose port 25 for submission, but the MSA must ensure SMTP envelope domains are fully qualified.','supported',bundle('submission-port','submission-domains')),
 target('The excerpts specify the mandatory DKIM signing hash algorithm for the submission service.','insufficient'),
 target('SMTP permits universally lowercasing mailbox local parts as well as domains without preserving their case.','refuted',bundle('smtp-case'))]])
family('dns-alias-resolution','dev','branch',[
 (1034,'dns-alias',785,830),(1034,'dns-recursion',1180,1224),(1034,'dns-cache',1810,1840),(1035,'dns-limits',518,555),(1035,'dns-case',478,513),(1035,'dns-compression',1634,1688)], [
 [target('An uncompressed DNS name is bounded by 255 octets and each label by 63 octets; a CNAME identifies its owner as an alias for the canonical name in its data.','supported',bundle('dns-limits','dns-alias')),
 target('Every DNS name server is required to provide recursive service to every client.','refuted',bundle('dns-recursion'))],
 [target('A CNAME-type query is not restarted at the canonical name, and DNS comparison can ignore ASCII letter case while preserving original case when possible.','supported',bundle('dns-alias','dns-case')),
 target('DNS compression pointers can replace a repeated suffix; a generator may avoid pointers but a receiver must understand them.','supported',bundle('dns-compression'))]])
family('ipv6-control','dev','branch',[
 (8200,'ipv6-fragment',812,833),(8200,'ipv6-header',336,363),(8200,'ipv6-mtu',1375,1417),(4443,'icmp-errors',315,355),(4443,'icmp-too-big',538,570),(4443,'icmp-time',590,615)], [
 [target('An IPv6 router fragments an oversized transit packet itself instead of requiring source fragmentation.','refuted',bundle('ipv6-fragment')),
 target('IPv6 uses a minimum link MTU of 1280 octets, and a router must send Packet Too Big when forwarding fails because the outgoing-link MTU is too small.','supported',bundle('ipv6-mtu','icmp-too-big'))],
 [target('When forwarding reduces Hop Limit to zero, discard the packet and send Time Exceeded Code 0, subject to the stated ICMP error restrictions.','supported',bundle('ipv6-header','icmp-time','icmp-errors')),
 target('Because multicast destinations normally suppress ICMP errors, an oversized multicast packet can never trigger Packet Too Big.','refuted',bundle('icmp-errors','icmp-too-big'))]])
family('file-uri-resolution','dev','sequential',[
 (3986,'uri-reference-example',1950,2009),(3986,'uri-percent',718,743),(3986,'uri-case',2214,2234),(8089,'file-local',136,149),(8089,'file-authority',190,207),(8089,'file-dereference',231,244)], [
 [target('Using base http://a/b/c/d;p?q, reference ../g resolves to http://a/b/g; the resulting scheme and host compare case-insensitively.','supported',bundle('uri-reference-example','uri-case')),
 target('A file URI with localhost authority is local, and only a local file URI can be dependably translated to a local path under these excerpts.','supported',bundle('file-dereference'))],
 [target('For the same base, reference g?y resolves to http://a/b/c/g?y; normalizing an encoded unreserved ASCII character can preserve URI equivalence.','supported',bundle('uri-reference-example','uri-percent')),
 target('Every file URI with a nonempty authority is necessarily non-local, including localhost.','refuted',bundle('file-local'),bundle('file-authority'))]])
family('http-cache-validation','dev','sequential',[
 (9110,'http-head',3985,4017),(9110,'http-if-none-match',5872,5945),(9110,'http-304',7444,7480),(9111,'cache-auth',454,466),(9111,'cache-no-store',1295,1315),(9111,'cache-private',1321,1345)], [
 [target('A matching If-None-Match on GET uses weak entity-tag comparison and results in 304; that 304 cannot contain content.','supported',bundle('http-if-none-match','http-304')),
 target('A shared cache can reuse an Authorization response merely because its status is 200, with no permitting cache directive.','refuted',bundle('cache-auth'))],
 [target('An unqualified private response cannot be stored by a shared cache, although a private cache may store it; HEAD responses do not include content.','supported',bundle('cache-private','http-head')),
 target('An Authorization response may be eligible for shared-cache reuse with a conforming public or s-maxage response directive.','supported',bundle('cache-auth'))]])
# Heldout is prepared once in this isolated data step; strategy development does not consume its gold.
family('tls-handshake','test','branch',[
 (8446,'tls-early-data',1012,1043),(8446,'tls-compression',1628,1643),(8446,'tls-app-data',704,720),(9325,'tls-versions',263,305),(9325,'tls-ssl',249,261),(9325,'tls-guidance',183,211)], [
 [target('TLS 1.3 early data is not forward secret and is not guaranteed non-replay across connections; the guidance prohibits TLS 1.0 negotiation.','supported',bundle('tls-early-data','tls-versions')),
 target('The supplied TLS 1.3 handshake excerpt permits non-null legacy compression methods.','refuted',bundle('tls-compression'))],
 [target('Guidance requires TLS 1.2 support while discouraging SSL 3.0 negotiation.','supported',bundle('tls-versions','tls-ssl')),
 target('The snapshots establish a mandatory numeric anti-replay database retention period for every TLS deployment.','insufficient')]])
family('websocket-extension','test','branch',[
 (6455,'ws-masking',1485,1507),(6455,'ws-control',1898,1925),(6455,'ws-keys',1736,1761),(7692,'ws-context',*get(7692,'7.1.1.1.  The "server_no_context_takeover"',count=25)[1:]),(7692,'ws-window',*get(7692,'7.1.2.1.  The "server_max_window_bits"',count=28)[1:]),(7692,'ws-extension',395,415)], [
 [target('WebSocket clients mask their frames even over TLS, while servers must not mask frames sent to clients.','supported',bundle('ws-masking')),
 target('A server may accept a compression extension along with another extension that imposes conflicting RSV1 use.','refuted',bundle('ws-extension'))],
 [target('A server_no_context_takeover negotiation restricts reuse of server compression history; masking remains a client obligation.','supported',bundle('ws-context','ws-masking')),
 target('The excerpts mandate a single application-wide compression ratio for every WebSocket message.','insufficient')]])
family('cbor-typed-arrays','test','branch',[
 (8949,'cbor-integers',*get(8949,'Major type 0:',count=32)[1:]),(8949,'cbor-text',*get(8949,'Major type 3:',count=19)[1:]),(8949,'cbor-types',*get(8949,'Well-formed:  A data item',count=18)[1:]),(8746,'cbor-array-tags',172,207),(8746,'cbor-array-length',205,234),(8746,'cbor-array-floats',235,244)], [
 [target('CBOR major type 1 encodes negative integers as minus one minus the argument; typed array tags distinguish endian variants.','supported',bundle('cbor-integers','cbor-array-tags')),
 target('A CBOR item being well-formed alone guarantees all application expectations are satisfied.','refuted',bundle('cbor-types'))],
 [target('CBOR text strings use UTF-8; the typed-array element count can be inferred from byte-string length and element size.','supported',bundle('cbor-text','cbor-array-length')),
 target('The little-endian sint8 typed-array tag is freely usable despite its redundant endianness.','refuted',bundle('cbor-array-length'))]])
family('uuid-urn-layout','test','branch',[
 (9562,'uuid-size',349,367),(9562,'uuid-random',733,774),(9562,'uuid-time',934,970),(8141,'urn-components',516,542),(8141,'urn-assigned',311,326),(8141,'urn-names',333,350)], [
 [target('UUIDs occupy 128 bits; UUIDv7 stores Unix-epoch milliseconds in its most significant 48 bits.','supported',bundle('uuid-size','uuid-time')),
 target('URN namestring grammar can contain optional r-, q-, and fragment components beyond its assigned-name.','supported',bundle('urn-components','urn-assigned'))],
 [target('UUIDv4 uses random or pseudorandom bits after accounting for version and variant fields, while an assigned URN name consists of the urn scheme, NID and NSS.','supported',bundle('uuid-random','urn-components')),
 target('UUIDv7 encodes time as whole seconds rather than milliseconds.','refuted',bundle('uuid-time'))]])
family('coap-observation','test','sequential',[
 (7252,'coap-reliability',577,611),(7252,'coap-empty',433,446),(7252,'coap-defaults',*get(7252,'| ACK_TIMEOUT',before=4,count=17)[1:]),(7641,'coap-sequence',630,665),(7641,'coap-freshness',584,608),(7641,'coap-deregister',707,726)], [
 [target('A Confirmable CoAP message is retransmitted with exponential backoff; observation sequence values help clients reject older reordered notifications.','supported',bundle('coap-reliability','coap-sequence')),
 target('An empty acknowledgment alone establishes application-level success of the original request.','refuted',bundle('coap-empty'))],
 [target('CoAP default ACK_TIMEOUT is two seconds, and a client must not assume an observed representation remains fresh after Max-Age.','supported',bundle('coap-defaults','coap-freshness')),
 target('Observation ordering can always use ordinary unbounded integer comparison without considering wraparound or elapsed time.','refuted',bundle('coap-sequence'))]])
family('png-zlib-container','test','sequential',[
 (2083,'png-chunks',579,639),(2083,'png-critical',679,702),(2083,'png-compression',*get(2083,'PNG compression method 0 (the only',count=25)[1:]),(1950,'zlib-method',245,262),(1950,'zlib-check',318,335),(1950,'zlib-compliance',343,365)], [
 [target('PNG starts with IHDR and ends with IEND; its method 0 compressed data uses the deflate method described by the zlib stream format.','supported',bundle('png-chunks','png-compression','zlib-method')),
 target('PNG chunk CRC includes the length field as well as type and data.','refuted',bundle('png-chunks'))],
 [target('An unknown critical PNG chunk requires signaling that safe interpretation is not possible, while zlib decoders must validate the stream checksum.','supported',bundle('png-critical','zlib-compliance')),
 target('ADLER32 bytes appearing after the compressed payload form part of the zlib stream integrity check.','supported',bundle('zlib-check'))]])
registry={'version':'text-evidence-dataset-v1','review':'developer-verified','reviewMethod':'Two-pass deterministic source extraction and independent offline label/evidence consistency review by the implementation agent; no human reviewer claimed. No model pre-runs.','dev':[],'heldout':[], 'devGoldPath':str(R/'private/dev-gold.json'),'heldoutGoldPath':str(R/'private/heldout-gold.json'),'selection':'12 fixed tasks per split, six topic/structure families each, two per family; four branch families and two sequential families. All preselected tasks retained.','sizeAdjustment':'Six short excerpt documents per family corpus (not full RFCs) and 2-3 targets per task; two within-family tasks share source documents. This controls snapshot scope while requiring cited combinations. No cross-split primary RFC overlap. Generic technical concepts may overlap.','splitDisclosure':'Same implementation agent prepared both splits in one data step; heldout is family/source-disjoint, not independently blinded human evaluation. No further strategy tuning may use heldout expectations.'}
gold={'dev':{},'test':{}};imports=[]
for name,split,structure,docs,tasks in F:
 documents=[]
 for spec in docs:
  d,record=doc(*spec);documents.append(d);record.update(family=name);imports.append(record)
 corpus=dict(version='text-evidence-corpus-v1',id=name,documents=documents);cpath=R/'public'/f'{name}-corpus.json';save(cpath,corpus)
 for i,targets in enumerate(tasks,1):
  tid=f'{name}-{i:02}';pub=[];expected={}
  for j,t in enumerate(targets,1):
   ti=f't{j}';pub.append(dict(id=ti,question=t['question']));expected[ti]=dict(label=t['label'],bundles=t['bundles'],necessaryFacts=t['question'],annotationBasis='Contiguous original RFC excerpts, developer-verified; absence is scoped ONLY to these selected excerpts.')
  rules='Judge each composite target in this selected excerpt corpus only. supported means all conjuncts are entailed; refuted means at least one conjunct is contradicted; otherwise insufficient. Specific profiles govern their own scope. Do not apply outside RFCs or later errata. A missing specified mechanism is insufficient, not proof of its nonexistence. Original RFC versions are historical snapshots, not current deployment advice. Duplicate sourceId or identical text is one source. No overall conclusion is requested.'
  if name=='json-profile':rules+=' For JSON wire/grammar conflicts use RFC8259 over RFC4627; RFC7493 governs I-JSON constraints.'
  task=dict(version='text-evidence-task-v1',id=tid,family=name,split=split,prompt='Review the following composite claims for a technical implementation dossier. Retrieve and combine the supplied public excerpts; cite the necessary facts for every supported or refuted target. Do not infer truth solely from protocol familiarity.',targets=pub,corpusId=name,corpusSha256=sha(canonical(corpus)),asOf='2026-11-08',decisionRules=rules,limits=dict(logicalCalls=20,wallTimeMs=600000))
  path=R/'public'/f'{tid}-task.json';save(path,task);gold[split][tid]=expected
  registry['dev' if split=='dev' else 'heldout'].append(dict(taskPath=str(path),corpusPath=str(cpath),taskId=tid,family=name,structure=structure,sourceIds=sorted({d['sourceId'] for d in documents})))
for split,name in [('dev','dev'),('test','heldout')]:save(R/'private'/f'{name}-gold.json',dict(version='text-evidence-gold-v1',review='developer-verified by implementation agent against full RFC snapshots; no independent human review or benchmark validation',tasks=gold[split]))
save(R/'dataset.json',registry);save(R/'extraction-manifest.json',dict(version='rfc-contiguous-lines-v1',normalization='decode UTF-8 with leading BOM removed; CRLF to LF once; 1-based contiguous line range; retain every selected character, including form-feed; no paraphrase',imports=imports))
print('Prepared',len(registry['dev']),'dev and',len(registry['heldout']),'heldout tasks')
