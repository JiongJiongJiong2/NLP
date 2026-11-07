import { parseConfig, readJson, type RunConfig } from '../src/index.js';

/** Planning/fixtures never load credentials or historical calibration modules. */
export function evidenceConfig(path:string,credentials=false):RunConfig {
 const raw=readJson(path) as any;
 return parseConfig(raw,raw.runtime.provider==='mock'?{}:{
  UST_MODEL:credentials?process.env.UST_MODEL:raw.calibrationTarget?.model,
  UST_BASE_URL:credentials?process.env.UST_BASE_URL:raw.calibrationTarget?.baseUrl,
  UST_API_KEY:credentials?process.env.UST_API_KEY:'offline-plan-placeholder',
 });
}
export function publicEvidenceConfig(config:RunConfig){const result=structuredClone(config);delete result.runtime.apiKey;return result;}
