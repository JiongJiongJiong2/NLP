import type { AgentTool } from '@mariozechner/pi-agent-core';
import { Type, type Static } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';

const name = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_]{0,39}$' });
const operation = Type.Union([
  Type.Literal('sum'), Type.Literal('difference'), Type.Literal('product'), Type.Literal('ratio'),
  Type.Literal('power'), Type.Literal('min'), Type.Literal('max'),
]);
const step = Type.Object({
  name,
  operation,
  operands: Type.Array(name, { minItems: 1, maxItems: 64, description: 'Named inputs or earlier steps, in order.' }),
}, { additionalProperties: false });

const parameters = Type.Object({
  reviewArtifact: Type.Optional(Type.String({ minLength: 1, maxLength: 500, pattern: '\\S', description: 'When reviewing a file, give its relative path after reading the same version with workspace_read in this task.' })),
  inputs: Type.Array(Type.Object({
    name, value: Type.Number(),
    source: Type.String({ minLength: 1, maxLength: 300, description: 'Source path/URL and row, field or excerpt; identify assumed constants explicitly.' }),
  }, { additionalProperties: false }), { minItems: 1, maxItems: 64 }),
  steps: Type.Array(step, { minItems: 1, maxItems: 64 }),
}, { additionalProperties: false });

type Calculation = Static<typeof parameters>;
type Operation = Static<typeof operation>;

export interface CalculationReceipt {
  toolCallId: string;
  reviewArtifact?: string;
  arithmetic: 'IEEE-754 binary64';
  inputs: Calculation['inputs'];
  steps: Array<Static<typeof step> & { value: number }>;
}

function calculate(op: Operation, operands: number[]): number {
  if (['difference', 'ratio', 'power'].includes(op) && operands.length !== 2) {
    throw new Error(`${op} needs exactly two operands.`);
  }
  switch (op) {
    case 'sum': return operands.reduce((a, b) => a + b);
    case 'product': return operands.reduce((a, b) => a * b);
    case 'difference': return operands[0]! - operands[1]!;
    case 'ratio':
      if (operands[1] === 0) throw new Error('Division by zero.');
      return operands[0]! / operands[1]!;
    case 'power': return Math.pow(operands[0]!, operands[1]!);
    case 'min': return Math.min(...operands);
    case 'max': return Math.max(...operands);
  }
}

/** A bounded arithmetic checker for the role that claimed this work. Source locators are supplied by that role. */
export function createVerifiedCalculationTool(
  guardWork: () => void,
  record: (receipt: CalculationReceipt) => void,
): AgentTool {
  return {
    name: 'verify_calculation',
    label: 'Recompute numeric claims',
    description: 'Recompute arithmetic with named numeric inputs, source locators and ordered steps. Use sum/product/min/max for one or more operands, difference/ratio/power for exactly two in order. A step may refer to earlier results. Read the cited sources yourself, then compare returned values with the artifact under review. Calculations use double precision.',
    parameters,
    execute: async (toolCallId, args, signal) => {
      guardWork();
      signal?.throwIfAborted();
      if (!Value.Check(parameters, args)) throw new Error('Invalid calculation. Supply bounded named inputs and steps from the tool schema.');
      const values = new Map<string, number>();
      for (const input of args.inputs) {
        if (!Number.isFinite(input.value) || !input.source.trim()) throw new Error('Every input needs a finite value and source locator.');
        if (values.has(input.name)) throw new Error(`Duplicate calculation name: ${input.name}`);
        values.set(input.name, input.value);
      }
      const steps = args.steps.map(item => {
        if (values.has(item.name)) throw new Error(`Duplicate calculation name: ${item.name}`);
        const operands = item.operands.map(ref => {
          const value = values.get(ref);
          if (value === undefined) throw new Error(`Unknown or forward operand: ${ref}`);
          return value;
        });
        const value = calculate(item.operation, operands);
        if (!Number.isFinite(value)) throw new Error(`Non-finite result at ${item.name}.`);
        values.set(item.name, value);
        return { ...item, value };
      });
      const receipt: CalculationReceipt = { toolCallId, ...(args.reviewArtifact ? { reviewArtifact: args.reviewArtifact } : {}),
        arithmetic: 'IEEE-754 binary64', inputs: args.inputs, steps };
      record(receipt);
      return { content: [{ type: 'text', text: JSON.stringify(steps.map(({ name, value }) => ({ name, value }))) }], details: receipt };
    },
  };
}
