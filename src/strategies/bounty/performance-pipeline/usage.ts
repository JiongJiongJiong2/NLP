/** Coverage of provider counts, not a claim about billing rates or free cached execution. */
export function completeWireUsage(data: Record<string, unknown>): boolean {
 const usage=data.providerUsage as Record<string,unknown>|undefined;
 return data.usageAvailability==='available'&&[usage?.prompt_tokens,usage?.completion_tokens,usage?.total_tokens].every(value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0);
}
