import { createReferenceAdapter, type ScenarioAdapter } from '../src/index.js';

/** This runnable adapter is a starting point, not a member research method. */
export function createAdapter(): ScenarioAdapter {
  const reference = createReferenceAdapter();
  return {
    id: 'member-example',
    async runStage(context) {
      // Replace these decisions with your system. Keep every model call behind
      // context.execute(), and let the platform retain artifacts and evidence.
      return reference.runStage(context);
    },
  };
}
