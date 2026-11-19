import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, type Page } from 'playwright-core';
import { browserAvailable } from '../src/strategies/mediator/browser-acceptance.js';
import { sha256 } from '../src/scenarios/pack.js';

const paths = process.argv.slice(2);
if (!paths.length) throw Error('Supply one or more standalone booking HTML files');
const browser = await chromium.launch({executablePath:browserAvailable(),headless:true,chromiumSandbox:true});
try {
  for (const path of paths) {
    const html = readFileSync(path);
    const results: {name:string; passed:boolean; detail?:string}[] = [];
    async function probe(name:string, run:(p:Page, as:(name:string)=>void)=>Promise<void>) {
      const ctx = await browser.newContext({serviceWorkers:'block',acceptDownloads:false});
      try {
        await ctx.route('**/*', route => route.request().url() === 'http://mediator.test/booking.html'
          ? route.fulfill({body:html,contentType:'text/html',headers:{'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'"}})
          : route.abort());
        await ctx.routeWebSocket('**/*', socket => socket.close());
        const page = await ctx.newPage();
        page.setDefaultTimeout(2000);
        let actor = 'Alice';
        page.on('dialog', dialog => { void dialog.accept(dialog.type() === 'prompt' ? actor : undefined); });
        await page.goto('http://mediator.test/booking.html');
        await run(page, owner => {actor = owner;});
        results.push({name,passed:true});
      } catch(error) {
        results.push({name,passed:false,detail:String(error instanceof Error ? error.message : error).slice(0,350)});
      } finally { await ctx.close(); }
    }
    async function slot(p:Page, room='A', start='09:00', end='10:00') {
      await p.locator('#room').selectOption(room);
      await p.locator('#date').fill('2026-12-03');
      await p.locator('#start').fill(start);
      await p.locator('#end').fill(end);
    }
    const book = (p:Page) => p.getByRole('button',{name:'Book Room',exact:true}).click();
    const cancel = (p:Page) => p.getByRole('button',{name:'Cancel Booking',exact:true}).click();
    const rows = (p:Page, owner:string) => p.locator('#bookingTable tbody tr').filter({hasText:owner});
    const active = (p:Page, owner:string) => rows(p,owner).filter({hasNotText:/cancelled|canceled/i});
    const cancelled = (p:Page, owner:string) => rows(p,owner).filter({hasText:/cancelled|canceled/i});
    async function first(p:Page) {
      await slot(p); await book(p); assert.equal(await active(p,'Alice').count(),1,'initial Alice booking');
    }
    for (const [name,start,end] of ([['identical','09:00','10:00'],['enclosing','08:30','10:30'],['partial','09:30','10:30']] as const)) {
      await probe('Reject '+name+' overlap',async(p,as)=>{
        await first(p); as('Bob'); await slot(p,'A',start,end); await book(p);
        assert.equal(await rows(p,'Bob').count(),0,'overlapping Bob rows'); assert.equal(await active(p,'Alice').count(),1);
      });
    }
    await probe('Adjacent slot and independent room',async(p,as)=>{
      await first(p); as('Bob'); await slot(p,'A','10:00','11:00'); await book(p);
      assert.equal(await active(p,'Bob').count(),1); as('Carol'); await slot(p,'B'); await book(p);
      assert.equal(await active(p,'Carol').count(),1);
    });
    await probe('Reject cancellation by a different user',async(p,as)=>{
      await first(p); as('Bob'); await cancel(p); assert.equal(await active(p,'Alice').count(),1,'Alice still active');
    });
    await probe('Cancel, rebook and retain both rows after refresh',async(p,as)=>{
      await first(p); await cancel(p); assert.equal(await cancelled(p,'Alice').count(),1,'visible cancelled Alice row');
      as('Bob'); await slot(p); await book(p); assert.equal(await active(p,'Bob').count(),1,'Bob can rebook');
      await p.reload(); assert.equal(await active(p,'Bob').count(),1); assert.equal(await cancelled(p,'Alice').count(),1);
    });
    await probe('Legacy active record blocks booking and can be cancelled',async(p,as)=>{
      await p.evaluate(()=>localStorage.setItem('bookings',JSON.stringify([{room:'A',date:'2026-12-03',start:'09:00',end:'10:00',user:'Alice'}])));
      await p.reload(); assert.equal(await active(p,'Alice').count(),1); as('Bob'); await slot(p); await book(p);
      assert.equal(await rows(p,'Bob').count(),0); as('Alice'); await cancel(p); assert.equal(await cancelled(p,'Alice').count(),1);
    });
    console.log(JSON.stringify({path,sha256:sha256(html),passed:results.filter(r=>r.passed).length,total:results.length,results}));
  }
} finally { await browser.close(); }
