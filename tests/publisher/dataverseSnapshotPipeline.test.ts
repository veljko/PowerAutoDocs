import { it, expect } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { dump } from 'js-yaml';
import AdmZip from 'adm-zip';
import { captureSnapshot, type ReadService } from '../../src/dataverse/exporter.js';
import type { MetadataService } from '../../src/dataverse/metadataRepository.js';
import { writeSnapshot } from '../../src/dataverse/snapshotWriter.js';
import { loadSnapshot, parseSnapshot } from '../../src/parsers/snapshotParser.js';
import { buildWikiPages } from '../../src/publisher/wikiAssembler.js';
import { buildWordDocument } from '../../src/publisher/docAssembler.js';
import { aConfig } from '../fixtures/config.js';

const id = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const label = (value: string) => ({ UserLocalizedLabel: { Label: value, LanguageCode: 1033 } });

it('captures, saves, loads and documents a fictional Dataverse union without a live environment', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'padocs-dataverse-pipeline-'));
  try {
    const entity = {
      MetadataId: id(2), LogicalName: 'acme_widget', SchemaName: 'acme_Widget',
      DisplayName: label('Widget'), DisplayCollectionName: label('Widgets'), Description: label('Fictional widgets'),
      IsManaged: true, IsCustomEntity: true, IsActivity: false,
      Attributes: [{
        MetadataId: id(3), LogicalName: 'acme_name', SchemaName: 'acme_Name', DisplayName: label('Widget Name'),
        Description: label('A fictional name'), AttributeType: 'String', RequiredLevel: { Value: 'ApplicationRequired' },
        IsCustomAttribute: true, IsManaged: true, MaxLength: 100, Format: 'Text',
      }],
      OneToManyRelationships: [], ManyToManyRelationships: [],
    };
    const service: ReadService = {
      async list(path) {
        if (path.startsWith('solutions?')) return [{ solutionid: id(1), uniquename: 'AcmeDemo', friendlyname: 'Acme Demo', version: '1.0.0.0', ismanaged: true,
          publisherid: { uniquename: 'Acme', friendlyname: 'Acme Publisher', customizationprefix: 'acme' } }];
        if (path.startsWith('solutioncomponents?')) return [
          { componenttype: 1, objectid: id(2), rootcomponentbehavior: 0, _solutionid_value: id(1) },
          { componenttype: 300, objectid: id(4), rootcomponentbehavior: 1, _solutionid_value: id(1) },
          { componenttype: 10142, objectid: id(5), rootcomponentbehavior: 1, _solutionid_value: id(1) },
        ];
        if (/^(systemforms|savedqueries|savedqueryvisualizations)\?/.test(path)) return [];
        throw new Error('Unexpected synthetic collection request');
      },
      async get(path) {
        if (path.startsWith('canvasapps(')) return { canvasappid: id(4), name: 'Acme Canvas', displayname: 'Acme Canvas', ismanaged: true };
        if (path.startsWith('connectionreferences(')) return { connectionreferenceid: id(5), connectionreferencelogicalname: 'acme_dataverse', connectionreferencedisplayname: 'Dataverse', connectorid: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps', ismanaged: true };
        throw new Error('Unexpected synthetic record request');
      },
    };
    const metadata: MetadataService = {
      async retrieveEntity() { return entity; },
      async retrieveAttribute() { throw new Error('Unexpected standalone attribute'); },
      async retrieveRelationship() { throw new Error('Unexpected standalone relationship'); },
    };
    const captured = await captureSnapshot(service, metadata, ['AcmeDemo'], { generatedUtc: '2026-12-04T00:00:00Z' });
    expect(captured.manifest.complete).toBe(true);
    expect(captured.index.components.map(c => c.componentType)).toEqual([1, 2, 300, 10142]);
    const snapshotPath = join(dir, 'resolved-definitions');
    await writeSnapshot(captured, snapshotPath, join(dir, 'solution-components.json'));
    const loaded = loadSnapshot(snapshotPath);
    const config = aConfig({ output: { wordDiagrams: false }, wiki: {
      organisation: 'fictional', project: 'Acme', wikiIdentifier: 'Acme.wiki', parentPath: '/Docs', pat: 'fictional-token',
    } });
    const parsed = parseSnapshot(loaded, config);
    expect(parsed.solution.tables[0].columns[0].isRequired).toBe(true);
    expect(parsed.connectionReferences[0].logicalName).toBe('acme_dataverse');
    expect(parsed.solution.componentInventory?.map(c => c.componentType)).toContain(300);
    const pages = buildWikiPages(config, [parsed.solution], parsed.solution, [], [], [], [], [], [], [], parsed.connectionReferences);
    expect(pages.find(p => p.path === '/Docs/Data Model/Widget/Columns')?.content).toContain('Widget Name');
    expect(pages.find(p => p.path === '/Docs/Dataverse Snapshot')?.content).toContain('Acme Canvas');
    const output = join(dir, 'documentation.docx');
    await buildWordDocument(config, dir, [parsed.solution], parsed.solution, [], [], [], [], [], [], [], parsed.connectionReferences, [], [], [], [], output);
    const xml = new AdmZip(readFileSync(output)).readAsText('word/document.xml');
    expect(xml).toContain('Widget Name');
    expect(xml).toContain('Acme Canvas');
    expect(xml).toContain('acme_dataverse');
    expect(xml).toContain('deduplicated union');
    expect(xml).not.toContain('Incomplete capture');

    writeFileSync(join(dir, 'doc-gen.config.yml'), dump({
      snapshot: { path: './resolved-definitions' },
      output: { path: dir, word: true, wiki: false, pdf: false, wordDiagrams: false, wordFilename: 'cli.docx' },
      aiEnrichment: { enabled: false },
    }));
    const stdout = execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), resolve('src', 'index.ts')], {
      cwd: dir, env: { ...process.env, DOC_GEN_CONFIG_DIR: dir }, encoding: 'utf8', timeout: 30000,
    });
    expect(stdout).toContain('Word document written');
    const cliXml = new AdmZip(readFileSync(join(dir, 'cli.docx'))).readAsText('word/document.xml');
    expect(cliXml).toContain('Widget Name');
    expect(cliXml).toContain('Acme Canvas');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
