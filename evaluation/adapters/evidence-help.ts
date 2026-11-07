import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { contentHash } from '../../src/services/workspaces.js';
import { parseTaskPackages, type TaskPackage } from '../contracts.js';
import type { RuleQuestion } from '../../src/strategies/bounty/verification-protocol.js';
export interface EvidenceProblem {id:string;family:string;prompt:string;rules:{id:string;text:string}[];seed:string;checkpointSource:string;
 publicCases:{input:unknown;expected:unknown}[];question:RuleQuestion;prehistory:{kind:string;description:string;measuredPrefix:boolean}}
export function evidenceProblems():EvidenceProblem[]{return JSON.parse(readFileSync(new URL('../fixtures/evidence-help-v1/public.json',import.meta.url),'utf8'));}
export function evidenceTasks():TaskPackage[]{return parseTaskPackages(evidenceProblems().map(p=>({id:p.id,dataset:'evidence-help-dev-v1',revision:'1',domain:'rule-check-js',family:p.family,split:'dev',
 prompt:p.prompt,inputArtifacts:[{id:'candidate.js',sha256:contentHash(p.seed)},{id:'public-cases.json',sha256:contentHash(JSON.stringify(p.publicCases))}],environment:{kind:'quickjs-function',version:'quickjs-0.31.0'},limits:{logicalCalls:24,wallTimeMs:600000}})));}
export function loadEvidenceProblem(task:TaskPackage){const canonical=evidenceTasks().find(t=>t.id===task.id),problem=evidenceProblems().find(p=>p.id===task.id);
 if(!canonical||!problem||!isDeepStrictEqual({...canonical,limits:task.limits},task))throw new Error('UNKNOWN_EVIDENCE_TASK_OR_INPUT_HASH');return structuredClone(problem);}
