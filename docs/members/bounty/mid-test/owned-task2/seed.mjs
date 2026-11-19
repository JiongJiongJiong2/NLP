import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
const [source, output] = process.argv.slice(2).map(p => resolve(p));
const temp = await mkdtemp(join(tmpdir(), 'room-booking-seed-'));
await cp(source, temp, { recursive: true });
const port = 43187;
const base = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, ['server.mjs'], { cwd: temp, env: { ...process.env, PORT: String(port) }, stdio: ['ignore','pipe','inherit'] });
const fixture = JSON.parse(await readFile(new URL('../software-cases.json', import.meta.url)))['task-2'];
const receipts = [];
try {
  await Promise.race([once(server.stdout,'data'), once(server,'exit').then(() => { throw Error('Startup failed'); })]);
  const rooms = (await (await fetch(base+'/api/config')).json()).config.rooms;
  async function post(path, input) {
    const response = await fetch(base + path, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(input) });
    const body = await response.json();
    assert.equal(response.status,200);
    assert.equal(body.ok,true);
    receipts.push({path,input,status:response.status,data:body.data});
    return body.data;
  }
  for (const [i, { room, status, ...interval }] of fixture.setups.entries()) {
    const data = await post('/api/book',{roomId:rooms[room==='first'?0:1].id,...interval,title:'Audit '+(i+1),bookedBy:'Independent QA'});
    if (status==='cancelled') await post('/api/cancel',{bookingId:data.booking.id});
  }
  await cp(join(temp,'data/store.json'),join(output,'store.json'));
  await writeFile(join(output,'api-receipts.json'), JSON.stringify({source,rooms,receipts},null,2));
} finally {
  server.kill();
}
