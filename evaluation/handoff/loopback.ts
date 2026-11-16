import { createServer } from 'node:http';
/** Public synthetic HTTP fixture only. Never substitutes for a school response. */
export async function startHandoffLoopback(options: { dependent?: boolean } = {}) {
 const bodies: any[] = [];
 let active = 0, peak = 0;
 const text = (m: any): string => typeof m.content === 'string' ? m.content : (m.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n');
 const server = createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  try {
   const body = JSON.parse(raw); bodies.push(body);
   active++; peak = Math.max(peak, active);
   await new Promise(resolve => setTimeout(resolve, 10));
   active--;
   const input = JSON.parse(text(body.messages.find((m: any) => m.role === 'user')).split('\n\nTask ID: ')[0]!);
   const call = 1 + body.messages.filter((m: any) => m.role === 'assistant').length;
   const delta: any = { role: 'assistant' }; let finish = 'stop';
   const tool = (name: string, args: unknown) => { finish = 'tool_calls'; delta.tool_calls = [{ index: 0, id: `local-${bodies.length}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }]; };
   if (input.phase === 'intake') delta.content = JSON.stringify({ understanding: 'Explain synthetic policy', questions: [{ id: 'q1', question: 'Version?' }, { id: 'q2', question: 'Rule?' }],
    assignments: [{ actor: 'researcher', questionIds: ['q1'], instruction: 'Read version' }, { actor: 'verifier', questionIds: ['q2'], instruction: 'Read rule' }], dependency: options.dependent ? { before: 'researcher', after: 'verifier' } : null, artifacts: ['report.md'], constraints: [] });
   else if (call === 1) tool('read_sources', { sourceIds: [input.sources[0].id] });
   else if (input.sources[0].id === 'calibration' && input.request.includes('run_isolated_js') && call === 2) tool('run_isolated_js', { code: 'export function solve(x){return x+1}', inputs: [1, 2] });
   else if (input.phase === 'worker') tool('publish_evidence', { claims: [{ id: input.assignment.actor, questionId: input.assignment.questionIds[0], status: 'supported', summary: 'Policy finding', body: 'HTTP_BODY_SENTINEL Version B requires encryption.', sourceIds: [input.sources[0].id], unresolved: [] }], unresolved: [] });
   else if (input.sources[0].id === 'calibration') tool('submit_documents', { sourceIds: ['calibration'], adoptedEvidence: [], files: [{ filename: 'report.md', body: 'Synthetic calibration HANDOFF-CAL-20261111. Observed outputs: 2, 3.' }, ...(input.request.includes('note.txt') ? [{ filename: 'note.txt', body: 'Synthetic calibration only.' }] : [])] });
   else tool('submit_documents', { sourceIds: [input.sources[0].id], adoptedEvidence: [], files: [{ filename: 'report.md', body: '# Synthetic HTTP fixture\nVersion B requires encryption. Source: policy.' }] });
   if (input.phase === 'intake') { const plan = JSON.parse(delta.content); delete delta.content; tool('submit_owner_plan', plan); }
   res.writeHead(200, { 'content-type': 'text/event-stream' });
   res.end(`data: ${JSON.stringify({ model: 'loopback', choices: [{ index: 0, delta, finish_reason: finish }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } })}\n\ndata: [DONE]\n\n`);
  } catch (error) { res.writeHead(500); res.end(JSON.stringify({ error: { message: String(error) } })); }
 });
 await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
 const address = server.address(); if (!address || typeof address === 'string') throw Error('LOCAL_ADDRESS');
 return { bodies, peak: () => peak, baseUrl: `http://127.0.0.1:${address.port}/v1`, close: async () => { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); } };
}
