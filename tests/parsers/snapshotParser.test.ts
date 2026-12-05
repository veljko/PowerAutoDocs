import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { loadSnapshot, parseSnapshot } from '../../src/parsers/snapshotParser.js';
import { CONFIG_DEFAULTS } from '../../src/config/loader.js';
import type { ResolvedSnapshot, ResolvedEntityDoc, ResolvedComponentRecordDoc } from '../../src/dataverse/contracts.js';

const guid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const utc = '2026-12-05T00:00:00.000Z';
let dir: string;
const base = (): ResolvedSnapshot => ({
  manifest: { schemaVersion: 1, generatedUtc: utc, sourceSolutions: ['Demo'], solutions: [{ uniqueName: 'Demo', displayName: 'Demo', version: '1.0', isManaged: false, publisher: { uniqueName: 'demo', displayName: 'Demo', prefix: 'demo' } }], complete: true, retrieveAsIfPublished: true, diagnostics: [], indexFile: 'index.json', entityFiles: [], componentFiles: [] },
  index: { generatedUtc: utc, sourceSolutions: ['Demo'], components: [] }, entities: [], records: [],
});
const entity = (n = 1, logicalName = 'demo_widget'): ResolvedEntityDoc => ({ metadataId: guid(n), logicalName, schemaName: logicalName, displayName: 'Widget', description: null, isManaged: false, isCustomEntity: true, isActivity: false, attributes: [], relationships: [] });
const record = (componentType: number, n: number, attributes: Record<string, unknown> = {}): ResolvedComponentRecordDoc => ({ componentType, componentTypeName: `Type${componentType}`, objectId: guid(n), name: `Component${n}`, isManaged: false, attributes, resolutionStatus: 'resolved' });
function write(snapshot: ResolvedSnapshot): void {
  snapshot.manifest.entityFiles = snapshot.entities.map((_, i) => `entity${i}.json`);
  snapshot.manifest.componentFiles = snapshot.records.map((_, i) => `record${i}.json`);
  snapshot.entities.forEach((e, i) => fs.writeFileSync(path.join(dir, `entity${i}.json`), JSON.stringify(e)));
  snapshot.records.forEach((r, i) => fs.writeFileSync(path.join(dir, `record${i}.json`), JSON.stringify(r)));
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(snapshot.manifest));
  fs.writeFileSync(path.join(dir, 'index.json'), JSON.stringify(snapshot.index));
}
function indexed(snapshot: ResolvedSnapshot): ResolvedSnapshot {
  snapshot.index.components = [
    ...snapshot.entities.flatMap(e => [{ componentType: 1, objectId: e.metadataId, schemaName: e.logicalName, source: 'solutioncomponent', doNotIncludeSubcomponents: false }, ...e.attributes.map(a => ({ componentType: 2, objectId: a.metadataId, schemaName: `${e.logicalName}.${a.logicalName}`, source: `expanded:${e.logicalName}`, doNotIncludeSubcomponents: true }))]),
    ...snapshot.records.map(r => ({ componentType: r.componentType, objectId: r.objectId, schemaName: null, source: 'solutioncomponent', doNotIncludeSubcomponents: true })),
  ];
  return snapshot;
}
beforeEach(() => { dir = path.join(process.cwd(), `.test-snapshot-${randomUUID()}`); fs.mkdirSync(dir); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });

describe('offline snapshot validation', () => {
  it('loads declared files without rewriting the DTO', () => {
    const snapshot = indexed(base()); snapshot.entities.push(entity()); indexed(snapshot); write(snapshot);
    expect(loadSnapshot(dir)).toEqual(snapshot);
    expect(loadSnapshot(path.join(dir, 'manifest.json'))).toEqual(snapshot);
  });
  it.each([
    ['version', (s: ResolvedSnapshot) => { (s.manifest as unknown as Record<string, unknown>).schemaVersion = 2; }],
    ['boolean', (s: ResolvedSnapshot) => { (s.entities[0] as unknown as Record<string, unknown>).isManaged = 'false'; }],
    ['source names', (s: ResolvedSnapshot) => { s.index.sourceSolutions = ['Other']; }],
    ['identity', (s: ResolvedSnapshot) => { s.entities[0].metadataId = guid(999); }],
    ['duplicate entity', (s: ResolvedSnapshot) => { s.entities.push(s.entities[0]); }],
    ['schema name', (s: ResolvedSnapshot) => { s.index.components[0].schemaName = 'wrong'; }],
    ['record identity', (s: ResolvedSnapshot) => { s.records.push(record(26, 99)); }],
  ])('rejects invalid %s', (_, mutate) => {
    const snapshot = base(); snapshot.entities = [entity()]; indexed(snapshot); mutate(snapshot); write(snapshot);
    expect(() => loadSnapshot(dir, true)).toThrow();
  });
  it('accepts casing differences between requested source names and retrieved unique names', () => {
    const snapshot = base(); snapshot.manifest.sourceSolutions = ['demo']; snapshot.index.sourceSolutions = ['demo']; write(snapshot);
    expect(loadSnapshot(dir).manifest.solutions[0].uniqueName).toBe('Demo');
  });
  it('rejects duplicate nested attribute IDs even if the table was indexed', () => {
    const snapshot = base(); const table = entity();
    const attr = { metadataId: guid(10), logicalName: 'demo_name', schemaName: 'demo_Name', displayName: null, description: null, attributeType: 'String', requiredLevel: 'None', isCustomAttribute: true, isManaged: false, details: {} };
    table.attributes = [attr, { ...attr, logicalName: 'demo_other' }]; snapshot.entities = [table]; indexed(snapshot); snapshot.index.components.pop(); write(snapshot);
    expect(() => loadSnapshot(dir)).toThrow(/Duplicate snapshot attribute/);
  });
  it('requires partial opt-in, warns, and retains missing components as failed inventory', () => {
    const snapshot = base(); snapshot.entities = [entity()]; indexed(snapshot); snapshot.entities = []; snapshot.manifest.complete = false;
    snapshot.manifest.diagnostics = [{ stage: 'retrieve', componentType: 1, objectId: guid(1), message: 'Retrieval failed' }]; write(snapshot);
    expect(() => loadSnapshot(dir)).toThrow(/allowPartial/);
    const warn = vi.fn(); const loaded = loadSnapshot(dir, true, warn);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('incomplete'));
    expect(parseSnapshot(loaded, CONFIG_DEFAULTS).solution.componentInventory).toEqual([expect.objectContaining({ status: 'failed', objectId: guid(1) })]);
  });
  it('accepts failed metadata record artifacts only with partial opt-in', () => {
    const snapshot = base(); snapshot.manifest.complete = false;
    snapshot.records = [1, 2, 10].map((type, i) => ({ ...record(type, i + 1), resolutionStatus: 'failed' }));
    write(indexed(snapshot));
    const mapped = parseSnapshot(loadSnapshot(dir, true, vi.fn()), CONFIG_DEFAULTS);
    expect(mapped.solution.componentInventory?.map(r => r.status)).toEqual(['failed', 'failed', 'failed']);
    expect(mapped.solution.tables).toEqual([]);
  });
  it('rejects record primary keys that do not match indexed object IDs', () => {
    const snapshot = base(); snapshot.records = [record(26, 26, { savedqueryid: guid(27) })]; write(indexed(snapshot));
    expect(() => loadSnapshot(dir)).toThrow(/primary key mismatch/);
  });
  it('rejects complete declarations missing indexed data', () => {
    const snapshot = base(); snapshot.entities = [entity()]; indexed(snapshot); snapshot.entities = []; write(snapshot);
    expect(() => loadSnapshot(dir, true)).toThrow(/declares complete/);
  });
  it.each(['../index.json', '..\\index.json', 'C:\\index.json', '/index.json', 'sub/../index.json', './index.json', 'index.json:stream'])('rejects unsafe path %s', file => {
    const snapshot = base(); write(snapshot); snapshot.manifest.indexFile = file;
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(snapshot.manifest));
    expect(() => loadSnapshot(dir)).toThrow(/path/);
  });
  it('rejects duplicate artifact aliases', () => {
    const snapshot = base(); write(snapshot); snapshot.manifest.entityFiles = ['index.json'];
    fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify(snapshot.manifest));
    expect(() => loadSnapshot(dir)).toThrow(/Duplicate snapshot artifact/);
  });
  it('rejects file and directory symlinks escaping the snapshot root', () => {
    const outside = path.join(dir, 'outside'); const root = path.join(dir, 'root'); fs.mkdirSync(outside); fs.mkdirSync(root);
    const snapshot = base(); fs.writeFileSync(path.join(outside, 'index.json'), JSON.stringify(snapshot.index));
    fs.symlinkSync(outside, path.join(root, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
    snapshot.manifest.indexFile = 'link/index.json'; fs.writeFileSync(path.join(root, 'manifest.json'), JSON.stringify(snapshot.manifest));
    expect(() => loadSnapshot(root)).toThrow(/symlink escapes/);
  });
});

describe('snapshot IR adapter', () => {
  it('maps required levels, types and lookup details and honours XML parse filters', () => {
    const snapshot = base(); const table = entity();
    table.attributes = ['ApplicationRequired', 'SystemRequired', 'Recommended'].map((requiredLevel, i) => ({ metadataId: guid(i + 10), logicalName: `demo_col${i}`, schemaName: `demo_col${i}`, displayName: null, description: null, attributeType: ['String', 'Lookup', 'Boolean'][i], requiredLevel, isCustomAttribute: i !== 2, isManaged: false, details: i === 1 ? { targets: ['account'] } : { maxLength: 100 } }));
    table.attributes.push({ ...table.attributes[0], metadataId: guid(20), logicalName: 'demo_amount_base', attributeType: 'Money' });
    snapshot.entities = [table]; write(indexed(snapshot));
    const config = structuredClone(CONFIG_DEFAULTS); config.parse.customColumnsOnly = true;
    const mapped = parseSnapshot(loadSnapshot(dir), config).solution.tables[0];
    expect(mapped.columns.map(c => [c.type, c.isRequired])).toEqual([['string', true], ['lookup', true]]);
    expect(mapped.columns[1].targets).toEqual(['account']);
    config.parse.excludedColumns = ['demo_col0']; expect(parseSnapshot(snapshot, config).solution.tables[0].columns.map(c => c.logicalName)).toEqual(['demo_col1']);
  });
  it('orients table-scoped relationships and filters standard ones', () => {
    const snapshot = base(); const child = entity(); const parent = entity(2, 'demo_parent');
    const rel = { metadataId: guid(30), schemaName: 'demo_parent_widget', relationshipType: 'OneToMany' as const, referencedEntity: parent.logicalName, referencingEntity: child.logicalName, referencingAttribute: 'demo_parentid', isCustomRelationship: true, isManaged: false };
    child.relationships = [rel, { ...rel, metadataId: guid(31), isCustomRelationship: false }]; parent.relationships = [rel]; snapshot.entities = [child, parent];
    const mapped = parseSnapshot(snapshot, CONFIG_DEFAULTS).solution.tables;
    expect(mapped[0].relationships.map(r => r.type)).toEqual(['ManyToOne']); expect(mapped[1].relationships.map(r => r.type)).toEqual(['OneToMany']);
  });
  it('reuses native form/view XML helpers and creates real connection-reference IR', () => {
    const snapshot = base(); snapshot.entities = [entity()]; snapshot.records = [
      record(60, 60, { objecttypecode: 'demo_widget', type: 2, formxml: '<form><tabs><tab><labels><label languagecode="1033" description="General"/></labels><columns><column><sections><section><rows><row><cell><control datafieldname="demo_name"/></cell></row></rows></section></sections></column></columns></tab></tabs></form>' }),
      record(26, 26, { returnedtypecode: 'demo_widget', querytype: 0, isdefault: true, fetchxml: '<fetch><entity name="demo_widget"><filter><condition attribute="statecode" operator="eq" value="0"/></filter></entity></fetch>', layoutxml: '<grid><row><cell name="demo_name"/></row></grid>' }),
      { ...record(10142, 42, { connectionreferencelogicalname: 'demo_dataverse', connectorid: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps' }), componentTypeName: 'connectionreference' },
      record(300, 300), { ...record(92, 92), resolutionStatus: 'failed' },
    ];
    const mapped = parseSnapshot(snapshot, CONFIG_DEFAULTS);
    expect(mapped.solution.tables[0].forms[0].tabs[0].sections[0].columns).toEqual(['demo_name']);
    expect(mapped.solution.tables[0].views[0]).toMatchObject({ columns: ['demo_name'], isDefault: true, filters: [expect.objectContaining({ attribute: 'statecode' })] });
    expect(mapped.connectionReferences[0]).toMatchObject({ logicalName: 'demo_dataverse', connectorName: 'Microsoft Dataverse' });
    expect(mapped.solution.componentInventory?.map(r => [r.componentType, r.status])).toEqual([[300, 'resolved'], [92, 'failed']]);
  });
  it('recognizes resolved connectionreference names while preserving the exact index identity', () => {
    const snapshot = base();
    const attributes = { connectionreferenceid: guid(42), connectionreferencelogicalname: 'demo_dataverse', connectorid: '/providers/Microsoft.PowerApps/apis/shared_commondataserviceforapps' };
    // A fictional numeric type proves recognition does not depend on a guessed replacement code.
    snapshot.records = [{ ...record(99999, 42, attributes), componentTypeName: 'connectionreference' }, { ...record(371, 43, attributes), componentTypeName: 'connector' }, { ...record(372, 44, attributes), componentTypeName: 'connector' }];
    write(indexed(snapshot));
    const loaded = loadSnapshot(dir);
    const mapped = parseSnapshot(loaded, CONFIG_DEFAULTS);
    expect(mapped.connectionReferences.map(r => r.logicalName)).toEqual(['demo_dataverse']);
    expect(mapped.solution.componentInventory?.map(r => r.componentType)).toEqual([371, 372]);
    expect(loaded.records[0].componentType).toBe(99999);
    expect(loaded.index.components[0].componentType).toBe(99999);
    snapshot.index.components[0].componentType = 10142;
    write(snapshot); expect(() => loadSnapshot(dir)).toThrow(/absent from index/);
  });
  it('validates named connection-reference primary keys regardless of numeric type', () => {
    const snapshot = base(); snapshot.records = [{ ...record(99999, 42, { connectionreferenceid: guid(43) }), componentTypeName: 'connectionreference' }];
    write(indexed(snapshot)); expect(() => loadSnapshot(dir)).toThrow(/primary key mismatch/);
  });
  it('retains unsupported or malformed documented records without sending raw content into IR', () => {
    const snapshot = base(); snapshot.entities = [entity()]; snapshot.records = [record(60, 60, { type: 2, objecttypecode: 'demo_widget', formxml: '<form>' }), record(26, 26, { querytype: '0' })];
    const warning = vi.fn(); const mapped = parseSnapshot(snapshot, CONFIG_DEFAULTS, warning);
    expect(mapped.solution.tables[0].forms).toEqual([]);
    expect(mapped.solution.componentInventory?.every(r => r.status === 'unmapped')).toBe(true);
    expect(JSON.stringify(mapped.solution)).not.toContain('formxml'); expect(warning).toHaveBeenCalled();
  });
  it('emits one union, retaining source metadata and provenance without fabricating layers', () => {
    const snapshot = base(); snapshot.manifest.sourceSolutions.push('Other'); snapshot.manifest.solutions.push({ ...snapshot.manifest.solutions[0], uniqueName: 'Other', displayName: 'Other', version: '2.0' });
    const parsed = parseSnapshot(snapshot, CONFIG_DEFAULTS);
    expect(parsed.solution.uniqueName).toBe('snapshot-union'); expect(parsed.sourceSolutions.map(s => s.version)).toEqual(['1.0', '2.0']);
    expect(parsed.solution.snapshotProvenance?.sourceSolutions).toEqual(['Demo', 'Other']);
    expect(parsed.sourceSolutions).toEqual(snapshot.manifest.solutions);
  });
});
