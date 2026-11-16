import type { ArtifactFile } from '../../../scenarios/workspace.js';
import type { StageContext, ExecutionView } from '../../../scenarios/contracts.js';

/** Transparent lexical allocation, not a trained allocator or confidentiality policy. */
export function allocateContext(context: StageContext, query: string, requiredPaths: readonly string[], maxFiles = 16): { view: ExecutionView; artifacts: ArtifactFile[] } {
  const files = context.workspace.list();
  const byPath = new Map(files.map(f => [f.path, f]));
  const required = [...new Set(requiredPaths)];
  if (required.length > maxFiles) throw new Error('Required evidence exceeds the context file budget');
  if (required.some(path => !byPath.has(path))) throw new Error('Allocated evidence file is missing');
  const terms = [...new Set(query.toLowerCase().replace(/([\p{Script=Han}])/gu, ' $1 ').match(/[\p{L}\p{N}_]+/gu) ?? [])].slice(0, 40);
  const ranked = files.filter(f => !required.includes(f.path)).map(file => {
    const path = file.path.toLowerCase();
    const preview = context.workspace.read(file.path).slice(0, 4000).toLowerCase();
    const score = terms.reduce((s, term) => s + (path.includes(term) ? 3 : 0) + (preview.includes(term) ? 1 : 0), 0);
    return { file, score };
  }).sort((a, b) => b.score - a.score || a.file.path.localeCompare(b.file.path));
  const paths = [...required, ...ranked.slice(0, Math.min(3, maxFiles - required.length)).map(f => f.file.path)];
  return {
    view: { historySequences: [], sharedTaskIds: [], artifactPaths: paths, maxReadChars: 4000 },
    artifacts: paths.map(path => ({ ...byPath.get(path)! })),
  };
}
