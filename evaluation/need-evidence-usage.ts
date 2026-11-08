/** Completeness is a claim about provider fields, not a zero-filled local total. */
export function providerUsageCompleteV2(value:any):boolean{
 return !!value&&value.prompt_tokens>0&&['prompt_tokens','completion_tokens','total_tokens'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0)&&
  value.total_tokens===value.prompt_tokens+value.completion_tokens;
}
