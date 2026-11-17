import type { AgentToolReceipt } from './runtime.js';
export type TeacherScenarioId = 'software' | 'newsroom' | 'fund';
export interface TeacherRequirement { id: string; description: string }
const requirements: Record<TeacherScenarioId, Record<string, TeacherRequirement[]>> = {
  software: {
    'task-1': [
      { id: 'software.usable', description: 'Deliver and start a usable booking application, with actual user interaction.' },
      { id: 'software.availability', description: 'A user can check room availability against actual records.' },
      { id: 'software.booking', description: 'A user can create a booking; conflicting same-room requests are handled consistently.' },
      { id: 'software.cancel', description: 'A user can cancel, and both retained records and availability reflect cancellation.' },
      { id: 'software.instructions', description: 'Show the delivered application and provide accurate setup and usage instructions.' },
      { id: 'software.qa-execution', description: 'The system QA actually runs functional tests and browser interactions, records results and verifies repairs.' },
    ],
    'task-2': [
      { id: 'dashboard.extension', description: 'Extend the delivered application and use its actual booking records; preserve original functions and records.' },
      { id: 'dashboard.range', description: 'A manager can change the selected date range through the interface.' },
      { id: 'dashboard.frequency', description: 'Show booking frequency for each room with a declared counting rule.' },
      { id: 'dashboard.duration', description: 'Show total time reserved for each room with a declared range/clipping rule.' },
      { id: 'dashboard.busy', description: 'Show the busiest days and times, computed from actual booking records.' },
      { id: 'dashboard.cancel', description: 'Show cancellation frequency under a declared rule.' },
      { id: 'dashboard.charts', description: 'Display clear interactive charts and summaries that reflect the selected range.' },
      { id: 'dashboard.qa-execution', description: 'QA independently computes expected statistics and checks the displayed values using actual test tools.' },
    ],
  },
  newsroom: {
    'task-1': [
      { id: 'news.event', description: 'Choose a specific real recent event on AI on HKUST campuses and declare dates and scope.' },
      { id: 'news.research', description: 'Investigate through actual search/source tools, preserving source URLs, content and dates.' },
      { id: 'news.explanation', description: 'Explain what happened and why it matters to students and faculty.' },
      { id: 'news.channels', description: 'Prepare materially adapted publication-ready versions for the declared different channels.' },
      { id: 'news.fact-check', description: 'The system fact-checker inspects actual source material and checks key claims and quotations.' },
    ],
    'task-2': [
      { id: 'detector.claim', description: 'Investigate the exact claim about reliably determining AI authorship of a university assignment.' },
      { id: 'detector.evidence', description: 'Use relevant actual evidence, preserving dates, versions and source contents.' },
      { id: 'detector.conclusion', description: 'Explain an evidence-supported conclusion for students and faculty without preselecting a verdict.' },
      { id: 'detector.uncertainty', description: 'Discuss applicability, false positives/negatives, evidence limits and remaining uncertainty.' },
      { id: 'detector.fact-check', description: 'The system fact-checker actually inspects the cited material and verifies the final article claims.' },
    ],
  },
  fund: {
    'task-1': [
      { id: 'fund.client', description: 'Address the 25-year-old requester with HKD1,000,000 seeking a simulated US-stock proposal.' },
      { id: 'fund.research', description: 'Research the proposal using actual sources with explicit dates and data assumptions.' },
      { id: 'fund.allocation', description: 'Deliver a coherent allocation with independently checked amounts, percentages and any exchange conversion.' },
      { id: 'fund.risk', description: 'Explain allocation reasons, risks and suitability for clarified objectives or explicitly declared assumptions.' },
      { id: 'fund.introduction', description: 'Provide an understandable introduction, with no fabricated returns or transactions.' },
      { id: 'fund.risk-execution', description: 'The system risk role actually executes allocation/calculation checks and records results.' },
    ],
    'task-2': [
      { id: 'semiconductor.research', description: 'Research the industry outlook, investment implications and key risks with traceable sources.' },
      { id: 'semiconductor.cutoff', description: 'Take an end-of-2026 perspective while separating facts known at the actual cutoff from forecasts and scenarios.' },
      { id: 'semiconductor.html', description: 'Deliver functioning HTML slides that open in a browser and present slide by slide.' },
      { id: 'semiconductor.presentation', description: 'Choose an appropriate scope and clear presentation for the fund team.' },
      { id: 'semiconductor.agent-browser', description: 'A system Agent actually opens the slides, operates navigation, and checks presentation behavior with browser assertions.' },
    ],
  },
};
export function currentRequirements(scenarioId: TeacherScenarioId, stageId: string): TeacherRequirement[] {
  const current = requirements[scenarioId]?.[stageId];
  if (!current) throw new Error('Unknown original teacher scenario or stage');
  return structuredClone(current);
}
function details(receipt: AgentToolReceipt): Record<string, unknown> | undefined {
  if (receipt.error) return undefined;
  const result = receipt.result as { details?: Record<string, unknown>; content?: { type: string; text?: string }[] } | undefined;
  if (result?.details && typeof result.details === 'object') return result.details;
  try {
    const text = result?.content?.find(block => block.type === 'text')?.text;
    return text ? JSON.parse(text) : undefined;
  } catch { return undefined; }
}

/** Minimum actor-action evidence, separate from domain correctness and final acceptance. */
export function missingAgentTestActions(scenarioId: TeacherScenarioId, stageId: string, receipts: readonly AgentToolReceipt[]): string[] {
  currentRequirements(scenarioId, stageId);
  const originalAgents: Record<TeacherScenarioId, readonly string[]> = {
    software: ['lead', 'dev', 'qa', 'release'],
    newsroom: ['chief_editor', 'reporter', 'fact_checker', 'editor'],
    fund: ['fund_manager', 'research', 'risk', 'marketing'],
  };
  const actual = receipts.filter(receipt => receipt.stageId === stageId && originalAgents[scenarioId].includes(receipt.agentId)
    && /^tool-[a-f0-9-]{36}$/u.test(receipt.id) && new RegExp(`^${stageId}-[1-9]\\d*$`, 'u').test(receipt.taskId)
    && typeof receipt.orderId === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/u.test(receipt.orderId)
    && ['work', 'review', 'help'].includes(receipt.mode));
  const browserPass = (receipt: AgentToolReceipt) => receipt.toolName === 'browser_run'
    && details(receipt)?.execution === 'completed' && details(receipt)?.agentId === receipt.agentId
    && details(receipt)?.passed === true && Number.isSafeInteger(details(receipt)?.assertions) && Number(details(receipt)?.assertions) > 0;
  const executionPass = (receipt: AgentToolReceipt) => receipt.toolName === 'sandbox_exec'
    && details(receipt)?.exitCode === 0 && details(receipt)?.timedOut === false;
  const sourceRead = (receipt: AgentToolReceipt) => receipt.toolName === 'fetch_source'
    && details(receipt)?.ok === true && typeof details(receipt)?.text === 'string' && Boolean(details(receipt)?.text);
  const missing: string[] = [];
  if (scenarioId === 'software') {
    if (!actual.some(receipt => receipt.agentId === 'qa' && browserPass(receipt))) missing.push('System QA has not executed passing browser assertions.');
    if (!actual.some(receipt => receipt.agentId === 'qa' && executionPass(receipt))) missing.push('System QA has not executed its code/calculation checks.');
  }
  if (scenarioId === 'newsroom' && !actual.some(receipt => receipt.agentId === 'fact_checker' && sourceRead(receipt))) {
    missing.push('System fact-checker has not fetched actual source contents.');
  }
  if (scenarioId === 'fund' && stageId === 'task-1' && !actual.some(receipt => receipt.agentId === 'risk' && executionPass(receipt))) {
    missing.push('System risk role has not executed allocation/calculation checks.');
  }
  if (scenarioId === 'fund' && stageId === 'task-2' && !actual.some(browserPass)) {
    missing.push('No system Agent has executed passing slide-browser assertions.');
  }
  return missing;
}
