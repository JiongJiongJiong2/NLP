import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  emptyUsage, type AgentDefinition, type AgentRuntime, type RuntimeContext,
  type RunConfig, type Task, type TaskResult,
} from '../src/core/contracts.js';
import { PiRuntime } from '../src/runtime/pi-runtime.js';
import { readTrace } from '../src/trace.js';
import type { Scenario, ScenarioAdapter, SessionMessage, SessionOptions } from '../src/scenarios/contracts.js';
import { createScenarioDemoStream } from '../src/scenarios/demo.js';
import { loadScenarioPack } from '../src/scenarios/pack.js';
import { createReferenceAdapter } from '../src/scenarios/reference.js';
import { runScenario } from '../src/scenarios/runner.js';

// Tiny cases verify platform behavior only; they are not task-quality test cases.
function tinyScenario(id = 'tiny'): Scenario {
  return {
    id, title: 'Offline runner fixture',
    agents: [
      { id: 'lead', systemPrompt: 'Offline lead fixture.', capabilities: [] },
      { id: 'reviewer', systemPrompt: 'Offline reviewer fixture.', capabilities: [] },
    ],
    stages: [
      { id: 'task-1', title: 'First fixture', prompt: 'FIRST_STAGE_REQUEST' },
      { id: 'task-2', title: 'Second fixture', prompt: 'FUTURE_STAGE_REQUEST' },
    ],
  };
}

function config(outputDir: string, overrides: Partial<RunConfig> = {}): RunConfig {
  return {
    name: 'scenario-runner-test', outputDir, strategy: 'round-robin', agents: [],
    maxTasks: 20, maxModelCalls: 40,
    runtime: { provider: 'mock', model: 'mock-scenario-fixture', maxTurns: 4,
      maxOutputTokens: 1024, timeoutMs: 1000, temperature: 0, contextWindow: 32768 },
    ...overrides,
  };
}

function options(overrides: Partial<SessionOptions> = {}): SessionOptions {
  return {
    systemId: 'fixture-system', packId: 'fixture-pack', packVersion: '1.0.0',
    packSha256: '0'.repeat(64), informationCutoff: '2026-11-15', protocol: 'mock-plumbing',
    human: async () => 'Offline requester fixture.', ...overrides,
  };
}

function success(agent: AgentDefinition, task: Task, calls = 1): TaskResult {
  return {
    taskId: task.id, agentId: agent.id, status: 'success', answer: `FIXTURE_RESULT_${task.id}`,
    elapsedMs: 0, usage: { ...emptyUsage(), modelCalls: calls },
  };
}

type Handler = (agent: AgentDefinition, task: Task, context: RuntimeContext) => TaskResult | Promise<TaskResult>;
function fakeRuntime(handler: Handler = (agent, task) => success(agent, task)): AgentRuntime {
  return { execute: (agent, task, context) => Promise.resolve(handler(agent, task, context)) };
}

function json<T>(path: string): T { return JSON.parse(readFileSync(path, 'utf8')) as T; }
async function temporary(body: (directory: string) => Promise<void>): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), 'nlp-scenario-runner-'));
  try { await body(directory); }
  finally { rmSync(directory, { recursive: true, force: true }); }
}

test('handoff includes current requester replies and only explicitly assigned prior evidence', async () => {
  await temporary(async directory => {
    const calls: string[] = [];
    const adapter: ScenarioAdapter = {id:'handoff', async runStage(ctx) {
      if (ctx.stage.id === 'task-2') await ctx.askHuman('Current clarification');
      const result = await ctx.execute('lead','Scoped assignment',1,'handoff');
      return {answer:result.answer};
    }};
    const run = await runScenario(config(directory), tinyScenario(), adapter, options({
      runtimeFactory: () => fakeRuntime((agent,task) => { calls.push(task.prompt); return success(agent,task); }),
    }));
    assert.equal(run.report.execution, 'completed');
    assert.match(calls[1]!, /Offline requester fixture/);
    assert.match(calls[1]!, /FUTURE_STAGE_REQUEST/);
    assert.doesNotMatch(calls[1]!, /FIRST_STAGE_REQUEST|FIXTURE_RESULT_task-1/);
    assert.ok(calls[1]!.endsWith('Scoped assignment'));
  });
});

test('two-stage sessions retain visible history and freeze artifacts without exposing the next prompt early', async () => {
  await temporary(async directory => {
    const calls: string[] = [];
    const humanQuestions: string[] = [];
    const runConfig = config(directory);
    runConfig.runtime = { ...runConfig.runtime, apiKey: 'fixture-key' };
    const adapter: ScenarioAdapter = {
      id: 'history-fixture',
      async runStage(context) {
        if (context.stage.id === 'task-1') {
          assert.equal(context.history.length, 1);
          assert.ok(!JSON.stringify(context.history).includes('FUTURE_STAGE_REQUEST'));
          assert.throws(() => (context.history as SessionMessage[]).push({
            sequence: 0, role: 'agent', text: 'tampered', stageId: 'task-1',
          }), TypeError);
          assert.equal(await context.askHuman('Requirement question fixture-key'), 'Requester reply [REDACTED]');
          context.workspace.write('app/index.html', '<p>stage one fixture</p>');
        } else {
          assert.ok(context.history.some(message => message.text === 'Requester reply [REDACTED]'));
          assert.ok(context.history.some(message => message.text === 'FIXTURE_RESULT_task-1-1'));
          assert.equal(context.workspace.read('app/index.html'), '<p>stage one fixture</p>');
          context.workspace.write('app/index.html', '<p>stage two fixture</p>');
        }
        const result = await context.execute('lead', 'Perform offline fixture work.');
        return { answer: result.answer };
      },
    };
    const result = await runScenario(runConfig, tinyScenario(), adapter, options({
      human: async request => {
        humanQuestions.push(request.text);
        return 'Requester reply fixture-key';
      },
      runtimeFactory: () => fakeRuntime((agent, task) => {
        calls.push(task.prompt);
        return success(agent, task);
      }),
    }));
    assert.equal(result.report.execution, 'completed');
    assert.deepEqual(result.report.stages.map(stage => stage.quality), ['pending', 'pending']);
    assert.ok(!calls[0]!.includes('FUTURE_STAGE_REQUEST'));
    assert.ok(calls[1]!.includes('FUTURE_STAGE_REQUEST'));
    assert.ok(calls[1]!.includes('FIXTURE_RESULT_task-1-1'));
    assert.deepEqual(humanQuestions, ['Requirement question [REDACTED]']);
    assert.equal(readFileSync(join(result.directory, 'stages/task-1/artifacts/app/index.html'), 'utf8'), '<p>stage one fixture</p>');
    assert.equal(readFileSync(join(result.directory, 'stages/task-2/artifacts/app/index.html'), 'utf8'), '<p>stage two fixture</p>');
    assert.notEqual(result.report.stages[0]!.artifacts[0]!.sha256, result.report.stages[1]!.artifacts[0]!.sha256);
    const transcript = json<SessionMessage[]>(join(result.directory, 'transcript.json'));
    assert.deepEqual(transcript.map(message => message.role), ['requester', 'question', 'human', 'agent', 'submission', 'requester', 'agent', 'submission']);
    const events = readTrace(join(result.directory, 'events.jsonl'));
    assert.ok(events.some(event => event.type === 'session.message' && event.data.role === 'human'));
    for (const file of ['session-config.json', 'transcript.json', 'events.jsonl', 'session-report.json']) {
      assert.ok(!readFileSync(join(result.directory, file), 'utf8').includes('fixture-key'));
    }
  });
});

test('a failed first task does not skip the second task in the newsroom or fund scenario', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  await temporary(async directory => {
    for (const id of ['newsroom', 'fund']) {
      const scenario = pack.scenarios.find(value => value.id === id)!;
      const calls: string[] = [];
      const { report } = await runScenario(config(directory), scenario, createReferenceAdapter(), options({
        packId: pack.id, packVersion: pack.version, packSha256: hash,
        runtimeFactory: () => fakeRuntime((agent, task) => {
          calls.push(task.id);
          return task.id.startsWith('task-1-') ? {
            ...success(agent, task), status: 'failed', answer: '', error: 'Expected fixture failure.',
          } : success(agent, task);
        }),
      }));
      assert.deepEqual(report.stages.map(stage => stage.execution), ['failed', 'completed']);
      assert.equal(calls.filter(id => id.startsWith('task-1-')).length, 4);
      assert.equal(calls.filter(id => id.startsWith('task-2-')).length, 4);
      assert.equal(report.usage.modelCalls, 8);
      assert.equal(report.execution, 'failed');
    }
  });
});

test('member systems, repetitions and scenarios start with separate workspaces and history', async () => {
  await temporary(async directory => {
    const paths: string[] = [];
    for (const [attempt, systemId, scenarioId] of [
      ['one', 'member-a', 'tiny'], ['two', 'member-a', 'tiny'],
      ['three', 'member-b', 'tiny'], ['four', 'member-a', 'other-scenario'],
    ]) {
      const marker = `${systemId}-${attempt}`;
      const adapter: ScenarioAdapter = {
        id: 'isolation-fixture',
        async runStage(context) {
          if (context.stage.id === 'task-1') {
            assert.deepEqual(context.workspace.list(), []);
            assert.equal(context.history.length, 1);
            context.workspace.write('identity.txt', marker);
          } else {
            assert.equal(context.workspace.read('identity.txt'), marker);
          }
          return { answer: (await context.execute('lead', 'Offline isolated fixture.')).answer };
        },
      };
      const result = await runScenario(config(directory), tinyScenario(scenarioId), adapter, options({
        systemId: systemId!, runtimeFactory: () => fakeRuntime(),
      }));
      paths.push(result.directory);
      assert.equal(result.report.execution, 'completed');
      assert.equal(readFileSync(join(result.directory, 'workspace/identity.txt'), 'utf8'), marker);
    }
    assert.equal(new Set(paths).size, 4);
  });
});

test('concurrent adapter calls serialize through the scenario-wide model and invocation budgets', async () => {
  await temporary(async directory => {
    for (const limits of [{ maxModelCalls: 3, maxTasks: 20 }, { maxModelCalls: 20, maxTasks: 2 }]) {
      let active = 0;
      let peak = 0;
      const allowances: number[] = [];
      const adapter: ScenarioAdapter = {
        id: 'budget-fixture',
        async runStage(context) {
          await Promise.all([1, 2, 3].map(() => context.execute('lead', 'Offline budget fixture.')));
          return { answer: 'Fixture completed.' };
        },
      };
      const { report } = await runScenario(config(directory, limits), tinyScenario(), adapter, options({
        runtimeFactory: () => fakeRuntime(async (agent, task, context) => {
          active += 1;
          peak = Math.max(peak, active);
          allowances.push(context.maxModelCalls!);
          await new Promise<void>(resolve => setImmediate(resolve));
          active -= 1;
          return success(agent, task, Math.min(2, context.maxModelCalls!));
        }),
      }));
      assert.equal(peak, 1);
      assert.equal(allowances.length, 2);
      assert.deepEqual(allowances, limits.maxModelCalls === 3 ? [3, 1] : [20, 18]);
      assert.equal(report.usage.modelCalls, limits.maxModelCalls === 3 ? 3 : 4);
      assert.deepEqual(report.stages.map(stage => stage.execution), ['failed', 'failed']);
      assert.match(report.stages[0]!.error!, /budget exhausted/i);
    }
  });
});

test('unexpected runtime errors block later model calls but preserve both stage failure records', async () => {
  await temporary(async directory => {
    let calls = 0;
    const { report, directory: output } = await runScenario(config(directory), tinyScenario(), createReferenceAdapter(), options({
      runtimeFactory: () => ({
        async execute() { calls += 1; throw new Error('Unknown usage fixture error.'); },
      }),
    }));
    assert.equal(calls, 1);
    assert.deepEqual(report.stages.map(stage => stage.execution), ['failed', 'failed']);
    assert.match(report.stages[0]!.error!, /Unknown usage fixture error/);
    assert.match(report.stages[1]!.error!, /usage unknown/);
    assert.equal(report.usage.modelCalls, 0);
    const events = readTrace(join(output, 'events.jsonl'));
    assert.ok(events.some(event => event.type === 'session.runtime.failed' && event.data.usageKnown === false));
    assert.equal(json<{ execution: string }>(join(output, 'stages/task-2/submission.json')).execution, 'failed');
  });
});

test('pre-cancelled scenarios retain skipped stage records without invoking a model', async () => {
  await temporary(async directory => {
    let calls = 0;
    const { report } = await runScenario(config(directory), tinyScenario(), createReferenceAdapter(), options({
      signal: AbortSignal.abort(),
      runtimeFactory: () => fakeRuntime((agent, task) => { calls += 1; return success(agent, task); }),
    }));
    assert.equal(calls, 0);
    assert.equal(report.execution, 'failed');
    assert.deepEqual(report.stages.map(stage => stage.execution), ['skipped', 'skipped']);
  });
});

test('an adapter cannot hide unknown runtime usage by catching the error and submitting fallback text', async () => {
  await temporary(async directory => {
    let calls = 0;
    const adapter: ScenarioAdapter = {
      id: 'catch-runtime-fixture',
      async runStage(context) {
        try { await context.execute('lead', 'Offline throwing fixture.'); }
        catch { /* A fallback answer cannot repair missing runtime accounting. */ }
        return { answer: 'Fallback fixture answer.' };
      },
    };
    const { report } = await runScenario(config(directory), tinyScenario(), adapter, options({
      runtimeFactory: () => ({ async execute() { calls += 1; throw new Error('Unknown fixture usage.'); } }),
    }));
    assert.equal(calls, 1);
    assert.equal(report.execution, 'failed');
    assert.equal(report.usageComplete, false);
    assert.deepEqual(report.stages.map(stage => stage.execution), ['failed', 'failed']);
    assert.match(report.stages[0]!.error!, /Unknown fixture usage/i);
  });
});

test('cancellation releases a pending human question and still finalizes the session', async () => {
  await temporary(async directory => {
    const controller = new AbortController();
    let questions = 0;
    let resume!: () => void;
    let continued: Promise<void> | undefined;
    let lateError: unknown;
    const adapter: ScenarioAdapter = {
      id: 'cancel-human-fixture',
      async runStage(context) {
        continued = new Promise<void>(resolve => { resume = resolve; }).then(() => {
          try { context.workspace.write('late.txt', 'A cancelled adapter must not write through the workspace API.'); }
          catch (cause) { lateError = cause; }
        });
        await context.askHuman('Offline pending question.');
        return { answer: 'This branch should not be reached.' };
      },
    };
    const { report, directory: output } = await runScenario(config(directory), tinyScenario(), adapter, options({
      signal: controller.signal,
      human: () => {
        questions += 1;
        setImmediate(() => controller.abort());
        return new Promise<string>(() => {});
      },
    }));
    assert.equal(questions, 1);
    assert.deepEqual(report.stages.map(stage => stage.execution), ['skipped', 'skipped']);
    assert.ok(report.humanWaitMs >= 0);
    assert.equal(json<SessionMessage[]>(join(output, 'transcript.json')).filter(message => message.role === 'human').length, 0);
    resume();
    await continued;
    assert.match(String(lateError), /closed|cancel|abort/i);
    assert.equal(existsSync(join(output, 'workspace/late.txt')), false);
  });
});

test('original four-role two-stage pack runs real offline Pi tools with evidence and mock-only artifacts', async () => {
  const { pack, hash } = loadScenarioPack('benchmarks/mid-test/pack.json');
  const scenario = pack.scenarios.find(value => value.id === 'software')!;
  await temporary(async directory => {
    const runConfig = config(directory);
    let questions = 0;
    const result = await runScenario(runConfig, scenario, createReferenceAdapter(), options({
      packId: pack.id, packVersion: pack.version, packSha256: hash,
      human: async () => { questions += 1; return 'MOCK requester fixture, not task requirements.'; },
      runtimeFactory: tools => new PiRuntime(runConfig.runtime, {
        captureMessages: true, stream: createScenarioDemoStream(), createTools: () => tools,
      }),
    }));
    assert.equal(result.report.execution, 'completed');
    assert.equal(result.report.protocol, 'mock-plumbing');
    assert.equal(result.report.usage.modelCalls, 16);
    assert.equal(result.report.usage.toolCalls, 20);
    assert.equal(questions, 8);
    assert.deepEqual(result.report.stages.map(stage => stage.quality), ['pending', 'pending']);
    assert.match(readFileSync(join(result.directory, 'stages/task-1/artifacts/mock-plumbing.txt'), 'utf8'), /MOCK stage 1/);
    assert.match(readFileSync(join(result.directory, 'stages/task-2/artifacts/mock-plumbing.txt'), 'utf8'), /MOCK stage 2/);
    const events = readTrace(join(result.directory, 'events.jsonl'));
    assert.equal(events.filter(event => event.type === 'task.started').length, 8);
    for (const agent of scenario.agents) {
      assert.equal(events.filter(event => event.type === 'task.started' && event.agentId === agent.id).length, 2);
    }
    const firstPrompt = events.find(event => event.type === 'task.started')!.data.prompt as string;
    assert.ok(!firstPrompt.includes(scenario.stages[1]!.prompt));
    assert.ok(events.some(event => event.type === 'pi.message_end' && (event.data.message as { role?: string })?.role === 'toolResult'));
    assert.ok(events.some(event => event.type === 'pi.tool_execution_start' && event.data.toolName === 'write_artifact' && event.data.args));
    assert.ok(events.some(event => event.type === 'pi.tool_execution_end' && event.data.toolName === 'read_artifact' && event.data.result));
  });
});
