import { join } from 'node:path';
import { createWorkspaceService } from '../../src/strategies/soleil/raft-workspace/server.js';
import { call, claim, script, mockIntent } from './workspace-handoff.js';

/** Exercises the production web-service integration with scripted offline responses. */
export function createUploadWorkspace(directory: string) {
  const service = createWorkspaceService(join(directory, 'state.json'), {
    mockStream: (agent, task) => {
      if (agent.id === 'board-dispatcher') return script([[call('board_read')], [call('board_plan', { intent: mockIntent, steps: [{ id: 'read', agentId: 'worker-a', prompt: '读取用户上传的资料，按用户要求编写方案', reason: 'Offline source-reading fixture.', dependsOn: [] }, { id: 'check', agentId: 'worker-b', prompt: '阅读方案并核对交付文件', reason: 'Offline handoff fixture.', dependsOn: ['read'] }], finalAgentId: 'worker-c', reason: 'Offline final handoff.' })], 'MOCK plan ready.']);
      if (task.id.endsWith('-read')) {
        let selected: ReturnType<typeof service.uploads.list> = [];
        return script([[call('board_read')], claim, [call('request_read')], context => {
          const source = context.messages.flatMap(message => message.role === 'toolResult' && message.toolName === 'request_read' ? message.content.flatMap(part => part.type === 'text' ? [part.text] : []) : []).join('');
          selected = service.uploads.list().filter(file => source.includes(file.id));
          return selected.length ? selected.map(file => call('read_attachment', { id: file.id, length: 12000 })) : [call('list_attachments')];
        }, context => {
          const sources = context.messages.flatMap(message => message.role === 'toolResult' && message.toolName === 'read_attachment' ? message.content.flatMap(part => part.type === 'text' ? [JSON.parse(part.text) as { name: string; text: string }] : []) : []);
          if (selected.length && sources.length !== selected.length) throw new Error('Expected actual attachment tool results');
          return [call('workspace_write', { path: '方案.md', content: '# 根据上传资料形成的方案\n\n本文件为离线集成测试夹具，只验证读取、交接和交付链路。\n\n## 已读取的资料\n\n' + sources.map(source => `### ${source.name}\n\n${source.text}`).join('\n\n') + '\n\n## 执行安排\n\n1. 按上述资料整理需求与限制。\n2. 制定实施步骤与检查项。\n3. 向用户交付方案与需进一步确认的问题。\n\n真实方案质量仍需另行验收。' })];
        }, [call('board_post', { content: '已读取实际上传资料并写入方案.md，交给后续 Worker。' })], 'MOCK source-based file saved.']);
      }
      return script([[call('board_read')], claim, [call('workspace_read', { path: '方案.md' })], [call('board_post', { content: '已接收并读取方案.md。仅验证离线交接链路。' })], agent.id === 'worker-c' ? '已根据上传资料交付「方案.md」，可直接查看或下载。\n\n本轮是离线集成验证，不代表真实方案质量已通过验收。' : 'MOCK handoff complete.']);
    },
  });
  return service;
}
