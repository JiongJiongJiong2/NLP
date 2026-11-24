import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';

interface SourcePack {
  schemaVersion: number;
  id: string;
  version: string;
  title: string;
  source: { archiveSha256: string; files: { path: string; sha256: string }[] };
  scenarios: {
    id: string;
    title: string;
    agents: { id: string; systemPrompt: string; capabilities: string[] }[];
    stages: { id: string; title: string; prompt: string }[];
  }[];
}

const root = join('benchmarks', 'mid-test');
const pack = JSON.parse(readFileSync(join(root, 'pack.json'), 'utf8')) as SourcePack;
const scenarioSources = [
  ['software', 'scenario_1_software_engineering 2', ['lead', 'dev', 'qa', 'release']],
  ['newsroom', 'scenario_2_newsroom 2', ['chief_editor', 'reporter', 'fact_checker', 'editor']],
  ['fund', 'scenario_3_securities_fund 2', ['fund_manager', 'research', 'risk', 'marketing']],
] as const;

function sourceText(path: string): string {
  return readFileSync(join(root, 'source', path), 'utf8').replace(/^\uFEFF/, '');
}

function textBlocks(markdown: string): string[] {
  return [...markdown.matchAll(/```text\r?\n([\s\S]*?)\r?\n```/g)].map((match) => match[1]!);
}

function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : [relative(root, path).replaceAll('\\', '/')];
  });
}

test('Mid_Test source inventory preserves all ten files and their archive provenance', () => {
  assert.equal(pack.schemaVersion, 1);
  assert.equal(pack.id, 'mid-test');
  assert.equal(pack.version, '1.0.0');
  assert.equal(pack.title, sourceText('README.md').split(/\r?\n/, 1)[0]!.replace(/^# /, ''));
  assert.equal(pack.source.archiveSha256, 'e104fedbb6db46399936c69251ca2843dfa1e5845441f0a17af6e1af88cf25f2');
  assert.equal(pack.source.files.length, 10);
  assert.equal(new Set(pack.source.files.map((file) => file.path)).size, 10);
  assert.deepEqual(pack.source.files.map((file) => file.path).sort(), sourceFiles(join(root, 'source')).sort());
  for (const file of pack.source.files) {
    assert.ok(file.path.startsWith('source/'));
    assert.ok(!file.path.includes('__MACOSX'));
    assert.equal(createHash('sha256').update(readFileSync(join(root, file.path))).digest('hex'), file.sha256, file.path);
  }
});

test('Mid_Test roles and both stages match the original Markdown prompts exactly', () => {
  assert.deepEqual(pack.scenarios.map((scenario) => scenario.id), scenarioSources.map(([id]) => id));
  for (const [id, directory, expectedAgentIds] of scenarioSources) {
    const scenario = pack.scenarios.find((item) => item.id === id)!;
    const initialization = sourceText(`${directory}/01_role_initialization.md`);
    const roleIds = [...initialization.matchAll(/^\|\s*`([^`]+)`\s*\|/gm)].map((match) => match[1]!);
    assert.equal(scenario.title, initialization.split(/\r?\n/, 1)[0]!.replace(/^# /, ''));
    assert.deepEqual(roleIds, [...expectedAgentIds]);
    assert.deepEqual(scenario.agents.map((agent) => agent.id), roleIds);
    assert.deepEqual(scenario.agents.map((agent) => agent.systemPrompt), textBlocks(initialization));
    assert.ok(scenario.agents.every((agent) => agent.capabilities.length === 0));
    assert.deepEqual(scenario.stages.map((stage) => stage.id), ['task-1', 'task-2']);
    for (const [index, stage] of scenario.stages.entries()) {
      const markdown = sourceText(`${directory}/0${index + 2}_task_${index + 1}.md`);
      assert.equal(stage.title, markdown.split(/\r?\n/, 1)[0]!.replace(/^# /, ''));
      assert.deepEqual([stage.prompt], textBlocks(markdown));
    }
  }
});
