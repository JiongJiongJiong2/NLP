import { readFileSync } from 'node:fs';
import { CorpusStore } from '../../src/strategies/bounty/text-evidence/corpus.js';
import { parse,TaskSchema,type TextEvidenceTask } from '../../src/strategies/bounty/text-evidence/contracts.js';
/** Public-only adapter. Unknown fields (including hidden answers) are rejected. */
export function loadTextTask(taskPath:string,corpusPath:string):{task:TextEvidenceTask;corpus:CorpusStore}{
 const task=parse(TaskSchema,JSON.parse(readFileSync(taskPath,'utf8'))),corpus=new CorpusStore(JSON.parse(readFileSync(corpusPath,'utf8')));
 if(task.corpusSha256!==corpus.sha256||task.corpusId!==corpus.snapshot().id)throw new Error('ADAPTER_CORPUS_IDENTITY');return{task,corpus};
}
