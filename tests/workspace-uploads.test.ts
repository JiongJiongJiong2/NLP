import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import ExcelJS from 'exceljs';
import { artifactZip } from '../src/strategies/soleil/raft-workspace/artifacts.js';
import { MAX_UPLOAD_BYTES, UploadStore } from '../src/strategies/soleil/raft-workspace/uploads.js';
import { createWorkspaceServer } from '../src/strategies/soleil/raft-workspace/server.js';
import { createUploadWorkspace } from './fixtures/upload-workspace.js';

function pdf(text: string): Buffer {
  const stream = `BT /F1 12 Tf 20 300 Td (${text.replace(/[()\\]/g, '\\$&')}) Tj ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 400 400] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>', `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`];
  let value = '%PDF-1.4\n'; const offsets = [0];
  objects.forEach((object, index) => { offsets.push(Buffer.byteLength(value)); value += `${index + 1} 0 obj\n${object}\nendobj\n`; });
  const xref = Buffer.byteLength(value);
  value += `xref\n0 6\n0000000000 65535 f \n` + offsets.slice(1).map(offset => `${String(offset).padStart(10, '0')} 00000 n \n`).join('') + `trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Buffer.from(value);
}
function docx(directory: string): Buffer {
  mkdirSync(join(directory, '_rels'), { recursive: true }); mkdirSync(join(directory, 'word'), { recursive: true });
  writeFileSync(join(directory, '[Content_Types].xml'), '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>');
  writeFileSync(join(directory, '_rels/.rels'), '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  writeFileSync(join(directory, 'word/document.xml'), '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>会议室规则：最多预约 45 分钟。</w:t></w:r></w:p></w:body></w:document>');
  return artifactZip(directory, ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
}

test('text uploads preserve original bytes, separate duplicate names, paginate text and survive reload', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-store-'));
  try {
    const store = new UploadStore(join(directory, 'uploads')), bytes = Buffer.from('会议规则：必须提前两小时预约。\n'.repeat(1000));
    const first = await store.add('规则.txt', bytes), second = await store.add('规则.txt', Buffer.from('另一份规则'));
    assert.notEqual(first.id, second.id); assert.deepEqual(store.original(first.id), bytes);
    const page = store.read(first.id, 0, 20); assert.equal(page.text, bytes.toString().slice(0, 20)); assert.equal(page.nextOffset, 20);
    assert.equal(store.read(first.id, 20, 20).text, bytes.toString().slice(20, 40));
    assert.throws(() => store.read(first.id, -1), /范围/);
    assert.throws(() => store.read(first.id, 0, 12001), /范围/);
    const reloaded = new UploadStore(join(directory, 'uploads'));
    assert.equal(reloaded.list().length, 2); assert.deepEqual(reloaded.original(first.id), bytes);
    assert.throws(() => store.get('../secret'), /不存在/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('PDF, DOCX and XLSX extract actual document text, with explicit formula and empty-PDF limits', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-formats-'));
  try {
    const store = new UploadStore(join(directory, 'uploads'));
    const p = await store.add('rules.pdf', pdf('Room limit: 45 minutes'));
    assert.equal(p.pages, 1); assert.match(store.text(p.id), /Room limit: 45 minutes/);
    const w = await store.add('规则.docx', docx(join(directory, 'docx')));
    assert.match(store.text(w.id), /会议室规则：最多预约 45 分钟/);
    const book = new ExcelJS.Workbook(), sheet = book.addWorksheet('房间容量');
    sheet.addRow(['房间', '上限']); sheet.addRow(['A101', 45]); sheet.getCell('C2').value = { formula: 'B2*2', result: 90 };
    const x = await store.add('容量.xlsx', Buffer.from(await book.xlsx.writeBuffer()));
    const text = store.text(x.id); assert.match(text, /房间容量/); assert.match(text, /A2: A101/); assert.match(text, /B2: 45/); assert.match(text, /C2: 90.*公式缓存值/);
    await assert.rejects(store.add('scan.pdf', pdf('   ')), /扫描件|未提取到文字/);
    assert.equal(store.list().length, 3, 'Failed parses never become usable uploads');
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('uploads reject credential names, known keys, invalid encodings, changed files and symbolic links', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-guards-'));
  try {
    const root = join(directory, 'uploads'), store = new UploadStore(root, text => text.replaceAll('synthetic-key-canary', '[REDACTED]'));
    assert.throws(() => store.add('../secret.txt', Buffer.from('no')), /文件名/);
    assert.throws(() => store.add('.env', Buffer.from('no')), /文件名/);
    assert.throws(() => store.add('archive.zip', Buffer.from('no')), /格式/);
    await assert.rejects(store.add('big.txt', Buffer.alloc(MAX_UPLOAD_BYTES + 1)), /5 MB/);
    await assert.rejects(store.add('bad.txt', Buffer.from([0xff, 0xfe, 0x11])), /编码/);
    await assert.rejects(store.add('secret.txt', Buffer.from('synthetic-key-canary')), /API 密钥/);
    const good = await store.add('valid.txt', Buffer.from('Allowed data'));
    writeFileSync(join(root, good.id, 'text.txt'), 'Changed'); assert.throws(() => store.text(good.id), /已被修改/);
    const original = join(root, good.id, 'source.bin'); rmSync(original);
    const outside = join(directory, 'private.txt'); writeFileSync(outside, 'private'); symlinkSync(outside, original);
    assert.throws(() => store.original(good.id), /无效|替换/);
    const linked = join(directory, 'linked'); symlinkSync(root, linked);
    await assert.rejects(new UploadStore(linked).add('new.txt', Buffer.from('no')), /符号链接/);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('HTTP upload -> selected source -> real offline Pi read -> source-based deliverable and continuation', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-http-')), service = createUploadWorkspace(directory);
  const server = createWorkspaceServer(service); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  try {
    const address = server.address(); assert.ok(address && typeof address === 'object'); const base = `http://127.0.0.1:${address.port}`;
    const bytes = Buffer.from('# 会议室要求\n\n每次最多预约 45 分钟；取消后立即释放时段。\n请保留需求标识 SOURCE-ONLY-742。');
    let response = await fetch(`${base}/api/uploads?name=${encodeURIComponent('预约要求.md')}`, { method: 'POST', body: bytes });
    assert.equal(response.status, 201); const { file } = await response.json() as { file: { id: string } };
    assert.equal(service.snapshot().tasks.length, 0, 'Uploading alone never starts a model task');
    assert.deepEqual(Buffer.from(await (await fetch(`${base}/api/uploads/${file.id}/original`)).arrayBuffer()), bytes);
    assert.equal(await (await fetch(`${base}/api/uploads/${file.id}/text`)).text(), bytes.toString());
    assert.equal((await fetch(`${base}/api/uploads?name=blocked.txt`, { method: 'POST', headers: { origin: 'https://example.com' }, body: 'blocked' })).status, 403);
    assert.equal((await fetch(`${base}/api/uploads?name=big.txt`, { method: 'POST', body: Buffer.alloc(MAX_UPLOAD_BYTES + 1) })).status, 413);
    const invalid = await fetch(`${base}/api/messages`, { method: 'POST', body: JSON.stringify({ text: 'No unknown sources', uploadIds: ['missing'] }) });
    assert.equal(invalid.status, 400); assert.equal(service.snapshot().tasks.length, 0);
    response = await fetch(`${base}/api/messages`, { method: 'POST', body: JSON.stringify({ text: '根据所附会议室要求编写实施方案', uploadIds: [file.id] }) });
    assert.equal(response.status, 202); await service.waitForIdle();
    const state = service.snapshot(), task = state.tasks[0]!;
    assert.equal(task.status, 'completed', task.error); assert.deepEqual(task.uploadIds, [file.id]);
    assert.match(service.artifact('方案.md').toString(), /SOURCE-ONLY-742/);
    assert.match(service.artifact('方案.md').toString(), /45 分钟/);
    assert.ok(state.messages.some(message => message.authorId === 'worker-a' && message.activity === 'handoff' && message.uploadIds?.includes(file.id)));
    assert.deepEqual(state.messages.find(message => message.kind === 'human')?.uploadIds, [file.id]);
    assert.equal(state.uploads.length, 1); assert.ok(!state.artifacts.some(product => product.path.includes(file.id)));
    assert.ok(!service.artifactBundle(task.id).includes(Buffer.from('source.bin')));
    assert.ok(service.artifactBundle(task.id).includes(Buffer.from('方案.md')));
    service.continueTask(task.id); await service.waitForIdle();
    assert.equal(service.snapshot().tasks[0]?.status, 'completed'); assert.deepEqual(service.snapshot().tasks[0]?.uploadIds, [file.id]);
    const reloaded = createUploadWorkspace(directory);
    assert.equal(reloaded.snapshot().uploads[0]?.id, file.id); assert.deepEqual(reloaded.snapshot().tasks[0]?.uploadIds, [file.id]);
  } finally { await new Promise<void>(resolve => server.close(() => resolve())); rmSync(directory, { recursive: true, force: true }); }
});

test('search finds source sections beyond the first read window and logs ranges without source text', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-search-'));
  try {
    const { createUploadTools } = await import('../src/strategies/soleil/raft-workspace/uploads.js');
    const store = new UploadStore(join(directory, 'uploads'));
    const file = await store.add('long.md', Buffer.from('前言'.repeat(5000) + '\n需要查找的限制：每天最多预约两次。\n' + '附录'.repeat(5000)));
    assert.ok(!store.read(file.id).text.includes('每天最多预约两次'));
    const events: { type: string; data: Record<string, unknown>; taskId?: string; agentId?: string }[] = [];
    const tools = createUploadTools(store, [file.id], { id: 'worker-a', capabilities: ['files'], systemPrompt: 'Read sources.' }, { id: 'source-task', prompt: 'Find limits.' }, (type, data, scope) => events.push({ type, data, ...scope }));
    const result = await tools.find(tool => tool.name === 'search_attachments')!.execute('search', { query: '每天最多预约两次', id: file.id });
    const part = result.content[0]; assert.ok(part?.type === 'text');
    const found = JSON.parse(part.text) as { matches: { offset: number; text: string }[] };
    assert.equal(found.matches.length, 1); assert.ok(found.matches[0]!.offset > 8000); assert.match(found.matches[0]!.text, /每天最多预约两次/);
    assert.ok(events.every(event => event.taskId === 'source-task' && event.agentId === 'worker-a' && !('text' in event.data)));
    assert.ok(events.every(event => event.data.id === file.id && Number(event.data.end) > Number(event.data.offset)));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('Office preflight rejects excessive declared sizes and dishonest inflated-size metadata', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-archive-'));
  try {
    const store = new UploadStore(join(directory, 'uploads')), original = docx(join(directory, 'docx'));
    const index = original.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02])); assert.ok(index >= 0);
    const oversized = Buffer.from(original); oversized.writeUInt32LE(17 * 1024 * 1024, index + 24);
    await assert.rejects(store.add('large.docx', oversized), /过大/);
    const dishonest = Buffer.from(original); dishonest.writeUInt32LE(1, index + 24); dishonest.writeUInt32LE(1, 22);
    await assert.rejects(store.add('corrupt.docx', dishonest), /校验|损坏|解压/);
    assert.equal(store.list().length, 0);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});

test('a file supplied with a human answer remains in the original attempt and is actually read', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'upload-answer-'));
  try {
    const { createWorkspaceService } = await import('../src/strategies/soleil/raft-workspace/server.js');
    const { script, call, claim, mockIntent } = await import('./fixtures/workspace-handoff.js');
    let fileId = '';
    const service = createWorkspaceService(join(directory, 'state.json'), { mockStream: agent => agent.id === 'board-dispatcher'
      ? script([[call('board_read')], [call('ask_human', { question: '请上传需求并说明目标' })], [call('board_plan', { intent: mockIntent, steps: [], finalAgentId: 'worker-a', reason: 'Use the file supplied with the actual answer.' })], 'MOCK input received.'])
      : script([[call('board_read')], claim, [call('read_attachment', { id: fileId })], context => {
        const text = context.messages.flatMap(message => message.role === 'toolResult' && message.toolName === 'read_attachment' ? message.content.flatMap(part => part.type === 'text' ? [part.text] : []) : []).join('');
        assert.match(text, /ANSWER-SOURCE-328/);
        return 'MOCK confirmed actual file read after human answer.';
      }]),
    });
    const asked = new Promise<void>(resolve => { const stop = service.subscribe(event => { if (event.type === 'question.created') { stop(); resolve(); } }); });
    const originalId = service.postMessage('先向我索取需求，再根据需求给出方案').tasks[0]!.id;
    await asked;
    fileId = (await service.uploadFile('补充需求.txt', Buffer.from('ANSWER-SOURCE-328：每天最多预约两次'))).id;
    service.postMessage('按照附件中的次数限制制定方案', [fileId]); await service.waitForIdle();
    const state = service.snapshot(); assert.equal(state.tasks.length, 1); assert.equal(state.tasks[0]?.id, originalId);
    assert.equal(state.tasks[0]?.status, 'completed', state.tasks[0]?.error); assert.deepEqual(state.tasks[0]?.uploadIds, [fileId]);
    assert.ok(state.messages.some(message => message.activity === 'handoff' && message.uploadIds?.includes(fileId)));
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
