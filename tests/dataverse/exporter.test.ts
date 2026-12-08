import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { captureSnapshot, CaptureError, mapAttribute, metadataLabel, normalizeRecord, shouldSkipAttribute, type ReadService } from '../../src/dataverse/exporter.js';
import type { MetadataService } from '../../src/dataverse/metadataRepository.js';
import { summaryNodes, writeSnapshot } from '../../src/dataverse/snapshotWriter.js';
import { main, parseIndexArgs } from '../../src/dataverse/indexCli.js';
import { DataverseTransport, environmentTokenProvider, type JsonObject } from '../../src/dataverse/transport.js';
import { loadSnapshot } from '../../src/parsers/snapshotParser.js';
const id = (n: number): string => `11111111-1111-1111-1111-${String(n).padStart(12, '0')}`;
const attr = (n = 2): JsonObject => ({ MetadataId: id(n), EntityLogicalName: 'demo_table', LogicalName: 'demo_name', SchemaName: 'demo_Name', AttributeType: 'String', RequiredLevel: { Value: 'None' }, MaxLength: 100 });
const booleanAttribute = { ...attr(7), LogicalName: 'demo_enabled', AttributeType: 'Boolean', OptionSet: { TrueOption: { Value: 1, Label: { UserLocalizedLabel: { Label: 'Yes' } } }, FalseOption: { Value: 0, Label: { UserLocalizedLabel: { Label: 'No' } } } } };
const rel = { MetadataId: id(3), SchemaName: 'demo_parent_child', ReferencedEntity: 'demo_table', ReferencingEntity: 'demo_child', ReferencingAttribute: 'demo_parent' };
const entity = (name = 'demo_table', n = 1): JsonObject => ({ MetadataId: id(n), LogicalName: name, SchemaName: name, Attributes: name === 'demo_table' ? [attr(), booleanAttribute, { ...attr(4), LogicalName: 'ownerid', AttributeType: 'Owner' }] : [], OneToManyRelationships: [rel], ManyToManyRelationships: [] });
const solution = { solutionid: id(100), uniquename: 'Demo', friendlyname: 'Demo Solution', version: '1.0', ismanaged: true, publisherid: { uniquename: 'demo', friendlyname: 'Demo Publisher', customizationprefix: 'demo' } };
const component = (type: number, n: number, behavior = 1): JsonObject => ({ componenttype: type, objectid: id(n), rootcomponentbehavior: behavior, _solutionid_value: id(100) });
function fixture(components: JsonObject[], fail = false): { service: ReadService; metadata: MetadataService; paths: string[] } {
  const paths: string[] = [];
  return { paths, service: { async list(p) { paths.push(p); if (p.startsWith('solutions?')) return [solution]; if (p.startsWith('solutioncomponents?')) return components; return []; }, async get(p) { paths.push(p); if (fail) throw new Error('secret raw response must not leak'); return { savedqueryid: id(26), name: 'Demo View', ismanaged: false, fetchxml: '<fetch/>' }; } }, metadata: { async retrieveEntity(key) { if (fail) throw new Error('secret'); return key === 'demo_child' || key === id(5) ? entity('demo_child', 5) : entity(); }, async retrieveAttribute() { if (fail) throw new Error('secret'); return attr(); }, async retrieveRelationship() { return rel; } } };
}
describe('native snapshot capture', () => {
  it('deduplicates GUID/type, promotes include-all, filters ownership, expands verified string fields', async () => {
    const f = fixture([component(1,1), component(1,1,0), component(2,2), component(2,4), component(26,26), component(999,999)]);
    f.metadata.retrieveAttribute = async value => value === id(4) ? { ...attr(4), LogicalName: 'createdby' } : attr();
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo', 'demo']);
    expect(snapshot.index.sourceSolutions).toEqual(['demo']);
    expect(snapshot.index.components.filter(c => c.componentType === 1)).toHaveLength(1);
    expect(snapshot.index.components.find(c => c.componentType === 1)?.doNotIncludeSubcomponents).toBe(false);
    expect(snapshot.index.components.some(c => c.objectId === id(4))).toBe(false);
    expect(snapshot.entities.find(e => e.logicalName === 'demo_table')?.attributes).toHaveLength(2);
    expect(snapshot.entities.find(e => e.logicalName === 'demo_table')?.attributes.find(a => a.attributeType === 'Boolean')?.details.options).toEqual([{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }]);
    expect(snapshot.manifest.solutions[0].publisher.prefix).toBe('demo');
    expect(snapshot.records.find(r => r.componentType === 999)?.resolutionStatus).toBe('unmapped');
    expect(snapshot.manifest.complete).toBe(true);
    expect(f.paths.some(p => p.includes("objecttypecode eq 'demo_table'"))).toBe(true);
    expect(f.paths.some(p => p.includes("returnedtypecode eq 'demo_table'"))).toBe(true);
    expect(f.paths.some(p => p.includes("primaryentitytypecode eq 'demo_table'"))).toBe(true);
  });
  it('resolves standalone attribute and both relationship parents without falsely expanding', async () => {
    const f = fixture([component(2,2), component(10,3)]);
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo']);
    expect(snapshot.entities.map(e => e.logicalName).sort()).toEqual(['demo_child', 'demo_table']);
    expect(snapshot.entities.find(e => e.logicalName === 'demo_table')?.attributes[0].logicalName).toBe('demo_name');
    expect(snapshot.index.components.map(c => c.componentType)).toEqual([2,10]);
    expect(f.paths.filter(p => p.startsWith('systemforms'))).toHaveLength(0);
  });
  it('rejects missing solutions even with allow-partial and zero GUIDs', async () => {
    const f = fixture([]);
    await expect(captureSnapshot(f.service, f.metadata, ['Demo','Absent'], { allowPartial: true })).rejects.toThrow('missing');
    f.service.list = async p => p.startsWith('solutions?') ? [solution] : [{ ...component(1,1), objectid: '00000000-0000-0000-0000-000000000000' }];
    await expect(captureSnapshot(f.service, f.metadata, ['Demo'])).rejects.toThrow('GUID');
  });
  it('strict failures retain diagnostic DTOs only when partial is explicit, never raw errors', async () => {
    const f = fixture([component(1,1),component(2,2),component(26,26)], true);
    await expect(captureSnapshot(f.service, f.metadata, ['Demo'])).rejects.toBeInstanceOf(CaptureError);
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo'], { allowPartial: true });
    expect(snapshot.manifest.complete).toBe(false);
    expect(snapshot.records).toHaveLength(3);
    expect(snapshot.records.every(r => r.resolutionStatus === 'failed')).toBe(true);
    expect(JSON.stringify(snapshot)).not.toContain('secret');
  });
  it('captures automation settings, documented webresourceset, and plugin graph identities', async () => {
    const f = fixture([component(29,29), component(61,61), component(80,80), component(90,90), component(93,93)]);
    f.service.get = async request => {
      f.paths.push(request);
      if (request.startsWith('workflows(')) return { workflowid: id(29), name: 'Demo Workflow', category: 0, mode: 1, statecode: 1, scope: 4, runas: 1, triggeroncreate: true, triggerondelete: false, triggeronupdateattributelist: 'demo_name', updatestage: 40, ondemand: true, processtriggerscope: 2, processtriggerformid: id(60), description: 'Synthetic process' };
      if (request.startsWith('webresourceset(')) return { webresourceid: id(61), name: 'demo_script.js', dependencyxml: '<Dependencies/>', introducedversion: '1.0' };
      if (request.startsWith('appmodules(')) return { appmoduleid: id(80), uniquename: 'demo_app', name: 'Demo App', formfactor: 1, statecode: 0 };
      if (request.startsWith('plugintypes(')) return { plugintypeid: id(90), name: 'DemoPlugin', typename: 'Demo.Plugin', _pluginassemblyid_value: id(91), '_pluginassemblyid_value@Microsoft.Dynamics.CRM.lookuplogicalname': 'pluginassembly' };
      if (request.startsWith('sdkmessageprocessingstepimages(')) return { sdkmessageprocessingstepimageid: id(93), name: 'PreImage', imagetype: 0, attributes: 'demo_name', entityalias: 'pre', _sdkmessageprocessingstepid_value: id(92), '_sdkmessageprocessingstepid_value@Microsoft.Dynamics.CRM.lookuplogicalname': 'sdkmessageprocessingstep' };
      throw new Error('Unexpected synthetic request');
    };
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo'], { documentation: false });
    expect(snapshot.records.every(r => r.resolutionStatus === 'resolved')).toBe(true);
    expect(snapshot.records.find(r => r.componentType === 29)?.attributes).toMatchObject({ triggeroncreate: true, triggerondelete: false, mode: 1, scope: 4, description: 'Synthetic process' });
    expect(snapshot.records.find(r => r.componentType === 61)?.attributes.dependencyxml).toBe('<Dependencies/>');
    expect(snapshot.records.find(r => r.componentType === 80)?.attributes).toMatchObject({ formfactor: 1, statecode: 0 });
    expect(snapshot.records.find(r => r.componentType === 29)?.attributes.processtriggerformid).toBe(id(60));
    expect(snapshot.records.find(r => r.componentType === 90)?.attributes.pluginassemblyid).toMatchObject({ LogicalName: 'pluginassembly', Id: id(91), Name: null });
    expect(snapshot.records.find(r => r.componentType === 93)?.attributes.sdkmessageprocessingstepid).toMatchObject({ LogicalName: 'sdkmessageprocessingstep', Id: id(92) });
    expect(f.paths.some(p => p.startsWith('webresourceset(') && p.includes('dependencyxml,introducedversion'))).toBe(true);
    const fetchRecord = f.service.get;
    f.service.get = async request => request.startsWith('workflows(') ? { workflowid: id(29), name: 'Malformed', triggeroncreate: 1 } : fetchRecord(request);
    await expect(captureSnapshot(f.service, f.metadata, ['Demo'])).rejects.toBeInstanceOf(CaptureError);
  });
  it('retains and validates quick-find/default view and inactive form semantics', async () => {
    const f = fixture([component(26,26), component(60,60)]);
    f.service.get = async request => request.startsWith('savedqueries')
      ? { savedqueryid: id(26), name: 'Quick Find', isquickfindquery: true, isdefault: false }
      : { formid: id(60), name: 'Inactive Form', formactivationstate: 0 };
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo']);
    expect(snapshot.records.find(r => r.componentType === 26)?.attributes).toMatchObject({ isquickfindquery: true, isdefault: false });
    expect(snapshot.records.find(r => r.componentType === 60)?.attributes.formactivationstate).toBe(0);
    f.service.get = async () => ({ savedqueryid: id(26), name: 'Malformed', isquickfindquery: 'true' });
    await expect(captureSnapshot(f.service, f.metadata, ['Demo'])).rejects.toBeInstanceOf(CaptureError);
  });
  it('handles nullable labels with deterministic English then available-label fallback', () => {
    expect(metadataLabel(null)).toBeNull();
    expect(metadataLabel({ UserLocalizedLabel: null, LocalizedLabels: [] })).toBeNull();
    expect(metadataLabel({ UserLocalizedLabel: { Label: '' }, LocalizedLabels: [{ LanguageCode: 1036, Label: 'French' }, { LanguageCode: 1033, Label: 'English' }] })).toBe('English');
    expect(metadataLabel({ UserLocalizedLabel: null, LocalizedLabels: [{ LanguageCode: 1036, Label: 'French' }] })).toBe('French');
    expect(metadataLabel({ UserLocalizedLabel: { Label: 'User' }, LocalizedLabels: [{ LanguageCode: 1033, Label: 'English' }] })).toBe('User');
  });
  it.each([
    ['String', { MaxLength: 42, Format: 'Text' }, { maxLength: 42, format: 'Text' }],
    ['Integer', { MinValue: 0, MaxValue: 10 }, { minValue: 0, maxValue: 10 }],
    ['Decimal', { Precision: 2, MinValue: 0, MaxValue: 99 }, { precision: 2, minValue: 0, maxValue: 99 }],
    ['Money', { Precision: 2 }, { precision: 2 }],
    ['DateTime', { Format: 'DateOnly', DateTimeBehavior: { Value: 'DateOnly' } }, { format: 'DateOnly', behavior: 'DateOnly' }],
    ['Lookup', { Targets: ['demo_table'] }, { targets: ['demo_table'] }],
    ['Memo', { MaxLength: null }, { maxLength: null }],
  ])('maps %s polymorphic optional metadata', (type, input, expected) => {
    expect(mapAttribute({ ...attr(), ...input, AttributeType: type }).details).toEqual(expected);
  });
  it('normalizes polymorphic metadata and SDK EntityReference casing', () => {
    expect(mapAttribute({ ...attr(), AttributeType: 'Lookup', Targets: ['demo_table'] }).details).toEqual({ targets: ['demo_table'] });
    expect(mapAttribute({ ...attr(), AttributeType: 'DateTime', RequiredLevel: { Value: null }, DateTimeBehavior: {} }).requiredLevel).toBe('None');
    expect(() => mapAttribute({ ...attr(), MaxLength: '100' })).toThrow('numeric');
    expect(() => mapAttribute({ ...attr(), AttributeType: 'Lookup', Targets: 'demo_table' })).toThrow('lookup target');
    expect(mapAttribute({ ...attr(), AttributeType: 'Picklist', OptionSet: { Name: 'demo_choice', Options: [{ Value: 1, Label: { UserLocalizedLabel: { Label: 'One' } } }] } }).details.options).toEqual([{ value: 1, label: 'One' }]);
    expect(normalizeRecord({ _businessunitid_value: id(6), '_businessunitid_value@Microsoft.Dynamics.CRM.lookuplogicalname': 'businessunit', '_businessunitid_value@OData.Community.Display.V1.FormattedValue': 'Demo', '@odata.context': 'ignored', category: 1 })).toEqual({ businessunitid: { LogicalName: 'businessunit', Id: id(6), Name: 'Demo' }, category: 1 });
    expect(shouldSkipAttribute({ LogicalName: 'demo_owner', AttributeType: 'Owner' })).toBe(true);
    expect(shouldSkipAttribute({ LogicalName: 'createdon', AttributeType: 'DateTime' })).toBe(false);
  });
  it('publishes consistent index/manifest/artifacts, replaces stale snapshots, preserves old output on invalid filenames', async () => {
    const root = path.resolve('tests', 'dataverse', `.artifacts-${randomUUID()}`), dir = path.join(root,'snapshot'), out = path.join(root,'index.json');
    try {
      const f = fixture([component(1,1,0),component(999,999)]), snapshot = await captureSnapshot(f.service, f.metadata, ['Demo']);
      await writeSnapshot(snapshot, dir, out);
      const manifest = JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8')) as { componentFiles: string[] };
      expect(manifest.componentFiles).toHaveLength(1);
      expect(JSON.parse(await fs.readFile(out,'utf8'))).toEqual(snapshot.index);
      expect(await fs.readFile(path.join(dir,'schema-summary.md'),'utf8')).toContain('# Resolved');
      expect(summaryNodes(snapshot)[0].type).toBe('heading');
      await fs.writeFile(path.join(dir,'stale.json'),'stale');
      await writeSnapshot(snapshot, dir, out);
      await expect(fs.stat(path.join(dir,'stale.json'))).rejects.toThrow();
      snapshot.entities[0].logicalName = '../unsafe';
      await expect(writeSnapshot(snapshot, dir, out)).rejects.toThrow('filename');
      expect(JSON.parse(await fs.readFile(out,'utf8'))).toEqual(snapshot.index);
      expect(await fs.readdir(root)).toEqual(expect.arrayContaining(['snapshot','index.json']));
      expect((await fs.readdir(root)).some(n => n.includes('staging') || n.includes('backup'))).toBe(false);
    } finally { await fs.rm(root,{recursive:true,force:true}); }
  });
  it('CLI commits partial output only with explicit permission, preserving old outputs on strict failure', async () => {
    const root = path.resolve('tests', 'dataverse', `.cli-${randomUUID()}`), out = path.join(root, 'index.json'), dir = path.join(root, 'snapshot');
    await fs.mkdir(root, { recursive: true });
    try {
      await fs.writeFile(out, 'previous-index');
      const f = fixture([component(26,26)], true), logs: string[] = [];
      const args = ['--url','https://example.test','--solutions','Demo','--out',out,'--resolved-out',dir];
      const dependencies = { service: f.service, metadata: f.metadata, log: (message: string) => logs.push(message) };
      expect(await main(args, dependencies)).toBe(1);
      expect(await fs.readFile(out,'utf8')).toBe('previous-index');
      await expect(fs.stat(dir)).rejects.toThrow();
      expect(await main([...args,'--allow-partial'], dependencies)).toBe(0);
      expect(JSON.parse(await fs.readFile(path.join(dir,'manifest.json'),'utf8')).complete).toBe(false);
      expect(JSON.stringify(logs)).not.toContain('secret');
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('detects inconsistent selected metadata rather than claiming complete capture', async () => {
    const f = fixture([component(2,2)]);
    f.metadata.retrieveEntity = async () => ({ ...entity(), Attributes: [] });
    await expect(captureSnapshot(f.service, f.metadata, ['Demo'])).rejects.toBeInstanceOf(CaptureError);
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo'], { allowPartial: true });
    expect(snapshot.records[0].resolutionStatus).toBe('failed');
    expect(snapshot.manifest.complete).toBe(false);
  });
  it('writes a loadable partial snapshot when a failed metadata component is present in table metadata', async () => {
    const f = fixture([component(1,1,0), component(2,2)]);
    f.metadata.retrieveAttribute = async () => { throw new Error('synthetic metadata timeout'); };
    const snapshot = await captureSnapshot(f.service, f.metadata, ['Demo'], { allowPartial: true });
    expect(snapshot.records).toHaveLength(0);
    expect(snapshot.manifest.complete).toBe(true);
    expect(snapshot.manifest.diagnostics).toHaveLength(0);
    const root = path.resolve('tests', 'dataverse', `.partial-${randomUUID()}`), dir = path.join(root, 'snapshot');
    try {
      await writeSnapshot(snapshot, dir, path.join(root, 'solution-components.json'));
      expect(loadSnapshot(dir).manifest.complete).toBe(true);
    } finally { await fs.rm(root, { recursive: true, force: true }); }
  });
  it('CLI reports distinct safe missing-token, missing-solution, and HTTP failures', async () => {
    const args = ['--url', 'https://example.test', '--solutions', 'Absent'];
    const logs: string[] = [], f = fixture([]);
    const missingToken = new DataverseTransport('https://example.test', environmentTokenProvider('TOKEN', {}), { fetch: async () => { throw new Error('must not fetch'); } });
    expect(await main(args, { service: missingToken, metadata: f.metadata, log: message => logs.push(message) })).toBe(1);
    expect(logs.pop()).toContain('token environment variable is missing');
    expect(await main(args, { service: f.service, metadata: f.metadata, log: message => logs.push(message) })).toBe(1);
    expect(logs.pop()).toContain('requested solution is missing');
    const denied = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => new Response('{"body":"secret"}', { status: 401 }) });
    expect(await main(args, { service: denied, metadata: f.metadata, log: message => logs.push(message) })).toBe(1);
    expect(logs.pop()).toContain('HTTP 401');
    f.service.list = async () => { throw new Error('raw secret token'); };
    expect(await main(args, { service: f.service, metadata: f.metadata, log: message => logs.push(message) })).toBe(1);
    expect(logs.join()).not.toContain('secret');
  });
  it('CLI parses multi names, rejects duplicate flags, help has no service side effects', async () => {
    expect(parseIndexArgs(['--url','https://example.test','--solutions','Demo','Other','--allow-partial'])?.solutions).toEqual(['Demo','Other']);
    expect(() => parseIndexArgs(['--url','a','--url','b'])).toThrow('Duplicate');
    const logs: string[] = [];
    expect(await main(['--help'], { log: message => logs.push(message) })).toBe(0);
    expect(logs.join()).toContain('--token-env');
  });
});
