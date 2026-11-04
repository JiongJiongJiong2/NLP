import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type TSchema, type Static } from '@sinclair/typebox';
import type { EmitEvent } from '../../src/core/contracts.js';
import { contentHash, WorkspaceStore, type PublicCase } from '../../src/services/workspaces.js';
import { parseTaskPackages, type TaskPackage } from '../contracts.js';
import { checkSyntax } from '../../src/services/code-executor.js';

export interface CodeProblem { id: string; spec: string; seed: string; publicCases: PublicCase[] }
export const codeProblems = JSON.parse(readFileSync(new URL('../fixtures/code-v1/problems.json', import.meta.url), 'utf8')) as CodeProblem[];
export function loadCodeProblem(task: TaskPackage): CodeProblem {
  const tasks = parseTaskPackages(JSON.parse(readFileSync(new URL('../fixtures/code-v1/tasks.json', import.meta.url), 'utf8')));
  const canonical = tasks.find((item) => item.id === task.id);
  const problem = codeProblems.find((item) => item.id === task.id);
  if (!problem || !canonical || !isDeepStrictEqual({ ...canonical, limits: task.limits }, task)) throw new Error('Unknown code task package.');
  const hashes = { 'candidate.js': contentHash(problem.seed), 'public-cases.json': contentHash(JSON.stringify(problem.publicCases)) };
  if (task.inputArtifacts.some((item) => hashes[item.id as keyof typeof hashes] !== item.sha256)) throw new Error('Public input artifact hash mismatch.');
  return structuredClone(problem);
}

export function codeTools(store: WorkspaceStore, actor: string, emit: EmitEvent, taskId: string): AgentTool[] {
  const file = Type.Union([Type.Literal('candidate.js'), Type.Literal('notes.md'), Type.Literal('public-cases.json')]);
  const tool = <S extends TSchema>(name: string, description: string, parameters: S, action: (params: Static<S>, signal?: AbortSignal) => unknown | Promise<unknown>): AgentTool => ({
    name, label: name, description, parameters,
    execute: async (_id, params, signal) => {
      store.consumeTool(signal);
      return store.track(async () => {
        const result = await action(params as Static<S>, signal);
        const args = params as { name: string; text: string };
        emit('member.bounty.file_tool', { name, ...(name === 'write_file' ? { file: args.name, sha256: contentHash(args.text) } : {}),
          ...(name === 'read_file' ? { file: args.name } : {}), ...(name === 'import_artifact' ? { ref: (params as { ref: string }).ref } : {}),
          ...(name === 'export_artifact' ? { artifact: result } : {}), ...(name === 'run_public' ? { result } : {}) }, { agentId: actor, taskId });
        return { content: [{ type: 'text', text: JSON.stringify(result) }], details: {} };
      });
    },
  });
  return [
    tool('read_file', 'Read one file in YOUR private workspace.', Type.Object({ name: file }, { additionalProperties: false }), (p) => ({ name: p.name, text: store.read(actor, p.name) })),
    tool('write_file', 'Replace a private draft candidate.js or notes.md. A write is not a submission; inspect syntax diagnostics.', Type.Object({ name: file, text: Type.String({ maxLength: 65536 }) }, { additionalProperties: false }), async (p, signal) => {
      const before = store.read(actor, p.name); store.write(actor, p.name, p.text);
      const syntax = p.name === 'candidate.js' ? await checkSyntax(p.text, signal) : null;
      return { written: p.name, hash: contentHash(p.text), changed: before !== p.text, state: syntax?.status === 'valid' ? 'syntax_complete_candidate' : 'draft', syntax };
    }),
    tool('run_public', 'Execute your current candidate in a restricted guest on immutable PUBLIC examples. No hidden feedback.', Type.Object({}, { additionalProperties: false }), (_p, signal) => store.check(actor, signal)),
    tool('export_artifact', 'Publish a frozen content-addressed copy of your candidate.js for handoff.', Type.Object({}, { additionalProperties: false }), () => store.export(actor)),
    tool('list_artifacts', 'List explicitly published candidates, including producer IDs. Private files are excluded.', Type.Object({}, { additionalProperties: false }), () => store.list()),
    tool('import_artifact', 'Copy one published candidate to YOUR private candidate.js.', Type.Object({ ref: Type.String({ pattern: '^sha256:[a-f0-9]{64}$' }) }, { additionalProperties: false }), (p) => { store.import(actor, p.ref); return { imported: p.ref }; }),
  ];
}
