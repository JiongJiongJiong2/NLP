/** Narrow checks for two observed metadata errors; domain correctness uses the independent verifier. */
export function metadataFailures(path: string, text: string, suppliedCheckIds: readonly string[]): { id: string; message: string }[] {
  const failures: { id: string; message: string }[] = [];
  if (suppliedCheckIds.length && /check\s+IDs?\s+(?:were|was|have been)\s+(?:not|never)\s+provided/iu.test(text)) {
    failures.push({ id: `provenance.${path}.check-id-denial`,
      message: 'The controller supplied check IDs to this order. Remove the contrary statement. Describe your static inspection and distinguish supplied identifiers from personally executed tests.' });
  }
  if (['booking-usage.md', 'usage.md'].includes(path)
      && /validation\s+status\s+(?:is|remains)\s+pending\s+independent\s+execution/iu.test(text)) {
    failures.push({ id: `provenance.${path}.stale-status`,
      message: 'This document is retained after verification. State that the author did not execute the examples and refer readers to the controller stage handoff for current verification results.' });
  }
  return failures;
}
