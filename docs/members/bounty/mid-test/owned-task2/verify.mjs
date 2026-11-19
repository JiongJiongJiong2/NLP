import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const [source, output] = process.argv.slice(2).map(p => resolve(p));
const { chromium } = createRequire(import.meta.url)(process.env.COURSE_PLAYWRIGHT || 'playwright');
const root = await mkdtemp(join(tmpdir(),'room-dashboard-'));
await cp(source,root,{recursive:true});
await mkdir(join(root,'data'),{recursive:true});
await cp(join(output,'store.json'),join(root,'data/store.json'));
const {bookings} = JSON.parse(await readFile(join(output,'store.json')));
const {rooms} = JSON.parse(await readFile(join(output,'api-receipts.json')));
const fixture = JSON.parse(await readFile(new URL('../software-cases.json',import.meta.url)))['task-2'];
const port = 43188;
const server = spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','inherit']});
let browser;
const report = {source,rangeResults:[],errors:[]};
try {
  await Promise.race([once(server.stdout,'data'),once(server,'exit').then(()=>{throw Error('Startup failed')})]);
  browser = await chromium.launch({channel:'chrome'});
  report.browser = browser.version();
  const page = await browser.newPage({viewport:{width:1400,height:1000}});
  page.on('pageerror',err=>report.errors.push(err.message));
  await page.goto('http://127.0.0.1:'+port);
  for (const [from,to] of [fixture.range1,fixture.range2]) {
    await page.locator('#dFrom').fill(from);
    await page.locator('#dTo').fill(to);
    const updated = page.waitForResponse(r=>r.url().endsWith('/api/dashboard?from='+from+'&to='+to));
    await page.locator('#runDash').click();
    assert.equal((await updated).status(),200);
    await page.locator('#dashMsg').filter({hasText:from+' to '+to}).waitFor();
    const scoped = bookings.filter(b=>b.date>=from && b.date<=to);
    const active = scoped.filter(b=>b.status==='active');
    const cancelled = scoped.filter(b=>b.status==='cancelled');
    const minutes = rows => rows.reduce((sum,b)=>sum+b.endMin-b.startMin,0);
    const expected = {roomBars:{},timeBars:{},dayBars:{},timeOfDayBars:{},cancelSummary:{}};
    if(cancelled.length) expected.cancelSummary['All rooms']=String(cancelled.length);
    for (const {id,name} of rooms) {
      const group=active.filter(b=>b.roomId===id);
      expected.roomBars[name]=String(group.length);
      expected.timeBars[name]=minutes(group)/60+' h';
      const count=cancelled.filter(b=>b.roomId===id).length;
      if(count) expected.cancelSummary[name]=String(count);
    }
    for(const date of new Set(active.map(b=>b.date))) {
      const group=active.filter(b=>b.date===date);
      expected.dayBars[date]=group.length+' ('+minutes(group)/60+' h)';
    }
    for(const time of new Set(active.map(b=>b.start))) expected.timeOfDayBars[time]=String(active.filter(b=>b.start===time).length);
    const result={from,to,expected,observed:{},zeroWidthBars:[]};
    report.rangeResults.push(result);
    for(const section of Object.keys(expected)){
      const rows=await page.locator('#'+section+' .bar-row').evaluateAll(nodes=>nodes.map(n=>({
        label:n.querySelector('.name').textContent,value:n.querySelector('.val').textContent,width:n.querySelector('.bar-fill').getBoundingClientRect().width
      })));
      result.observed[section]=Object.fromEntries(rows.map(r=>[r.label,r.value]));
      result.zeroWidthBars.push(...rows.filter(r=>parseFloat(r.value)>0 && !r.width).map(r=>section+' '+r.label));
      assert.deepEqual(result.observed[section],expected[section]);
    }
    const kpis=await page.locator('#kpis .kpi').evaluateAll(nodes=>Object.fromEntries(nodes.map(n=>[n.querySelector('.l').textContent,n.querySelector('.v').textContent])));
    result.kpis=kpis;
    assert.equal(Number(kpis.Bookings),active.length);
    assert.equal(Number(kpis['Reserved hours']),minutes(active)/60);
    assert.equal(Number(kpis.Cancellations),cancelled.length);
    if(!cancelled.length) assert.match(await page.locator('#cancelSummary').innerText(),/no cancellations/i);
    await page.locator('.card').filter({has:page.locator('#dashBody')}).screenshot({path:join(output,from+'.png')});
  }
  assert.deepEqual(report.errors,[]);
  assert.deepEqual(report.rangeResults.flatMap(r=>r.zeroWidthBars),[]);
  report.passed=true;
} finally {
  await writeFile(join(output,'chrome-results.json'),JSON.stringify(report,null,2));
  await browser?.close();
  server.kill();
}
