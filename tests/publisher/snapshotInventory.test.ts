import { describe, it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import AdmZip from 'adm-zip';
import { renderSnapshotInventory } from '../../src/renderers/snapshotInventoryRenderer.js';
import { serialize } from '../../src/docmodel/MarkdownSerializer.js';
import { buildWikiPages } from '../../src/publisher/wikiAssembler.js';
import { buildWordDocument } from '../../src/publisher/docAssembler.js';
import { aConfig } from '../fixtures/config.js';
import { aSolution, aTable } from '../fixtures/ir.js';

const solution = () => aSolution({
  tables: [],
  snapshotProvenance: {
    generatedUtc: '2026-12-04T00:00:00Z', sourceSolutions: ['AcmeDemo', 'ContosoDemo'],
    complete: false, retrieveAsIfPublished: true,
  },
  componentInventory: [
    { componentType: 300, componentTypeName: 'canvasapp', objectId: '11111111-1111-1111-1111-111111111111', name: 'Canvas | App', isManaged: true, status: 'resolved' },
    { componentType: 999, componentTypeName: 'UnmappedType_999', objectId: '22222222-2222-2222-2222-222222222222', name: null, isManaged: null, status: 'unmapped' },
    { componentType: 20, componentTypeName: 'role', objectId: '33333333-3333-3333-3333-333333333333', name: 'Missing role', isManaged: null, status: 'failed' },
  ],
});

describe('snapshot inventory output', () => {
  it('omits the new section for legacy XML-derived IR', () => {
    expect(renderSnapshotInventory(aSolution())).toEqual([]);
  });

  it('distinguishes captured definitions from detailed documentation and failed retrievals', () => {
    const markdown = serialize(renderSnapshotInventory(solution()));
    expect(markdown).toContain('deduplicated union');
    expect(markdown).toContain('Incomplete capture');
    expect(markdown).toContain('Captured');
    expect(markdown).toContain('Unmapped');
    expect(markdown).toContain('Retrieval failed');
    expect(markdown).toContain('Canvas \\| App');
    expect(markdown.indexOf('Missing role')).toBeLessThan(markdown.indexOf('Canvas'));
  });

  it('includes snapshot provenance and inventory in the wiki assembler', () => {
    const config = aConfig({ wiki: {
      organisation: 'fictional', project: 'Acme', wikiIdentifier: 'Acme.wiki',
      parentPath: '/Docs', pat: 'fictional-test-token',
    } });
    const model = solution();
    const page = buildWikiPages(config, [model], model, []).find(p => p.path === '/Docs/Dataverse Snapshot');
    expect(page?.content).toContain('AcmeDemo');
    expect(page?.content).toContain('ContosoDemo');
    expect(page?.content).toContain('canvasapp (300)');
  });

  it('counts the union once while retaining both source solution rows in the overview', () => {
    const config = aConfig({ wiki: {
      organisation: 'fictional', project: 'Acme', wikiIdentifier: 'Acme.wiki',
      parentPath: '/Docs', pat: 'fictional-test-token',
    } });
    const union = solution();
    union.tables = [aTable()];
    const sources = [aSolution({ uniqueName: 'AcmeDemo', tables: [] }), aSolution({ uniqueName: 'ContosoDemo', tables: [] })];
    const overview = buildWikiPages(config, sources, union, []).find(p => p.path === '/Docs/Overview')?.content;
    expect(overview).toMatch(/\| Custom Tables\s*\| 1\s*\|/);
    expect(overview).toContain('AcmeDemo');
    expect(overview).toContain('ContosoDemo');
  });

  it('writes inventory and incompleteness warnings into real Word document XML', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'padocs-snapshot-inventory-'));
    try {
      const output = join(dir, 'snapshot.docx');
      const model = solution();
      await buildWordDocument(aConfig({ output: { wordDiagrams: false } }), dir,
        [model], model, [], [], [], [], [], [], [], [], [], [], [], [], output);
      const xml = new AdmZip(readFileSync(output)).readAsText('word/document.xml');
      expect(xml).toContain('Dataverse Snapshot');
      expect(xml).toContain('Incomplete capture');
      expect(xml).toContain('Canvas | App');
      expect(xml).toContain('Retrieval failed');
      expect(xml).toContain('<w:tbl>');
      expect(xml).not.toContain('`');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
