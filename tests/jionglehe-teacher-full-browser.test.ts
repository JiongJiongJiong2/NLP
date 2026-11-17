import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { BrowserBroker } from '../src/strategies/jionglehe/teacher-full/browser.js';

test('browser tools reject unregistered services before launching or performing any action', async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-browser-denied-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const broker = new BrowserBroker({ evidenceRoot: root, services: () => [] });
  await assert.rejects(broker.run('qa', { serviceId: 'foreign-run', actions: [] }), /registered/);
  assert.equal(broker.records().length, 0);
  assert.equal(readdirSync(root).length, 0);
});

test('browser navigation cannot escape a registered run application', async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-browser-origin-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const broker = new BrowserBroker({ evidenceRoot: root, services: () => [{ id: 'owned', url: 'http://127.0.0.1:45678/', agentId: 'dev' }] });
  await assert.rejects(broker.run('qa', { serviceId: 'owned', path: 'http://127.0.0.1:45679/', actions: [] }), /escaped/);
  assert.equal(broker.records().length, 0);
});

test('closed browser brokers cannot reopen a browser or accept a new run', async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-browser-closed-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const broker = new BrowserBroker({ evidenceRoot: root, services: () => [] });
  await broker.close();
  await assert.rejects(broker.run('qa', { serviceId: 'foreign', actions: [] }), /closed/);
  assert.equal(broker.records().length, 0);
});

test('real browser tool executes caller-specified interactions and preserves failed assertions', {
  skip: process.env.TEACHER_BROWSER_INTEGRATION !== '1',
}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'teacher-browser-real-'));
  let documentVersion = 'initial';
  let foreignRequests = 0;
  const foreign = createServer((_request, response) => { foreignRequests++; response.end('forbidden'); });
  foreign.on('upgrade', (_request, socket) => { foreignRequests++; socket.destroy(); });
  await new Promise<void>(done => foreign.listen(0, '127.0.0.1', done));
  const foreignAddress = foreign.address();
  assert(foreignAddress && typeof foreignAddress === 'object');
  const server = createServer((_request, response) => {
    response.writeHead(200, { 'Content-Type': 'text/html' });
    response.end('<!doctype html><title>Offline browser fixture</title><input id="name"><button onclick="document.querySelector(\'#out\').textContent=document.querySelector(\'#name\').value">Apply</button><p id="out">empty</p><p id="version">' + documentVersion + '</p>');
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  const address = server.address();
  assert(address && typeof address === 'object');
  const broker = new BrowserBroker({ evidenceRoot: root, services: () => [{ id: 'fixture', url: `http://127.0.0.1:${address.port}/`, agentId: 'dev' }] });
  t.after(async () => {
    await broker.close();
    server.closeAllConnections();
    foreign.closeAllConnections();
    await new Promise<void>(done => server.close(() => done()));
    await new Promise<void>(done => foreign.close(() => done()));
    rmSync(root, { recursive: true, force: true });
  });
  const tool = broker.tools('qa')[0]!;
  const inspected = await broker.run('qa', { serviceId: 'fixture', actions: [{ kind: 'text', selector: '#out' }] });
  assert.equal(inspected.passed, null);
  assert.equal(inspected.assertions, 0);
  const observed = await tool.execute('fixture-agent-call', { serviceId: 'fixture', actions: [
    { kind: 'fill', selector: '#name', value: 'agent selected value' }, { kind: 'click', selector: 'button' },
    { kind: 'assert_text', selector: '#out', value: 'agent selected value' },
    { kind: 'assert_json', script: 'document.querySelector("#out").textContent', expected: 'agent selected value' },
  ] });
  const passed = observed.details as { agentId: string; passed: boolean; assertions: number };
  assert.equal(passed.agentId, 'qa');
  assert.equal(passed.passed, true);
  assert.equal(passed.assertions, 2);
  const failed = await broker.run('qa', { serviceId: 'fixture', actions: [{ kind: 'assert_text', selector: '#out', value: 'wrong expected value' }] });
  assert.equal(failed.execution, 'failed');
  assert.equal(failed.passed, false);
  assert.equal(failed.assertions, 1);
  documentVersion = 'updated source';
  const reloaded = await broker.run('qa', { serviceId: 'fixture', actions: [
    { kind: 'reload' }, { kind: 'assert_text', selector: '#version', value: documentVersion },
  ] });
  assert.equal(reloaded.passed, true);
  const rejectedNetwork = await broker.run('qa', { serviceId: 'fixture', actions: [{
    kind: 'assert_json', expected: { http: 'blocked', websocket: 'blocked' },
    script: `(async()=>{let http;try{await fetch('http://127.0.0.1:${foreignAddress.port}/');http='connected';}catch{http='blocked';}
      const websocket=await new Promise(resolve=>{const socket=new WebSocket('ws://127.0.0.1:${foreignAddress.port}/');
      const timer=setTimeout(()=>{socket.close();resolve('timeout');},2000);
      socket.onopen=()=>{clearTimeout(timer);socket.close();resolve('connected');};
      socket.onclose=()=>{clearTimeout(timer);resolve('blocked');};socket.onerror=()=>{clearTimeout(timer);resolve('blocked');};});return {http,websocket};})()`,
  }] });
  assert.equal(rejectedNetwork.passed, true);
  assert.equal(foreignRequests, 0);
  assert.equal(broker.records().length, 5);
  assert.equal(readdirSync(root).filter(file => file.endsWith('.json')).length, 5);
});
