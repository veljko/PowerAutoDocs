import { describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { dump } from 'js-yaml';
import AdmZip from 'adm-zip';
import { captureSnapshot, CaptureError } from '../../src/dataverse/exporter.js';
import { parseIndexArgs } from '../../src/dataverse/indexCli.js';
import { writeSnapshot } from '../../src/dataverse/snapshotWriter.js';
import { loadSnapshot, parseSnapshot } from '../../src/parsers/snapshotParser.js';
import { buildWikiPages } from '../../src/publisher/wikiAssembler.js';
import { buildWordDocument } from '../../src/publisher/docAssembler.js';
import { aConfig } from '../fixtures/config.js';
import { documentationFixture, liveId as id } from '../fixtures/dataverse.js';

const components = { flows: true, classicWorkflows: true, plugins: true, webResources: true, securityRoles: true, globalChoices: true,
  environmentVariables: { enabled: true }, emailTemplates: true, modelDrivenApps: true, powerPages: true };
const config = () => aConfig({ components, output: { wordDiagrams: false }, wiki: { organisation: 'fictional', project: 'Acme', wikiIdentifier: 'Acme.wiki', parentPath: '/Docs', pat: 'fictional-token' } });
async function snapshot() {
  const fixture = documentationFixture();
  return { fixture, captured: await captureSnapshot(fixture.service, fixture.metadata, ['AcmeDemo']) };
}

describe('live definition and offline documentation parity', () => {
  it('maps every existing documentation family, joins real registration IDs, and deduplicates parent/child graphs', async () => {
    const { fixture, captured } = await snapshot();
    expect(captured.manifest).toMatchObject({ complete: true, documentationRequested: true, metadataPublicationMode: 'mixed' });
    const count = fixture.paths.length;
    const parsed = parseSnapshot(captured, config());
    expect(fixture.paths).toHaveLength(count);
    expect(parsed.solution.componentInventory).toEqual([]);
    expect(parsed.solution.tables[0]).toMatchObject({ logicalName: 'acme_widget', columns: [{ logicalName: 'acme_name' }], forms: [{ name: 'Fictional Main Form' }], views: [{ name: 'Fictional Active Widgets' }] });
    expect(parsed.flows).toMatchObject([{ name: 'Fictional Notify Flow', isActive: true, connectionReferences: ['acme_dataverse'], actions: [{ name: 'Compose' }] }]);
    expect(parsed.classicWorkflows.map(w => w.category).sort()).toEqual(['action', 'workflow']);
    expect(parsed.classicWorkflows.find(w => w.category === 'workflow')).toMatchObject({ mode: 'background', triggers: { onCreate: true, onUpdate: true, updateFields: ['acme_name'] }, steps: [{ type: 'update', entity: 'acme_widget', setFields: ['acme_name'] }] });
    expect(parsed.businessRules).toMatchObject([{ name: 'Fictional Rule', status: 'inactive', scope: 'allForms', conditions: [{ conditionField: 'acme_name', thenActions: [{ type: 'show', field: 'acme_name' }] }] }]);
    expect(parsed.pluginAssemblies).toHaveLength(1);
    expect(parsed.pluginAssemblies[0]).toMatchObject({ assemblyName: 'Fictional.Assembly', pluginTypeNames: ['Different.Namespace.Handler'], steps: [{ id: id(92), assemblyName: 'Fictional.Assembly', message: 'Update', stage: 'PreOperation', mode: 'Asynchronous', images: [{ id: id(93), imageType: 'PreImage' }] }] });
    expect(parsed.pluginAssemblies[0].steps).toHaveLength(1);
    expect(parsed.webResources).toMatchObject([{ namespace: 'Acme.Widget', dependencies: ['acme_shared.js'], functions: [{ name: 'onSave', isAsync: true, params: ['context'], jsDoc: 'Handles a fictional save.' }] }]);
    expect(parsed.securityRoles).toHaveLength(1);
    expect(parsed.globalChoices).toMatchObject([{ schemaName: 'acme_status', options: [{ value: 10, label: 'Ready' }] }]);
    expect(parsed.environmentVariables).toHaveLength(1);
    expect(parsed.environmentVariables[0]).toMatchObject({ schemaName: 'acme_endpoint', currentValue: 'https://current.example.test' });
    expect(parsed.emailTemplates).toMatchObject([{ title: 'Fictional Notice', subject: 'Hello Widget' }]);
    expect(parsed.modelDrivenApps).toMatchObject([{ uniqueName: 'acme_operations', customEntities: ['acme_Widget'], roleCount: 1, appSettings: [{ key: 'FictionalSetting', value: 'true' }] }]);
    expect(fixture.paths.some(p => p.includes('_appmoduleidunique_value eq ' + id(801)))).toBe(true);
    expect(fixture.paths.some(p => p.includes('_appmoduleid_value eq ' + id(801)))).toBe(true);
    expect(parsed.powerPages).toHaveLength(1);
    const portal = parsed.powerPages[0];
    for (const field of ['languages','publishingStates','webPages','pageTemplates','webTemplates','contentSnippets','siteSettings','webRoles','pageAccessRules','websiteAccess','siteMarkers','webLinkSets','webLinks','basicForms','lists','webFiles'] as const) expect(portal[field]).toHaveLength(1);
    expect(portal.lists[0].viewNames).toEqual(['Fictional Active Widgets']);
    expect(portal.webFiles[0].mimeType).toBe('image/png');
    expect(portal.otherComponentCount).toBe(1);
    expect(fixture.paths.every(p => !/filecontent\/\$value|RetrieveEnvironmentVariableValue/.test(p))).toBe(true);
  });

  it('persists rich raw definitions, renders Wiki and real Word XML, and runs the actual offline CLI', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'padocs-live-parity-'));
    try {
      const { captured } = await snapshot();
      const folder = join(dir, 'snapshot');
      await writeSnapshot(captured, folder, join(dir, 'index.json'));
      const parsed = parseSnapshot(loadSnapshot(folder), config());
      const args = [parsed.flows, parsed.pluginAssemblies, parsed.webResources, parsed.classicWorkflows, parsed.businessRules, parsed.securityRoles,
        parsed.environmentVariables, parsed.connectionReferences, parsed.globalChoices, parsed.emailTemplates, parsed.modelDrivenApps, parsed.powerPages] as const;
      const pages = buildWikiPages(config(), [parsed.solution], parsed.solution, ...args);
      const wiki = pages.map(p => p.content).join('\n');
      for (const name of ['Fictional Notify Flow','Fictional Classic Process','Fictional Rule','Fictional.Assembly','Fictional Script','Fictional Widget Reader','Fictional Status','Fictional Endpoint','Fictional Notice','Fictional Operations','Fictional Portal']) expect(wiki).toContain(name);
      expect(wiki).toContain('Mixed publication');
      const output = join(dir, 'document.docx');
      await buildWordDocument(config(), dir, [parsed.solution], parsed.solution, ...args, output);
      const xml = new AdmZip(readFileSync(output)).readAsText('word/document.xml');
      expect(xml).toContain('Fictional.Assembly'); expect(xml).toContain('Fictional Notice'); expect(xml).toContain('Fictional Portal'); expect(xml).toContain('Mixed publication');
      writeFileSync(join(dir, 'doc-gen.config.yml'), dump({ snapshot: { path: './snapshot' }, components,
        output: { path: dir, word: true, wiki: false, pdf: false, wordDiagrams: false, wordFilename: 'cli.docx' }, aiEnrichment: { enabled: false } }));
      execFileSync(process.execPath, ['--import', import.meta.resolve('tsx'), resolve('src', 'index.ts')], { cwd: dir, env: { ...process.env, DOC_GEN_CONFIG_DIR: dir }, timeout: 30000 });
      const cliXml = new AdmZip(readFileSync(join(dir, 'cli.docx'))).readAsText('word/document.xml');
      for (const name of ['Fictional Notify Flow','Fictional Classic Process','Fictional Rule','Fictional.Assembly','Fictional Script','Fictional Widget Reader','Fictional Status','Fictional Endpoint','Fictional Notice','Fictional Operations','Fictional Portal']) expect(cliXml).toContain(name);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });

  it('honors disabled families and environment-value visibility without dropping raw capture', async () => {
    const { captured } = await snapshot();
    const cfg = config();
    cfg.components.flows = false; cfg.components.plugins = false; cfg.components.webResources = false; cfg.components.powerPages = false;
    cfg.components.environmentVariables.showCurrentValue = false; cfg.components.environmentVariables.showDefaultValue = false;
    const parsed = parseSnapshot(captured, cfg);
    expect([parsed.flows, parsed.pluginAssemblies, parsed.webResources, parsed.powerPages]).toEqual([[], [], [], []]);
    expect(parsed.environmentVariables[0]).toMatchObject({ defaultValue: '' }); expect(parsed.environmentVariables[0].currentValue).toBeUndefined();
    expect(parsed.solution.componentInventory).toEqual([]);
    expect(captured.records.find(r => r.componentType === 380)?.documentation?.data.definition).toHaveProperty('defaultvalue');
  });

  it.each(['bad-base64', 'bad-json', 'permission', 'wrong-parent'])('fails strict capture and labels partial capture honestly for %s', async mode => {
    const f = documentationFixture();
    if (mode === 'bad-base64') f.rows.get(`webresourceset(${id(61)})`)!.content = '%%%';
    if (mode === 'bad-json') f.rows.get(`workflows(${id(29)})`)!.clientdata = '{bad-json';
    if (mode === 'wrong-parent') f.rows.get(`plugintypes(${id(90)})`)!._pluginassemblyid_value = id(999);
    if (mode === 'permission') {
      const get = f.service.get;
      f.service.get = async path => { if (path.startsWith('RetrieveRolePrivilegesRole')) throw new Error('HTTP 403'); return get(path); };
    }
    await expect(captureSnapshot(f.service, f.metadata, ['AcmeDemo'])).rejects.toBeInstanceOf(CaptureError);
    const partial = await captureSnapshot(f.service, f.metadata, ['AcmeDemo'], { allowPartial: true });
    expect(partial.manifest.complete).toBe(false);
    expect(partial.manifest.diagnostics.some(d => d.stage === 'documentation')).toBe(true);
    expect(partial.records.some(r => r.resolutionStatus === 'failed')).toBe(true);
  });

  it('accepts an empty JavaScript file but rejects malformed nested workflow actions', async () => {
    const f = documentationFixture();
    f.rows.get(`webresourceset(${id(61)})`)!.content = '';
    const empty = await captureSnapshot(f.service, f.metadata, ['AcmeDemo']);
    expect(parseSnapshot(empty, config()).webResources[0].functions).toEqual([]);
    f.rows.get(`workflows(${id(29)})`)!.clientdata = JSON.stringify({ properties: { definition: { triggers: {}, actions: { Scope: { type: 'Scope', actions: { Bad: null } } } } } });
    await expect(captureSnapshot(f.service, f.metadata, ['AcmeDemo'])).rejects.toBeInstanceOf(CaptureError);
  });

  it('requires explicit partial-documentation acceptance when a captured definition cannot be mapped', async () => {
    const { captured } = await snapshot();
    const portal = captured.records.find(r => r.componentTypeName === 'powerpagesite')!.documentation!;
    const page = (portal.data.components as Record<string, unknown>[]).find(c => c.powerpagecomponenttype === 2)!;
    page.content = JSON.stringify({ parentpageid: 'not-a-guid' });
    expect(() => parseSnapshot(captured, config())).toThrow('could not be mapped');
    const cfg = config(); cfg.snapshot = { path: 'fictional', allowPartial: true };
    const warnings: string[] = [];
    const parsed = parseSnapshot(captured, cfg, message => warnings.push(message));
    expect(warnings.some(w => w.includes('could not be mapped'))).toBe(true);
    expect(parsed.solution.componentInventory).toEqual(expect.arrayContaining([expect.objectContaining({ objectId: id(12001), status: 'unmapped' })]));
  });

  it('retains explicit row-only behavior and validates saved definition/provenance tampering', async () => {
    const f = documentationFixture();
    const captured = await captureSnapshot(f.service, f.metadata, ['AcmeDemo'], { documentation: false });
    expect(captured.records.every(r => !r.documentation)).toBe(true);
    expect(captured.manifest.documentationRequested).toBe(false);
    expect(f.paths.some(p => p.startsWith('RetrieveRolePrivilegesRole'))).toBe(false);
    expect(parseIndexArgs(['--url','https://example.test','--solutions','AcmeDemo','--inventory-only'])?.inventoryOnly).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), 'padocs-parity-validation-'));
    try {
      const { captured: full } = await snapshot();
      await writeSnapshot(full, join(dir, 'snapshot'), join(dir, 'index.json'));
      const manifestFile = join(dir, 'snapshot', 'manifest.json');
      const manifest = JSON.parse(readFileSync(manifestFile, 'utf8'));
      manifest.metadataPublicationMode = 'asIfPublished'; writeFileSync(manifestFile, JSON.stringify(manifest));
      expect(() => loadSnapshot(join(dir, 'snapshot'))).toThrow('published-only');
      manifest.metadataPublicationMode = 'mixed'; writeFileSync(manifestFile, JSON.stringify(manifest));
      const recordFile = join(dir, 'snapshot', 'components', '61', `${id(61)}.json`);
      const record = JSON.parse(readFileSync(recordFile, 'utf8')); record.documentation.data.definition.webresourceid = id(999); writeFileSync(recordFile, JSON.stringify(record));
      expect(() => loadSnapshot(join(dir, 'snapshot'))).toThrow('identity');
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});
