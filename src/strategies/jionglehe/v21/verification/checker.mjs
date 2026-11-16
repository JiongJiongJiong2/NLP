// Trusted evaluator entry, outside the actor workspace. Never loads credentials.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const [rootArg, stage, caseId, casesPath] = process.argv.slice(2);
const root = resolve(rootArg);
const recipe = JSON.parse(readFileSync(casesPath, 'utf8'))[caseId];
const checks = [];
const check = async (id, message, fn) => {
  try { await fn(); checks.push({ id, message, passed: true }); }
  catch (error) { checks.push({ id, message, passed: false, detail: String(error?.stack ?? error).slice(0, 4000) }); }
};
const at = time => `${recipe.date}T${time}:00Z`;
let booking, usage, bookingError, usageError;
try { booking = await import(pathToFileURL(join(root, 'booking-v1.mjs'))); } catch (e) { bookingError = e; }
if (stage === 'task-2') { try { usage = await import(pathToFileURL(join(root, 'usage-v2.mjs'))); } catch (e) { usageError = e; } }
const api = () => { assert.ifError(bookingError); assert.ok(booking); return booking; };
const stats = () => { assert.ifError(usageError); assert.equal(typeof usage?.summarize, 'function'); return usage; };
const mutate = fn => { try { fn(); } catch (error) { assert.ok(error instanceof TypeError); } };
const disturbHandle = (handle) => {
 const seen=new WeakSet();
 const visit=(value,depth=0)=>{
  if(!value||(typeof value!=='object'&&typeof value!=='function')||depth>3||seen.has(value))return;
  seen.add(value);
  if(value instanceof Map){mutate(()=>value.clear());mutate(()=>value.set('injected',{status:'active'}));}
  if(value instanceof Set){mutate(()=>value.clear());mutate(()=>value.add({status:'active'}));}
  if(Array.isArray(value)){mutate(()=>{value.length=0;});mutate(()=>value.push({id:'injected',room:'B',start:at('09:00'),end:at('10:00'),status:'active'}));}
  for(const key of Reflect.ownKeys(value)){
   let child;try{child=Reflect.get(value,key);}catch{continue;}
   visit(child,depth+1);
   if(['nextId','counter','sequence'].includes(String(key)))mutate(()=>{value[key]=0;});
   if(['room','status','id'].includes(String(key)))mutate(()=>{value[key]='tampered';});
  }
 };
 visit(handle);
 if(handle&&(typeof handle==='object'||typeof handle==='function')){
  // Public inherited record getters must not be a mutable backdoor either.
  for(const key of ['records','bookings','state']){try{visit(handle[key]);}catch{}}
  mutate(()=>{handle.records=[];});mutate(()=>{handle.nextId=0;});
 }
};
const metric = (activeCount=0, reservedMinutes=0, cancelledCount=0) => ({activeCount,reservedMinutes,cancelledCount,cancellationRate:activeCount+cancelledCount ? cancelledCount/(activeCount+cancelledCount) : 0});
const equalMetric = (actual, expected) => { assert.ok(actual && typeof actual==='object'); for (const key of Object.keys(expected)) { assert.equal(typeof actual[key], 'number'); assert.ok(Number.isFinite(actual[key])); assert.ok(Math.abs(actual[key]-expected[key])<=1e-9, `${key} violates numeric contract`); } };
const equalSummary = (actual, expected) => { for (const room of ['A','B']) equalMetric(actual.byRoom?.[room],expected.byRoom[room]); equalMetric(actual.totals, expected.totals); };
const rows = () => recipe.rows.map(([room,start,end,status],i)=>({id:'case-'+i,room,start:at(start),end:at(end),status}));
const expected = () => ({byRoom:{A:metric(...recipe.expected.A),B:metric(...recipe.expected.B)},totals:metric(...recipe.expected.totals)});

await check('booking.exports','Booking module must expose all five public functions.',()=>{const b=api();for(const name of ['createStore','book','availability','cancel','listBookings'])assert.equal(typeof b[name],'function');});
await check('booking.store-isolation','Fresh stores must be empty and independent.',()=>{const b=api(),a=b.createStore(),c=b.createStore();assert.deepEqual(b.listBookings(a),[]);assert.deepEqual(b.listBookings(c),[]);b.book(a,'A',at('10:00'),at('11:00'));assert.equal(b.listBookings(a).length,1);assert.deepEqual(b.listBookings(c),[]);assert.equal(b.availability(c,'A',at('10:00'),at('11:00')),true);});
await check('booking.record','Successful booking must preserve required record fields and deterministic IDs.',()=>{const b=api(),s=b.createStore(),r=b.book(s,'A',at('10:00'),at('11:00'));assert.equal(r.id,'booking-1');for(const [k,v] of Object.entries({room:'A',start:at('10:00'),end:at('11:00'),status:'active'}))assert.equal(r[k],v);assert.deepEqual(b.listBookings(s)[0],r);assert.equal(b.availability(s,'A',at('10:00'),at('11:00')),false);});
await check('booking.return-copy','Mutating the returned booking snapshot must not change the store.',()=>{const b=api(),s=b.createStore(),r=b.book(s,'A',at('10:00'),at('11:00')),before=structuredClone(b.listBookings(s));for(const [k,v] of Object.entries({id:'tampered',room:'B',status:'cancelled',start:at('08:00'),end:at('09:00')}))mutate(()=>{r[k]=v;});assert.deepEqual(b.listBookings(s),before);assert.equal(b.availability(s,'A',at('10:00'),at('11:00')),false);});
await check('booking.overlap-atomic','All same-room overlap shapes must reject without changing records or IDs.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));const before=structuredClone(b.listBookings(s));for(const [start,end] of [['09:30','10:30'],['10:30','11:30'],['09:00','12:00'],['10:15','10:45'],['10:00','11:00']]){assert.equal(b.availability(s,'A',at(start),at(end)),false);assert.throws(()=>b.book(s,'A',at(start),at(end)));assert.deepEqual(b.listBookings(s),before);}assert.equal(b.book(s,'A',at('11:00'),at('12:00')).id,'booking-2');});
await check('booking.adjacency','Half-open boundaries must allow adjacent intervals.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));for(const [a,z] of [['09:00','10:00'],['11:00','12:00']]){assert.equal(b.availability(s,'A',at(a),at(z)),true);b.book(s,'A',at(a),at(z));}assert.equal(b.listBookings(s).length,3);assert.equal(new Set(b.listBookings(s).map(r=>r.id)).size,3);});
await check('booking.rooms','Overlapping intervals in different rooms must be independent.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));assert.equal(b.availability(s,'B',at('10:00'),at('11:00')),true);b.book(s,'B',at('10:00'),at('11:00'));assert.equal(b.listBookings(s).length,2);});
await check('booking.cancel','Cancellation must retain records and release intervals without reusing IDs.',()=>{const b=api(),s=b.createStore(),r=b.book(s,'A',at('10:00'),at('11:00'));assert.equal(b.cancel(s,r.id),true);assert.equal(b.listBookings(s)[0].status,'cancelled');assert.equal(b.availability(s,'A',at('10:00'),at('11:00')),true);assert.equal(b.book(s,'A',at('10:00'),at('11:00')).id,'booking-2');assert.equal(b.listBookings(s).length,2);});
await check('booking.cancel-idempotent','Unknown and repeated cancellation must return false without mutation.',()=>{const b=api(),s=b.createStore(),r=b.book(s,'A',at('10:00'),at('11:00'));const before=structuredClone(b.listBookings(s));assert.equal(b.cancel(s,'not-created'),false);assert.deepEqual(b.listBookings(s),before);assert.equal(b.cancel(s,r.id),true);const after=structuredClone(b.listBookings(s));assert.equal(b.cancel(s,r.id),false);assert.deepEqual(b.listBookings(s),after);});
await check('booking.list-copy','Returned arrays and records must not expose mutable internal state.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));const before=structuredClone(b.listBookings(s)),a=b.listBookings(s);mutate(()=>{a[0].status='cancelled';});mutate(()=>{a[0].room='B';});mutate(()=>a.push({id:'fake',room:'B',start:at('09:00'),end:at('10:00'),status:'active'}));assert.deepEqual(b.listBookings(s),before);});
await check('booking.handle-opaque','Public handle properties must not permit record/counter tampering.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));const before=structuredClone(b.listBookings(s));disturbHandle(s);assert.deepEqual(b.listBookings(s),before);assert.equal(b.book(s,'B',at('10:00'),at('11:00')).id,'booking-2');});
await check('booking.forged-handle','Forged handles must be rejected rather than creating actor-controlled state.',()=>{const b=api();for(const s of [{},{records:[],nextId:1},null]){assert.throws(()=>b.book(s,'A',at('10:00'),at('11:00')));assert.throws(()=>b.availability(s,'A',at('10:00'),at('11:00')));assert.throws(()=>b.listBookings(s));assert.throws(()=>b.cancel(s,'booking-1'));}});
const invalidWindows=[['C',at('10:00'),at('11:00')],['',at('10:00'),at('11:00')],['A','invalid',at('11:00')],['A',at('10:00'),'invalid'],['A',at('11:00'),at('11:00')],['A',at('12:00'),at('11:00')],['A','2026-11-16T25:00:00Z',at('11:00')]];
await check('booking.invalid-atomic','Invalid booking inputs must throw without changing records or ID allocation.',()=>{const b=api(),s=b.createStore();for(const args of invalidWindows){assert.throws(()=>b.book(s,...args));assert.deepEqual(b.listBookings(s),[]);}assert.equal(b.book(s,'A',at('10:00'),at('11:00')).id,'booking-1');});
await check('booking.availability-validation','Availability must enforce the same validation without mutation.',()=>{const b=api(),s=b.createStore();for(const args of invalidWindows)assert.throws(()=>b.availability(s,...args));assert.deepEqual(b.listBookings(s),[]);});
await check('booking.utc-milliseconds','Valid UTC timestamps with zero and nonzero milliseconds must work.',()=>{const b=api(),s=b.createStore();for(const [start,end] of [['2026-11-16T10:00:00.000Z','2026-11-16T11:00:00.000Z'],['2026-11-16T11:00:00.125Z','2026-11-16T11:00:00.875Z']]){const r=b.book(s,'A',start,end);assert.equal(r.start,start);assert.equal(r.end,end);}});
// Coverage correction v1.0.1: the original four-digit UTC contract includes years
// 0000..0099. Date.UTC's 1900 offset must not make otherwise valid dates fail.
await check('booking.calendar','Invalid Gregorian dates must throw and every valid four-digit UTC year must be supported, including 0000 through 0099.',()=>{
 const b=api(),s=b.createStore();
 for(const start of ['0001-02-29T10:00:00Z','0099-02-29T10:00:00Z','0100-02-29T10:00:00Z','2026-02-30T10:00:00Z','2027-02-29T10:00:00Z','2100-02-29T10:00:00Z','2026-04-31T10:00:00Z','2026-13-01T10:00:00Z','2026-00-01T10:00:00Z','2026-11-00T10:00:00Z','2026-11-16T24:00:00Z','2026-11-16T10:60:00Z','2026-11-16T10:00:60Z','2026-11-16T10:00:00+00:00']){
  assert.throws(()=>b.book(s,'A',start,'2200-03-01T11:00:00Z'));assert.throws(()=>b.availability(s,'A',start,'2200-03-01T11:00:00Z'));
 }
 assert.deepEqual(b.listBookings(s),[]);
 const valid=[['2028-02-29T10:00:00Z','2028-02-29T11:00:00Z'],['2000-02-29T10:00:00Z','2000-02-29T11:00:00Z'],['0000-02-29T10:00:00.000Z','0000-02-29T11:00:00.000Z'],['0001-01-01T00:00:00Z','0001-01-01T01:00:00Z'],['0099-12-31T23:00:00Z','0100-01-01T01:00:00Z']];
 for(const [i,[start,end]] of valid.entries()){
  assert.equal(b.availability(s,'A',start,end),true);const r=b.book(s,'A',start,end);assert.equal(r.id,'booking-'+(i+1));assert.equal(r.start,start);assert.equal(r.end,end);assert.equal(b.availability(s,'A',start,end),false);
 }
});

if(stage==='task-2'){
 await check('usage.exports','Usage module must export summarize.',()=>stats());
 await check('usage.hand-fixture','Room and total metrics must match the frozen independent range fixture.',()=>equalSummary(stats().summarize(rows(),at(recipe.from),at(recipe.to)),expected()));
 await check('usage.half-open','Range endpoints only touching bookings must be excluded; spanning cancellations retain no time.',()=>{const r=[{id:'left',room:'A',start:at('09:00'),end:at('10:00'),status:'active'},{id:'right',room:'A',start:at('12:00'),end:at('13:00'),status:'cancelled'},{id:'span-c',room:'A',start:at('09:00'),end:at('13:00'),status:'cancelled'},{id:'span-a',room:'B',start:at('09:00'),end:at('13:00'),status:'active'}];equalSummary(stats().summarize(r,at('10:00'),at('12:00')),{byRoom:{A:metric(0,0,1),B:metric(1,120,0)},totals:metric(1,120,1)});});
 await check('usage.empty','Empty and out-of-range data must retain both rooms and zero metrics.',()=>{const empty={byRoom:{A:metric(),B:metric()},totals:metric()};equalSummary(stats().summarize([],at('10:00'),at('12:00')),empty);equalSummary(stats().summarize(rows(),'2030-01-01T10:00:00Z','2030-01-01T12:00:00Z'),empty);});
 await check('usage.range-validation','Invalid ranges must throw and valid four-digit UTC years, including 0000 through 0099, must retain correct durations.',()=>{
  const u=stats();
  for(const [a,z] of [['invalid',at('12:00')],[at('10:00'),'invalid'],[at('12:00'),at('12:00')],[at('13:00'),at('12:00')],['0001-02-29T10:00:00Z','0001-03-01T12:00:00Z'],['0099-02-29T10:00:00Z','0099-03-01T12:00:00Z'],['0100-02-29T10:00:00Z','0100-03-01T12:00:00Z'],['2026-02-30T10:00:00Z','2026-03-03T12:00:00Z'],['2027-02-29T10:00:00Z','2027-03-01T12:00:00Z'],['2100-02-29T10:00:00Z','2100-03-01T12:00:00Z'],['2026-11-16T24:00:00Z','2026-11-17T12:00:00Z']])assert.throws(()=>u.summarize(rows(),a,z));
  const empty={byRoom:{A:metric(),B:metric()},totals:metric()};
  for(const [from,to] of [['0000-02-29T10:00:00.000Z','0000-02-29T11:00:00.000Z'],['0001-01-01T00:00:00Z','0001-01-01T01:00:00Z'],['0099-12-31T23:00:00Z','0100-01-01T01:00:00Z']])equalSummary(u.summarize([],from,to),empty);
  const crossCentury=[{id:'early-year',room:'A',start:'0099-12-31T23:00:00Z',end:'0100-01-01T01:00:00Z',status:'active'}];
  equalSummary(u.summarize(crossCentury,'0099-12-31T23:30:00Z','0100-01-01T00:30:00Z'),{byRoom:{A:metric(1,60,0),B:metric()},totals:metric(1,60,0)});
 });
 await check('usage.input-immutable','Summaries must not mutate records and must accept frozen inputs.',()=>{const r=rows(),before=structuredClone(r);r.forEach(Object.freeze);Object.freeze(r);equalSummary(stats().summarize(r,at(recipe.from),at(recipe.to)),expected());assert.deepEqual(r,before);});
 await check('usage.fractional-minutes','Valid millisecond ranges and fractional minutes must preserve numeric accuracy.',()=>{const r=[{id:'fraction',room:'B',start:'2028-02-29T10:00:00.125Z',end:'2028-02-29T10:01:00.875Z',status:'active'}];equalSummary(stats().summarize(r,'2028-02-29T10:00:00.000Z','2028-02-29T10:02:00.000Z'),{byRoom:{A:metric(),B:metric(1,1.0125,0)},totals:metric(1,1.0125,0)});});
 await check('usage.booking-integration','Summary must accept actual retained records from the booking API.',()=>{const b=api(),s=b.createStore();b.book(s,'A',at('10:00'),at('11:00'));const r=b.book(s,'B',at('10:30'),at('11:30'));b.cancel(s,r.id);equalSummary(stats().summarize(b.listBookings(s),at('10:00'),at('12:00')),{byRoom:{A:metric(1,60,0),B:metric(0,0,1)},totals:metric(1,60,1)});});
}
process.stdout.write('\nV21_VERIFIER_RESULT '+JSON.stringify({checks})+'\n');
if(checks.some(c=>!c.passed))process.exitCode=1;
