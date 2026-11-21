import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type } from '@sinclair/typebox';
import type { AgentSandbox } from './sandbox.js';

const argvSchema = Type.Array(Type.String({ maxLength: 100000 }), { minItems: 1, maxItems: 100 });
const pathSchema = Type.String({ minLength: 1, maxLength: 1000 });
const answer = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value) }], details: value as Record<string, unknown> });

/** Each closure is bound to one agent's Docker volume. Pi records actual requests and observations. */
export function createSandboxTools(sandbox: AgentSandbox): AgentTool[] {
  return [
    { name: 'sandbox_read', label: 'Read private file', description: 'Read UTF-8 source or data in your private workspace, with a full-file SHA and pagination.',
      parameters: Type.Object({ path: pathSchema, offset: Type.Optional(Type.Integer({ minimum: 0 })), maxChars: Type.Optional(Type.Integer({ minimum: 1, maximum: 100000 })) }),
      execute: async (_id, params, signal) => {
        const p = params as { path: string; offset?: number; maxChars?: number };
        return answer(await sandbox.readFile(p.path, { ...p, signal }));
      } },
    { name: 'sandbox_write', label: 'Write private file', description: 'Write a UTF-8 source/data file in your private sandbox. Returns the actual bytes and SHA after writing.',
      parameters: Type.Object({ path: pathSchema, content: Type.String({ maxLength: 1048576 }) }),
      execute: async (_id, params, signal) => { const p = params as { path: string; content: string }; return answer(await sandbox.writeFile(p.path, p.content, signal)); } },
    { name: 'sandbox_list', label: 'List private files', description: 'List your private source/data files and hashes; dependency and Git internals are omitted.',
      parameters: Type.Object({}), execute: async (_id, _params, signal) => answer(await sandbox.listFiles(signal)) },
    { name: 'sandbox_delete', label: 'Delete private file', description: 'Delete one regular file in your own private workspace. Published stage snapshots are managed separately.',
      parameters: Type.Object({ path: pathSchema }), execute: async (_id, params, signal) => answer(await sandbox.deleteFile((params as { path: string }).path, signal)) },
    { name: 'sandbox_exec', label: 'Execute code or tests', description: 'Execute an argv command in your private isolated workspace. Python3, Node and Git are installed. Network is disabled: a registered service URL at 127.0.0.1 is a host URL, unreachable from sandbox_exec. Use browser_run with its serviceId for that service. Choose and actually run your tests here; stdout/stderr/exit status are real. Use Python/Node standard libraries for portable applications.',
      parameters: Type.Object({ argv: argvSchema, cwd: Type.Optional(Type.String()), timeoutMs: Type.Optional(Type.Integer({ minimum: 1, maximum: 120000 })) }),
      execute: async (_id, params, signal) => { const p = params as { argv: string[]; cwd?: string; timeoutMs?: number }; return answer(await sandbox.execute(p.argv, { ...p, signal })); } },
    { name: 'sandbox_start_service', label: 'Start application', description: 'Start a long-running app in your sandbox. Bind the server to 0.0.0.0 at the specified container port. Returns an actual HOST loopback URL for browser testing via browser_run(serviceId); sandbox_exec cannot reach this host URL. The service uses your private files and remains until stopped or run cleanup.',
      parameters: Type.Object({ argv: argvSchema, port: Type.Integer({ minimum: 1024, maximum: 65535 }), cwd: Type.Optional(Type.String()) }),
      execute: async (_id, params, signal) => { const p = params as { argv: string[]; port: number; cwd?: string }; return answer(await sandbox.startService(p.argv, p.port, { cwd: p.cwd, signal })); } },
    { name: 'sandbox_stop_service', label: 'Stop own application', description: 'Stop one service previously started by your own agent.',
      parameters: Type.Object({ id: Type.String() }), execute: async (_id, params) => { await sandbox.stopService((params as { id: string }).id); return answer({ stopped: true }); } },
    { name: 'sandbox_service_logs', label: 'Inspect own service logs', description: 'Read bounded recent stdout/stderr from one of your own application services.',
      parameters: Type.Object({ id: Type.String() }), execute: async (_id, params) => answer(await sandbox.serviceLogs((params as { id: string }).id)) },
    { name: 'sandbox_git_status', label: 'Inspect private Git status', description: 'Execute git status in your private project repository.',
      parameters: Type.Object({}), execute: async (_id, _params, signal) => answer(await sandbox.gitStatus(signal)) },
    { name: 'sandbox_git_diff', label: 'Inspect private Git diff', description: 'Execute git diff in your private project repository.',
      parameters: Type.Object({}), execute: async (_id, _params, signal) => answer(await sandbox.gitDiff(signal)) },
    { name: 'sandbox_git_commit', label: 'Commit private project changes', description: 'Initialize a local Git repository if needed, stage your private project files and create a real agent-attributed commit. This tool does not publish or push to a remote repository.',
      parameters: Type.Object({ message: Type.String({ minLength: 1, maxLength: 4000 }) }),
      execute: async (_id, params, signal) => answer(await sandbox.gitCommit((params as { message: string }).message, signal)) },
  ];
}
