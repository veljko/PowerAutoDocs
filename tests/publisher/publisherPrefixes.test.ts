import { it, expect } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { dump } from 'js-yaml';
import AdmZip from 'adm-zip';
import { writeMixedPublisherSolution } from '../fixtures/mixedPublisherSolution.js';
import { aConfig } from '../fixtures/config.js';
import { parseSolutionManifest } from '../../src/parsers/solutionManifestParser.js';
import { parseSolution } from '../../src/parsers/solutionParser.js';
import { buildWikiPages } from '../../src/publisher/wikiAssembler.js';

it('uses explicit component prefixes for ERD without rewriting publisher metadata', () => {
  const dir = mkdtempSync(join(tmpdir(), 'padocs-prefix-erd-'));
  try {
    writeMixedPublisherSolution(dir);
    const config = aConfig({ wiki: { organisation: 'fictional', project: 'Demo', wikiIdentifier: 'Demo.wiki', parentPath: '/Docs', pat: 'fictional-token' } });
    const solution = parseSolutionManifest(dir);
    solution.publisherPrefixes = ['sol1', 'sol2'];
    solution.tables = parseSolution(dir, config, solution.publisherPrefixes);
    const dataModel = buildWikiPages(config, [solution], solution, []).find(p => p.path === '/Docs/Data Model');
    expect(dataModel?.content).toContain('Parent ||--o{ Child');
    expect(dataModel?.content).not.toContain('Other ||--o{ Child');
    expect(solution.publisher.prefix).toBe('manifest');
    delete solution.publisherPrefixes;
    const legacy = buildWikiPages(config, [solution], solution, []).find(p => p.path === '/Docs/Data Model');
    expect(legacy?.content).not.toContain(':::mermaid');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

it('documents one mixed-prefix XML folder through the real CLI, with plural selection overriding the legacy field', () => {
  const dir = mkdtempSync(join(tmpdir(), 'padocs-prefix-cli-'));
  try {
    const solutionPath = join(dir, 'solution');
    writeMixedPublisherSolution(solutionPath);
    const outputPath = join(dir, 'output');
    writeFileSync(join(dir, 'doc-gen.config.yml'), dump({
      solutions: [{ path: solutionPath, publisherPrefix: 'legacy', publisherPrefixes: ['sol1', 'sol2'] }],
      output: { path: outputPath, word: true, wiki: false, pdf: false, wordDiagrams: false },
      components: { flows: false, classicWorkflows: false, plugins: false, webResources: false, forms: false, views: false, emailTemplates: false, environmentVariables: { enabled: false }, connectionReferences: false },
      aiEnrichment: { enabled: false },
    }));
    const stdout = execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), resolve('src', 'index.ts')], {
      cwd: dir, env: { ...process.env, DOC_GEN_CONFIG_DIR: dir }, encoding: 'utf8', timeout: 30000,
    });
    expect(stdout).toContain('Word document written');
    const xml = new AdmZip(readFileSync(join(outputPath, 'solution-documentation.docx'))).readAsText('word/document.xml');
    expect(xml).toContain('sol1 Priority');
    expect(xml).toContain('sol2 Priority');
    expect(xml).not.toContain('sol10 Priority');
    expect(xml).toContain('sol2_parent_child');
    expect(xml).not.toContain('sol10_other_child');
    expect((stdout.match(/Processing: /g) ?? [])).toHaveLength(1);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
