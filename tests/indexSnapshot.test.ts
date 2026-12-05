import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import * as yaml from 'js-yaml';
import { main } from '../src/index.js';
import * as docAssembler from '../src/publisher/docAssembler.js';
import { generateERDiagram } from '../src/enrichment/erdGenerator.js';
import type { ResolvedSnapshot } from '../src/dataverse/contracts.js';
let dir: string;
let argv: string[];
let exit: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  dir = path.join(process.cwd(), `.test-snapshot-main-${randomUUID()}`); fs.mkdirSync(dir);
  argv = process.argv; process.argv = [process.argv[0], process.argv[1]];
  exit = vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
  vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(() => { throw new Error('Snapshot input must remain offline'); }));
});
afterEach(() => { process.argv = argv; fs.rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
function setup(complete = true): void {
  const snapshotDir = path.join(dir, 'snapshot'); fs.mkdirSync(snapshotDir);
  const generatedUtc = '2026-12-05T00:00:00.000Z'; const id = '00000000-0000-0000-0000-000000000001';
  const snapshot: ResolvedSnapshot = {
    manifest: { schemaVersion: 1, generatedUtc, sourceSolutions: ['Synthetic'], solutions: [{ uniqueName: 'Synthetic', displayName: 'Synthetic Snapshot', version: '1.0', isManaged: false, publisher: { uniqueName: 'demo', displayName: 'Demo', prefix: 'demo' } }], retrieveAsIfPublished: true, complete, diagnostics: [], indexFile: 'index.json', entityFiles: ['entity.json'], componentFiles: [] },
    index: { sourceSolutions: ['Synthetic'], generatedUtc, components: [{ componentType: 1, objectId: id, schemaName: 'demo_widget', doNotIncludeSubcomponents: false, source: 'solutioncomponent' }] },
    entities: [{ metadataId: id, logicalName: 'demo_widget', schemaName: 'demo_widget', displayName: 'Widget', description: null, isManaged: false, attributes: [], relationships: [] }], records: [],
  };
  fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), JSON.stringify(snapshot.manifest));
  fs.writeFileSync(path.join(snapshotDir, 'index.json'), JSON.stringify(snapshot.index));
  fs.writeFileSync(path.join(snapshotDir, 'entity.json'), JSON.stringify(snapshot.entities[0]));
  fs.writeFileSync(path.join(dir, 'doc-gen.config.yml'), yaml.dump({ snapshot: { path: './snapshot' }, output: { path: path.join(dir, 'out'), word: false, pdf: false, wiki: false } }));
}
describe('main snapshot source', () => {
  it('resolves from configDir, bypasses default XML parsing and emits existing local output', async () => {
    setup(); await main(dir);
    expect(exit).not.toHaveBeenCalled(); expect(fetch).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(dir, 'out', 'overview.md'), 'utf8')).toContain('Synthetic Snapshot');
    expect(fs.existsSync(path.join(dir, 'out', 'tables', 'demo_widget.md'))).toBe(true);
    expect(console.log).not.toHaveBeenCalledWith(expect.stringContaining('AI Enrichment'));
  });
  it('passes every source publisher to assemblers without claiming per-solution table membership', async () => {
    setup();
    const snapshotDir = path.join(dir, 'snapshot');
    const manifest = JSON.parse(fs.readFileSync(path.join(snapshotDir, 'manifest.json'), 'utf8')) as ResolvedSnapshot['manifest'];
    manifest.sourceSolutions.push('Other');
    manifest.solutions.push({ ...manifest.solutions[0], uniqueName: 'Other', displayName: 'Other Snapshot', publisher: { uniqueName: 'other', displayName: 'Other', prefix: 'other' } });
    manifest.entityFiles.push('parent.json');
    const index = JSON.parse(fs.readFileSync(path.join(snapshotDir, 'index.json'), 'utf8')) as ResolvedSnapshot['index'];
    index.sourceSolutions.push('Other');
    const child = JSON.parse(fs.readFileSync(path.join(snapshotDir, 'entity.json'), 'utf8')) as ResolvedSnapshot['entities'][number];
    const parentId = '00000000-0000-0000-0000-000000000002'; const relId = '00000000-0000-0000-0000-000000000003';
    const relationship: ResolvedSnapshot['entities'][number]['relationships'][number] = { metadataId: relId, schemaName: 'other_parent_demo_widget', relationshipType: 'OneToMany', referencedEntity: 'other_parent', referencingEntity: 'demo_widget', referencingAttribute: 'other_parentid', isCustomRelationship: true, isManaged: false };
    child.relationships.push(relationship);
    const parent = { ...child, metadataId: parentId, logicalName: 'other_parent', schemaName: 'other_parent', displayName: 'Parent' };
    index.components.push({ componentType: 1, objectId: parentId, schemaName: parent.logicalName, source: 'solutioncomponent', doNotIncludeSubcomponents: false }, { componentType: 10, objectId: relId, schemaName: relationship.schemaName, source: 'solutioncomponent', doNotIncludeSubcomponents: true });
    fs.writeFileSync(path.join(snapshotDir, 'manifest.json'), JSON.stringify(manifest));
    fs.writeFileSync(path.join(snapshotDir, 'index.json'), JSON.stringify(index));
    fs.writeFileSync(path.join(snapshotDir, 'entity.json'), JSON.stringify(child));
    fs.writeFileSync(path.join(snapshotDir, 'parent.json'), JSON.stringify(parent));
    fs.writeFileSync(path.join(dir, 'doc-gen.config.yml'), yaml.dump({ snapshot: { path: './snapshot' }, output: { path: path.join(dir, 'out'), word: true, wordDiagrams: false, pdf: false, wiki: false } }));
    const build = vi.spyOn(docAssembler, 'buildWordDocument').mockResolvedValue(undefined);
    await main(dir);
    expect(exit).not.toHaveBeenCalled(); expect(build).toHaveBeenCalledOnce();
    const [, , sources, union] = build.mock.calls[0];
    expect(sources.map(s => s.publisher.prefix)).toEqual(['demo', 'other']);
    expect(sources.every(s => s.tables.length === 0)).toBe(true);
    expect(union.tables).toHaveLength(2);
    expect(generateERDiagram(union.tables, sources.map(s => s.publisher.prefix))).toContain('Parent ||--o{ Widget');
    const overview = fs.readFileSync(path.join(dir, 'out', 'overview.md'), 'utf8');
    expect(overview).toContain('Synthetic Snapshot'); expect(overview).toContain('Other Snapshot');
    expect(overview).toMatch(/\|\s*Custom Tables\s*\|\s*2\s*\|/);
  });
  it('fails closed on an incomplete snapshot without publishing partial documentation', async () => {
    setup(false); await main(dir);
    expect(exit).toHaveBeenCalledWith(1); expect(fetch).not.toHaveBeenCalled();
    expect(fs.existsSync(path.join(dir, 'out', 'overview.md'))).toBe(false);
  });
});
