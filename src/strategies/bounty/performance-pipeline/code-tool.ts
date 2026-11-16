import { Type } from '@sinclair/typebox';
import type { AgentTool } from '@mariozechner/pi-agent-core';
import { executeCode } from '../../../services/code-executor.js';
import { parse } from '../text-evidence/contracts.js';
/** Reuses the existing QuickJS worker; code receives no files, network, model key or host bridge. */
export function isolatedCodeTool(): AgentTool {
  const schema = Type.Object({ code: Type.String({ minLength: 1, maxLength: 64000 }), inputs: Type.Array(Type.Any(), { minItems: 1, maxItems: 16 }) }, { additionalProperties: false });
  return { name: 'run_isolated_js', label: 'run_isolated_js', parameters: schema,
    description: 'Run your synchronous JS module export solve(input) on up to16 JSON inputs in the isolated QuickJS guest. No host filesystem/network/process. One tool invocation; individual case outcomes logged separately. Self tests are not hidden task grading.',
    execute: async (_id, input, signal) => {
      const p = parse(schema, input); signal?.throwIfAborted();
      const result = await executeCode(p.code, p.inputs, { signal, timeoutMs: 2000 });
      return { content: [{ type: 'text', text: JSON.stringify(result) }], details: { executedCases: result.cases.length, failedCaseCount: result.cases.filter(c => !c.ok).length, executionStatus: result.status } };
    } };
}
