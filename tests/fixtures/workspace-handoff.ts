import { join } from 'node:path';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { StreamFn } from '@mariozechner/pi-agent-core';
import { parseConfig, readJson, runCollaboration } from '../../src/index.js';
import { dispatcherAgent } from '../../src/strategies/soleil/blackboard/system.js';
import { WorkspaceService } from '../../src/strategies/soleil/raft-workspace/workspace.js';

export const mockIntent = { objective: 'MOCK offline request interpretation; no semantic validation.', constraints: [], goals: [{ id: 'work', description: 'Exercise the fixture request and handoff.', requirements: [] }] };
export type Call = { name: string; arguments: Record<string, unknown> };
export const call = (name: string, args: Record<string, unknown> = {}): Call => ({ name, arguments: args });
export function script(turns: (Call[] | string | ((context: Parameters<StreamFn>[1]) => Call[] | string))[]): StreamFn {
  let turn = 0;
  return (model, context) => {
    const next = turns[turn++] ?? 'MOCK complete.';
    const response = typeof next === 'function' ? next(context) : next;
    const message: AssistantMessage = { role: 'assistant', api: model.api, provider: model.provider, model: model.id, timestamp: Date.now(), stopReason: typeof response === 'string' ? 'stop' : 'toolUse', content: typeof response === 'string' ? [{ type: 'text', text: response }] : response.map((item, index) => ({ type: 'toolCall', id: `${turn}-${index}`, ...item })), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: message }); stream.push({ type: 'done', reason: typeof response === 'string' ? 'stop' : 'toolUse', message }); stream.end(); return stream;
  };
}
export const claim = [call('board_bid', { score: 0.9, reason: 'Offline protocol fixture.' }), call('board_claim')];

/** Real Pi tools and files with scripted offline model responses, never a capability score. */
export function createHandoffWorkspace(directory: string) {
  const config = parseConfig(readJson('configs/collaboration.mock.json'), {});
  config.agents.push(structuredClone(dispatcherAgent));
  return new WorkspaceService({
    path: join(directory, 'state.json'), artifactRoot: join(directory, 'artifacts'),
    agents: config.agents, provider: 'mock', model: config.runtime.model,
    executeTask: async (task, emit, history) => {
      const result = await runCollaboration(config, [{ id: task.id, prompt: task.prompt }], {
        dispatcher: dispatcherAgent, workspaceRoot: join(directory, 'artifacts'), runDirectory: join(directory, task.id), runId: task.id, history,
        emit: (type, data, scope) => emit(type, { ...scope, ...data }),
        mockStream: (agent, execution) => {
          if (agent.id === dispatcherAgent.id) return script([[call('board_read')], [call('board_plan', { intent: mockIntent, steps: [{ id: 'write', agentId: 'worker-a', prompt: '编写项目说明和演示页面', reason: 'Offline fixture writer.', dependsOn: [] }, { id: 'inspect', agentId: 'worker-b', prompt: '阅读交付文件，核对内容并记录验证范围', reason: 'Offline fixture reader.', dependsOn: ['write'] }], finalAgentId: 'worker-c', reason: 'Offline final handoff.' })], 'MOCK plan ready.']);
          if (execution.id.endsWith('-write')) return script([[call('board_read')], claim, [call('workspace_write', { path: '交付/README.md', content: '# 协作交付演示\n\n这是一份离线测试夹具，用于验证 Worker 交接和前端文件交付。\n\n## 交付内容\n\n- 项目说明\n- 可以直接预览的演示页面\n\n**运行链路完成不代表真实任务质量通过。**' }), call('workspace_write', { path: '交付/demo.html', content: '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><style>body{font-family:system-ui;background:#f2f7f4;color:#205c47;padding:48px}button{background:#176b55;color:white;border:0;padding:12px 20px;border-radius:7px}</style><h1>Worker 协作成果</h1><p>离线界面验证夹具</p><button onclick="this.textContent=\'页面交互正常\'">验证页面交互</button><p id="isolation">正在检查预览隔离</p><script>fetch(\'/api/state\').then(()=>document.getElementById(\'isolation\').textContent=\'隔离检查异常\').catch(()=>document.getElementById(\'isolation\').textContent=\'预览已隔离，无法访问工作区接口\')</script></html>' })], [call('board_post', { content: '已写入项目说明与演示页面，供下一位 Worker 阅读。仅为离线夹具。' })], 'MOCK files saved.']);
          return script([[call('board_read')], claim, [call('workspace_read', { path: '交付/README.md' }), call('workspace_read', { path: '交付/demo.html' })], [call('board_post', { content: '已实际读取前一位 Worker 交付的文件。本轮只验证离线交接链路。' })], agent.id === 'worker-c' ? '文件已交付，可以在下方或右侧直接查看、下载。\n\n本轮为离线链路验证，未验证实际任务质量。' : 'MOCK files read; no task-quality verdict.']);
        },
      });
      const output = result.report.results[0]!;
      return { answer: output.answer, elapsedMs: result.report.elapsedMs, assignedAgentId: output.agentId, ...(result.report.status !== 'success' ? { error: output.error ?? 'Mock engine failed' } : {}) };
    },
    reviewTask: async () => { throw new Error('This fixture must never request an automatic extra review'); },
  });
}
