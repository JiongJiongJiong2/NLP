import type { StreamFn } from '@mariozechner/pi-agent-core';
import { createAssistantMessageEventStream, type AssistantMessage } from '@mariozechner/pi-ai';
import type { WorkOrder } from './protocol.js';

interface DemoRequest {
  mode: 'plan' | 'work' | 'help' | 'review';
  stageId: string;
  agents: { id: string }[];
  order?: WorkOrder;
  attempt?: number;
}

/** Fresh fixture state is required for each context.execute() / PiRuntime instance. */
export function createJiongleHeDemoStream(): StreamFn {
  let call = 0;
  return (model, context) => {
    const prompt = context.messages.filter(message => message.role === 'user')
      .flatMap(message => typeof message.content === 'string' ? [message.content]
        : message.content.filter(part => part.type === 'text').map(part => part.text)).join('\n');
    const encoded = /JIONGLEHE_REQUEST\n([^\n]+)\nEND_JIONGLEHE_REQUEST/u.exec(prompt)?.[1];
    if (!encoded) throw new Error('MOCK fixture requires a JiongleHe request');
    const request = JSON.parse(encoded) as DemoRequest;
    const agentIds = request.agents.map(agent => agent.id);
    if (agentIds.length !== 4) throw new Error('MOCK fixture requires the four original roles');
    const output: AssistantMessage = {
      role: 'assistant', api: model.api, provider: model.provider, model: model.id,
      timestamp: Date.now(), stopReason: 'stop', content: [],
      usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
        cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    };
    const reply = (value: unknown) => { output.content = [{ type: 'text', text: JSON.stringify(value) }]; };
    const order = request.order;
    const path = order ? `deliverables/${request.stageId}/${order.id}.md` : undefined;
    const tool = (name: 'write_artifact' | 'read_artifact', args: Record<string, string>) => {
      const toolId = `jionglehe-demo-${name}`;
      if (call === 0) {
        output.stopReason = 'toolUse';
        output.content = [{ type: 'toolCall', id: toolId, name, arguments: args }];
        return true;
      }
      const result = context.messages.filter(message => message.role === 'toolResult' && message.toolCallId === toolId).at(-1);
      if (!result || result.role !== 'toolResult' || result.isError) throw new Error(`MOCK fixture ${name} did not succeed`);
      return false;
    };
    switch (request.mode) {
      case 'plan':
        reply({
          summary: 'MOCK plumbing plan: exercise four role owners, dependencies and peer review. No task solution is planned by this fixture.',
          orders: agentIds.map((owner, index) => ({
            id: `work-${index + 1}`, owner, reviewer: agentIds[(index + 1) % agentIds.length]!,
            goal: `MOCK plumbing fixture for ${owner}; no real task implementation.`,
            acceptance: 'A readable MOCK artifact exists and is explicitly labelled as a plumbing check, without task correctness claims.',
            dependsOn: index === 0 ? [] : [`work-${index}`],
          })),
        });
        break;
      case 'help':
        reply({ advice: 'MOCK peer advice fixture: write the labelled plumbing artifact using write_artifact. This advice does not establish task correctness.' });
        break;
      case 'work': {
        if (!order || !path) throw new Error('MOCK work fixture requires an order');
        if (request.stageId === 'task-1' && order.id === 'work-1' && request.attempt === 1) {
          reply({ action: 'human', summary: 'MOCK fixture is exercising the controller-mediated requester path.', evidence: [],
            question: 'MOCK plumbing question: confirm that this is an offline fixture with no real task solution or validated correctness.' });
        } else if (request.stageId === 'task-1' && order.id === 'work-1' && request.attempt === 2) {
          const owner = agentIds.indexOf(order.owner);
          if (owner < 0) throw new Error('MOCK work owner must be a registered role');
          reply({ action: 'help', summary: 'MOCK fixture is exercising a bounded peer help request.', evidence: [],
            to: agentIds[(owner + 1) % agentIds.length]!, question: 'How should this MOCK plumbing artifact label its limitations?' });
        } else if (!tool('write_artifact', { path, content: [
          '# MOCK plumbing fixture',
          `Stage: ${request.stageId}; work order: ${order.id}; owner: ${order.owner}; attempt: ${request.attempt}.`,
          'This file only exercises real Pi tool calls and scenario artifact plumbing.',
          'It is not a real task solution. Peer acceptance is a fixture; independent task quality remains pending.',
        ].join('\n\n') + '\n' })) {
          reply({ action: 'done', summary: `MOCK plumbing artifact written for ${order.id}; no task correctness validated.`, evidence: [path],
            lesson: 'MOCK fixture lesson: keep offline plumbing evidence distinct from a task solution; reassess applicability before reuse.' });
        }
        break;
      }
      case 'review':
        if (!order || !path) throw new Error('MOCK review fixture requires an order');
        if (!tool('read_artifact', { path })) {
          const revise = request.stageId === 'task-1' && order.id === 'work-2' && request.attempt === 1;
          reply({ verdict: revise ? 'revise' : 'accept', reason: revise
            ? 'MOCK fixture read the candidate file; request one revision to exercise the review loop. This is not a task correctness assessment.'
            : 'MOCK fixture read the candidate file; peer acceptance exercises the plumbing only. Independent task quality remains pending.' });
        }
        break;
      default: throw new Error('Unsupported MOCK JiongleHe fixture mode');
    }
    call += 1;
    const stream = createAssistantMessageEventStream();
    stream.push({ type: 'start', partial: output });
    stream.push({ type: 'done', reason: output.stopReason === 'toolUse' ? 'toolUse' : 'stop', message: output });
    stream.end();
    return stream;
  };
}
