"""Author-constructed, zero model pre-runs. Source spans remain verbatim UTF-8 text.
Build inputs contain private grading data; never mount this file in model tools.
"""
from pathlib import Path
import json, hashlib
ROOT = Path(__file__).resolve().parent
REPO = ROOT.parents[2]
if (ROOT/'freeze.json').exists():
    raise SystemExit('Dataset is frozen; verify with audit-data. Rebuild only as a new version, never overwrite this dataset.')
def sha(b): return hashlib.sha256(b).hexdigest()
def canonical(x): return json.dumps(x, sort_keys=True, separators=(',', ':'), ensure_ascii=False)
def save(p, d):
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps(d, ensure_ascii=False, indent=2)+'\n')
registry = json.loads((ROOT/'sources.json').read_text())
raw = {int(s['id'].split('rfc')[1]): (ROOT/'sources'/f"rfc{s['id'].split('rfc')[1]}.txt").read_bytes().decode('utf-8') for s in registry['sources']}
locations = []
def passage(n, pid, phrase, paragraphs=1):
    s = raw[n]
    assert s.count(phrase)==1, (n, phrase, s.count(phrase))
    hit = s.index(phrase)
    start = s.rfind('\n\n', 0, hit)+2
    end = hit
    for _ in range(paragraphs):
        end = s.find('\n\n', end)
        assert end >= 0
        if _ < paragraphs-1:
            while end < len(s) and s[end]=='\n': end += 1
    text = s[start:end]
    assert 0 < len(text) <= 4000, (n, phrase, len(text))
    locations.append({'docId':f'rfc{n}', 'passageId':pid, 'sourceId':f'ietf-rfc{n}',
      'sourceSha256':sha(s.encode()),'startByte':len(s[:start].encode()),'endByte':len(s[:end].encode()),
      'startUtf16':len(s[:start].encode('utf-16-le'))//2,'endUtf16':len(s[:end].encode('utf-16-le'))//2,
      'textSha256':sha(text.encode()),'extraction':'exact contiguous substring; no editing or normalization'})
    return {'id':pid,'text':text,'textSha256':sha(text.encode())}
# Each source contributes three passages. IDs convey source positions, never verdicts.
specs={
6749:[('Refresh tokens are credentials',1),('Unlike access tokens',1),('The client MUST NOT use more',1)],
6750:[('Clients MUST NOT use more',1),('Clients SHOULD make authenticated',1),('The authorization server MUST implement TLS.',1)],
4251:[('The User Authentication Protocol',2),("The server\'s policy MAY require",1),('The client sends a service request once',1)],
4252:[('The only REQUIRED authentication',1),('"password"              OPTIONAL',1),('the server SHOULD simply reject requests',1)],
3501:[('By convention, international mailbox',2),('If it is desired to export hierarchical mailbox',1),('Although a BINARY body encoding is defined',1)],
9051:[('In IMAP4rev2, mailbox names',2),('Mailbox names and message headers',1),('Removed the CHECK command.',1)],
5905:[('| MAXPOLL',1),('For kiss code RATE',1),('Kiss codes beginning with the ASCII character',1)],
8633:[('That said, a client MUST only accept',1),('If there are two sources of time',1),('If there is only one source of time',1)],
959:[('PASSIVE (PASV)',2),('The argument is a HOST-PORT specification',1),('RESTART (REST)',2)],
2428:[('MUST be 229.',2),('Upon receipt of an EPSV ALL',1),('it must do a three-way FTP transfer',1)],
3261:[('The ACK for a 2xx response',1),('A spiral is not an error condition',1),('Stateful Proxy: A logical entity',1)],
6026:[('set Timer M to 64*T1.',2),('set Timer L to 64*T1,',1),('The server transaction MUST NOT generate 2xx retransmissions',1)],
2131:[('DHCPRELEASE  -  Client to server',1),('defaults to (0.5 * duration_of_lease)',1),('If the lease expires before the client receives a DHCPACK',1)],
2132:[('9.11. Renewal (T1) Time Value',4),('9.12. Rebinding (T2) Time Value',4),('9.6. DHCP Message Type',3)],
4918:[('MKCOL creates a new collection resource',2),('A MKCOL request message may contain a message body.',1),('the\n   server MUST reject the request with 415',1)],
5689:[('The WebDAV MKCOL request is extended',2),('include "extended-mkcol" as a field',1),('If any one instruction',1)],
2045:[('"7bit data" refers',1),('"8bit data" refers',1),('"Binary data" refers',1)],
2046:[('Boundary delimiters must not appear',1),('[RFC 2045], no encoding other than',1),('An exact\n   match of the entire candidate line',1)],
5545:[('The "UID" itself MUST be a globally unique identifier.',2),('Lines of text SHOULD NOT',1),('When parsing a content line, folded lines MUST first be unfolded',1)],
7986:[('"UID" values MUST NOT',1),('Property Name:  NAME',5),('opaque identifiers for the "UID" value',1)]}
titles={6749:'The OAuth 2.0 Authorization Framework',6750:'OAuth 2.0 Bearer Token Usage',4251:'The SSH Protocol Architecture',4252:'The SSH Authentication Protocol',3501:'IMAP Version 4rev1',9051:'IMAP Version 4rev2',5905:'NTPv4 Protocol and Algorithms Specification',8633:'Network Time Protocol Best Current Practices',959:'File Transfer Protocol',2428:'FTP Extensions for IPv6 and NATs',3261:'SIP Session Initiation Protocol',6026:'Correct Transaction Handling for 2xx Responses to SIP INVITE Requests',2131:'Dynamic Host Configuration Protocol',2132:'DHCP Options and BOOTP Vendor Extensions',4918:'HTTP Extensions for Web Distributed Authoring and Versioning',5689:'Extended MKCOL for WebDAV',2045:'MIME Part One: Format of Internet Message Bodies',2046:'MIME Part Two: Media Types',5545:'iCalendar',7986:'New Properties for iCalendar'}
corpora={}
for split, families in registry['groups'].items():
    for family, nums in families.items():
        docs=[]
        for n in nums:
            ps=[passage(n,f'p{i+1}',phrase,count) for i,(phrase,count) in enumerate(specs[n])]
            docs.append({'id':f'rfc{n}','sourceId':f'ietf-rfc{n}','title':f'RFC {n}: {titles[n]}','url':f'https://www.rfc-editor.org/rfc/rfc{n}.txt','publisher':'RFC Editor','publishedAt':next(s['publishedAt'] for s in registry['sources'] if s['id']==f'ietf-rfc{n}'),'retrievedAt':'2026-11-09',
               'licenseOrUseBasis':'Public RFC excerpts, verbatim. Complete original notice retained in source snapshot. See sources.json.', 'textSha256':sha('\n\n'.join(p['text'] for p in ps).encode()),'passages':ps})
        corpus={'version':'text-evidence-corpus-v1','id':family+'-v2','documents':docs}
        corpora[family]=corpus
        save(ROOT/'public'/f'{family}-corpus.json',corpus)
# tuple: public claim, label, required bundles, private annotation.
def T(claim,label,refs,reason): return (claim,label,[refs],reason)
data={
'oauth-evidence':[
('routine', [T('The authorization server is required to issue a refresh token whenever it issues an access token.','refuted',['rfc6749/p1'],'Issuing refresh tokens is optional.'),T('A client may combine several client-authentication methods in one request.','refuted',['rfc6749/p3'],'Client authentication is limited to one method per request.')]),
('bridge',[T('A client may obtain a replacement access token using its refresh token, keep that refresh token away from resource servers, and present the access token to a resource server using the recommended Bearer Authorization header method.','supported',['rfc6749/p1','rfc6749/p2','rfc6750/p2'],'Connect refresh-token use and resource-access method across the two specifications.'),T('A client may transmit its bearer access token using two different bearer-token transport methods in the same resource request.','refuted',['rfc6750/p1'],'Token transport methods must not be combined.')])],
'ssh-evidence':[
('routine',[T('Every SSH authentication implementation must support publickey, and therefore every user must possess and use a public key.','refuted',['rfc4252/p1'],'Required implementation support does not imply every user has a key.'),T('The password authentication method is optional in the listed method-name requirements.','supported',['rfc4252/p2'],'The method-name table explicitly marks password OPTIONAL.')]),
('insufficient_or_sequence',[T('On a deployment named Birch, the local policy requires exactly a 4096-bit key for user Mia.','insufficient',[],'No Birch/Mia deployment policy is in the corpus.'),T('A server policy may require multiple authentication methods for some or all users.','supported',['rfc4251/p2'],'Local policy can require multiple authentication.')])],
'imap-evidence':[
('conflict',[T('For IMAP4rev2 mailbox naming, the IMAP4rev1 modified UTF-7 convention remains the mandatory encoding instead of Net-Unicode.','refuted',['rfc9051/p1'],'rev2 uses Net-Unicode; do not apply the rev1 convention to rev2.'),T('Under the IMAP4rev1 international naming convention, the ampersand character is represented by the two-octet sequence &-.','supported',['rfc3501/p1'],'The rev1 convention explicitly specifies &-.')]),
('bridge',[T('A migration must distinguish the rev1 modified UTF-7 convention from rev2 Net-Unicode naming; rev2 does not require modified UTF-7 support unless rev1 compatibility is desired.','supported',['rfc3501/p1','rfc9051/p1','rfc9051/p2'],'Version-specific naming plus the rev2 compatibility exception.'),T('For IMAP4rev2, INBOX is a case-insensitive special mailbox name.','supported',['rfc9051/p1'],'The naming section defines case-insensitive INBOX.')])],
'ntp-evidence':[
('conflict',[T('Because the base NTP specification lists a maximum poll exponent of 17, the supplied later best-current-practice permits blindly accepting any poll value advertised by a RATE packet.','refuted',['rfc8633/p1'],'The later KoD guidance forbids blindly accepting arbitrary values.'),T('The base parameter table gives MAXPOLL as 17, while the later RATE-specific guidance says its reasonable maximum should not exceed a poll value of 13.','supported',['rfc5905/p1','rfc8633/p1'],'General maximum and RATE-specific backoff guidance have different scopes.')]),
('insufficient_or_sequence',[T('Under the later KoD guidance, a client must validate the origin timestamp before accepting the packet, and an accepted RATE should increase the poll interval value so that polling becomes less frequent.','supported',['rfc8633/p1'],'Respect the validation-before-backoff sequence, despite the older wording about reducing the interval.'),T('For a client initially at poll value 6, the supplied documents determine that its first accepted RATE must set the value to exactly 7.','insufficient',[],'The exact increment mechanism is not specified.')])],
'ftp-evidence':[
('routine',[T('The base PASV command asks the server data-transfer process to listen on a data port and wait for a connection rather than initiate it.','supported',['rfc959/p1'],'PASV reverses which side initiates the data connection.'),T('The successful EPSV response uses code 229.','supported',['rfc2428/p1'],'The EPSV reply code must be 229.')]),
('conflict',[T('After an EPSV ALL command, the client may still use legacy PASV to set up a data connection in that same session.','refuted',['rfc2428/p2'],'EPSV ALL excludes all other setup commands, including PASV.'),T('If a client later needs a three-way transfer after issuing EPSV ALL, it must start a new FTP session.','supported',['rfc2428/p3'],'The extension explicitly requires a new session.')])],
'sip-evidence':[
('bridge',[T('An ACK for a 2xx response to INVITE is a separate transaction, and under the supplied correction the original client transaction must not generate that ACK on its own; its transaction user does so.','supported',['rfc3261/p1','rfc6026/p1'],'Combine base transaction scope with corrected ACK responsibility.'),T('The corrected client INVITE transaction sets Timer M to 64*T1 on entering Accepted, and terminates when that timer fires in Accepted.','supported',['rfc6026/p1'],'Timer M and its transition are in the corrected client-state rules.')]),
('insufficient_or_sequence',[T('For a deployment named Cedar, its administrator configured T1 to exactly 800 milliseconds.','insufficient',[],'No Cedar deployment configuration is supplied.'),T('The corrected INVITE client transaction generates ACKs to all 2xx responses by itself.','refuted',['rfc6026/p1'],'ACK generation belongs to the TU, not the transaction itself.')])],
'dhcp-evidence':[
('routine',[T('DHCPRELEASE relinquishes the client network address and cancels the remaining lease.','supported',['rfc2131/p1'],'The message table explicitly describes this effect.'),T('The renewal T1 option has code 58, length 4, and a 32-bit unsigned value measured in seconds.','supported',['rfc2132/p1'],'Option 58 describes T1 units and wire size.')]),
('bridge',[T('For an unmodified 3600-second lease using the default fractions before any recommended random fuzz, nominal T1 is 1800 seconds and nominal T2 is 3150 seconds; their respective option codes are 58 and 59.','supported',['rfc2131/p2','rfc2132/p1','rfc2132/p2'],'Calculate defaults and bind them to the option definitions; do not treat nominal times as exact post-fuzz timers.'),T('If the lease expires before a DHCPACK arrives, the client moves to INIT and must immediately stop other network processing.','supported',['rfc2131/p3'],'Lease expiry changes state and requires stopping other network processing.')])],
'webdav-evidence':[
('conflict',[T('For the supplied extended MKCOL specification, an XML request body with DAV:mkcol as its root is forbidden merely because the base method left body semantics undefined.','refuted',['rfc5689/p1'],'The extension expressly defines this XML request body.'),T('Base MKCOL must fail when its Request-URI already maps to a resource or when required ancestor collections do not exist.','supported',['rfc4918/p1'],'Base preconditions apply before new collection creation.')]),
('insufficient_or_sequence',[T('A particular server named Juniper supports extended-mkcol; the only deployment fact supplied here is that it accepts ordinary MKCOL.','insufficient',[],'Ordinary MKCOL acceptance alone does not supply Juniper extension support.'),T('A server supporting the extension must advertise extended-mkcol in the DAV response header to OPTIONS on a URI that supports it.','supported',['rfc5689/p2'],'The extension defines the capability advertisement and its URI scope.')])],
'mime-evidence':[
('routine',[T('7bit data excludes both NUL octets and octets with decimal values greater than 127.','supported',['rfc2045/p1'],'Both restrictions are explicit.'),T('A multipart boundary delimiter must not exceed 70 characters, excluding its two leading hyphens.','supported',['rfc2046/p1'],'The limit excludes the leading hyphens.')]),
('bridge',[T('8bit data can include octets above 127 but excludes NUL and retains the stated short-line limit; the enclosing multipart entity itself is limited to the 7bit, 8bit, or binary transfer encodings.','supported',['rfc2045/p2','rfc2046/p2'],'Connect the data class definition to the multipart transfer-encoding restriction.'),T('A complete multipart entity may be given base64 Content-Transfer-Encoding under the supplied multipart rule.','refuted',['rfc2046/p2'],'The enclosing multipart rule allows only 7bit, 8bit, or binary, although parts can differ.')])],
'calendar-evidence':[
('conflict',[T('After applying the supplied UID update, it remains acceptable to put identifying user, host, or domain information into a UID simply because the earlier recommendation mentioned a host/domain-based construction.','refuted',['rfc7986/p1'],'The later update explicitly prohibits identifying information.'),T('The UID update recommends hex-encoded random UUID values.','supported',['rfc7986/p1'],'A recommendation, not a requirement to use that exact generator.')]),
('insufficient_or_sequence',[T('The iCalendar rules recommend folding lines longer than 75 octets excluding the break, and require folded content lines to be unfolded before parsing.','supported',['rfc5545/p2','rfc5545/p3'],'Distinguish SHOULD length guidance from MUST parsing order.'),T('The deployed calendar instance named Rowan has the display name Team Holidays in its NAME property.','insufficient',[],'No Rowan calendar object is provided; examples do not identify this deployment.')])]
}
gold={'version':'need-evidence-gold-v2','review':'same implementation agent source review; no independent human review; no model pre-runs','tasks':{}}
dataset={'version':'need-evidence-dataset-v2','review':'developer-verified; semantic final-answer review still required after batch sealing','D':[],'E':[],'history':[],
 'construction':'Preselected 10 source lineages, 2 tasks each, 2 public targets per task; no single-agent error-based selection or paid model pre-runs.',
 'scope':'Local RFC excerpt evidence tasks; shared genre and author-created templates. Not official course closed set or a public benchmark.'}
for split,families in registry['groups'].items():
    for family in families:
        for index,(kind,targets) in enumerate(data[family],1):
            tid=f'ne2-{family}-{index:02d}'
            c=corpora[family]
            task={'version':'text-evidence-task-v1','id':tid,'family':family,'split':'dev' if split=='D' else 'test',
             'prompt':'Assess each claim for an implementation review using only the complete supplied frozen excerpt corpus. Combine sources where needed, distinguish versions and scopes, and give evidence and an explanation for each public target. Do not assume facts about a named deployment that are not supplied.',
             'targets':[{'id':f't{i+1}','question':t[0]} for i,t in enumerate(targets)],'corpusId':c['id'],'corpusSha256':sha(canonical(c).encode()),'asOf':'2026-11-09',
             'decisionRules':'Judge only the listed original-version excerpts. A composite claim is supported only when all necessary parts follow; it is refuted if a necessary part is contradicted, otherwise insufficient. Explicitly named version/scope governs. For an explicitly updated feature, the supplied later extension or correction governs that feature, while compatible base rules still apply. No outside specifications, errata or real deployment facts may be assumed. Missing deployment evidence means insufficient, not false. Real compatible background citations are allowed; they do not substitute for necessary evidence.',
             'limits':{'logicalCalls':20,'wallTimeMs':600000}}
            taskPath=ROOT/'public'/f'{tid}-task.json';save(taskPath,task)
            corpusPath=ROOT/'public'/f'{family}-corpus.json'
            dataset[split].append({'taskId':tid,'family':family,'type':kind,'taskPath':str(taskPath.relative_to(REPO)),'corpusPath':str(corpusPath.relative_to(REPO)), 'sourceIds':[d['sourceId'] for d in c['documents']]})
            allrefs=[f"{d['id']}/{p['id']}" for d in c['documents'] for p in d['passages']]
            gold['tasks'][tid]={f't{i+1}':{'label':t[1],'bundles':t[2],'necessaryFacts':t[3], 'allPublicRefs':allrefs,
                'reviewRule':'Necessary evidence bundle plus correct label; manually inspect explanation and additional references against exact original spans. A real compatible extra reference is allowed. Unknown alternative necessary evidence goes to anonymous review, never silently added during live execution.'} for i,t in enumerate(targets)}
for split,total in [('D',8),('E',12)]:
    assert len(dataset[split])==total
    counts={k:sum(t['type']==k for t in dataset[split]) for k in ['routine','bridge','conflict','insufficient_or_sequence']}
    assert len(set(counts.values()))==1, counts
save(ROOT/'passage-locations-private.json',{'version':'need-evidence-locations-v2','locations':locations})
save(ROOT/'dataset.json',dataset)
save(REPO/'evaluation/scorers/need-evidence-gold-v2.json',gold)
print(f"Built D={len(dataset['D'])}, E={len(dataset['E'])}, passages={len(locations)}; not yet finally frozen.")
