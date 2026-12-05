import * as fs from 'fs';
import * as path from 'path';
import { XMLValidator } from 'fast-xml-parser';
import type { ResolvedSnapshot, ResolvedEntityDoc, ResolvedAttributeDoc, ResolvedComponentRecordDoc } from '../dataverse/contracts.js';
import type { DocGenConfig } from '../config/schema.js';
import type { SolutionModel, TableModel, ColumnType, ConnectionReferenceModel, ComponentInventoryModel } from '../ir/index.js';
import { parseFormContent } from './formParser.js';
import { parseResolvedViewContent } from './viewParser.js';
import { validateDocumentation } from '../dataverse/documentation.js';
import { documentationAdapters, emptyDocumentation, mergeDocumentation } from './snapshotDocumentation.js';
import type { DocumentationCollections } from './snapshotDocumentationTypes.js';
import { metadataArray } from '../dataverse/metadataRepository.js';
import { guid } from '../dataverse/transport.js';

type JsonObject = Record<string, unknown>;
function object(value: unknown, label: string): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid snapshot ${label}: expected object`);
  return value as JsonObject;
}
function string(value: unknown, label: string): asserts value is string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid snapshot ${label}: expected nonempty string`);
}
function nullableString(value: unknown, label: string): void {
  if (value !== null && typeof value !== 'string') throw new Error(`Invalid snapshot ${label}: expected string or null`);
}
function boolean(value: unknown, label: string): void {
  if (typeof value !== 'boolean') throw new Error(`Invalid snapshot ${label}: expected boolean`);
}
function integer(value: unknown, label: string): void {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) throw new Error(`Invalid snapshot ${label}: expected nonnegative integer`);
}
function array(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) throw new Error(`Invalid snapshot ${label}: expected array`);
  return value;
}
function strings(value: unknown, label: string): string[] {
  const values = array(value, label);
  values.forEach(v => string(v, label));
  if (new Set(values).size !== values.length) throw new Error(`Invalid snapshot ${label}: duplicate values`);
  return values as string[];
}
function date(value: unknown, label: string): void {
  string(value, label);
  if (!/^\d{4}-\d\d-\d\dT.*Z$/.test(value) || !Number.isFinite(Date.parse(value))) throw new Error(`Invalid snapshot ${label}: expected UTC timestamp`);
}
function id(value: unknown, label: string): void {
  string(value, label);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) throw new Error(`Invalid snapshot ${label}: expected metadata GUID`);
}
const key = (type: number, guid: string): string => `${type}:${guid.toLowerCase()}`;
function inside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && !relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative);
}

/** Loads only declared local artifacts. Lexical and real-path checks prevent traversal and symlink escapes. */
export function loadSnapshot(snapshotPath: string, allowPartial = false, warn: (message: string) => void = console.warn): ResolvedSnapshot {
  const manifestPath = fs.statSync(snapshotPath).isDirectory() ? path.join(snapshotPath, 'manifest.json') : snapshotPath;
  const root = fs.realpathSync(path.dirname(manifestPath));
  if (!inside(root, fs.realpathSync(manifestPath))) throw new Error('Snapshot manifest escapes its directory');
  const read = (file: string): unknown => JSON.parse(fs.readFileSync(file, 'utf8')) as unknown;
  const manifest = object(read(manifestPath), 'manifest');
  if (manifest.schemaVersion !== 1) throw new Error('Unsupported snapshot schemaVersion (expected 1)');
  date(manifest.generatedUtc, 'generatedUtc');
  const sources = strings(manifest.sourceSolutions, 'sourceSolutions');
  if (!sources.length || new Set(sources.map(s => s.toLowerCase())).size !== sources.length) throw new Error('Snapshot sourceSolutions must be nonempty and unique');
  boolean(manifest.complete, 'complete');
  boolean(manifest.retrieveAsIfPublished, 'retrieveAsIfPublished');
  if (manifest.documentationRequested !== undefined) boolean(manifest.documentationRequested, 'documentationRequested');
  if (manifest.metadataPublicationMode !== undefined && !['asIfPublished', 'published', 'mixed'].includes(manifest.metadataPublicationMode as string)) throw new Error('Invalid snapshot metadataPublicationMode');
  const solutions = array(manifest.solutions, 'solutions');
  const names: string[] = [];
  for (const value of solutions) {
    const sol = object(value, 'solution');
    for (const field of ['uniqueName', 'displayName', 'version']) string(sol[field], `solution.${field}`);
    boolean(sol.isManaged, 'solution.isManaged');
    const publisher = object(sol.publisher, 'publisher');
    for (const field of ['uniqueName', 'displayName']) string(publisher[field], `publisher.${field}`);
    if (typeof publisher.prefix !== 'string') throw new Error('Invalid snapshot publisher.prefix');
    names.push(sol.uniqueName as string);
  }
  const normalizedNames = names.map(n => n.toLowerCase());
  if (names.length !== sources.length || new Set(normalizedNames).size !== names.length || sources.some(s => !normalizedNames.includes(s.toLowerCase()))) throw new Error('Snapshot solutions do not match sourceSolutions');
  for (const value of array(manifest.diagnostics, 'diagnostics')) {
    const diagnostic = object(value, 'diagnostic');
    string(diagnostic.stage, 'diagnostic.stage'); string(diagnostic.message, 'diagnostic.message');
    if (diagnostic.componentType !== undefined) integer(diagnostic.componentType, 'diagnostic.componentType');
    if (diagnostic.objectId !== undefined) id(diagnostic.objectId, 'diagnostic.objectId');
  }
  string(manifest.indexFile, 'indexFile');
  const entities = strings(manifest.entityFiles, 'entityFiles');
  const records = strings(manifest.componentFiles, 'componentFiles');
  const used = new Set<string>();
  const artifact = (relative: string): unknown => {
    if (path.isAbsolute(relative) || /^[a-z]:/i.test(relative) || relative.includes(':') || relative.split(/[\\/]/).some(p => p === '..' || p === '.' || !p)) throw new Error(`Unsafe snapshot artifact path: ${relative}`);
    const file = path.resolve(root, relative);
    if (!inside(root, file)) throw new Error(`Snapshot artifact escapes directory: ${relative}`);
    const real = fs.realpathSync(file);
    if (!inside(root, real)) throw new Error(`Snapshot artifact symlink escapes directory: ${relative}`);
    const canonical = process.platform === 'win32' ? real.toLowerCase() : real;
    if (used.has(canonical) || real === fs.realpathSync(manifestPath)) throw new Error(`Duplicate snapshot artifact: ${relative}`);
    used.add(canonical);
    return read(real);
  };
  const index = object(artifact(manifest.indexFile), 'index');
  date(index.generatedUtc, 'index.generatedUtc');
  const indexSources = strings(index.sourceSolutions, 'index.sourceSolutions');
  if (indexSources.length !== sources.length || sources.some(s => !indexSources.includes(s))) throw new Error('Snapshot index sourceSolutions mismatch');
  const indexed = new Map<string, JsonObject>();
  for (const value of array(index.components, 'index.components')) {
    const entry = object(value, 'index component');
    integer(entry.componentType, 'componentType'); id(entry.objectId, 'objectId');
    nullableString(entry.schemaName, 'schemaName'); boolean(entry.doNotIncludeSubcomponents, 'doNotIncludeSubcomponents');
    string(entry.source, 'source');
    if (!sources.includes(entry.source) && entry.source !== 'solutioncomponent' && !/^expanded:[a-z][a-z0-9_]*$/i.test(entry.source)) throw new Error('Invalid snapshot index component source');
    const entryKey = key(entry.componentType as number, entry.objectId as string);
    if (indexed.has(entryKey)) throw new Error('Duplicate snapshot index component');
    indexed.set(entryKey, entry);
  }
  const entityDocs = entities.map(file => {
    const entity = object(artifact(file), 'entity');
    id(entity.metadataId, 'entity.metadataId');
    for (const field of ['logicalName', 'schemaName']) string(entity[field], `entity.${field}`);
    nullableString(entity.displayName, 'entity.displayName'); nullableString(entity.description, 'entity.description');
    boolean(entity.isManaged, 'entity.isManaged');
    for (const field of ['isCustomEntity', 'isActivity']) if (entity[field] !== undefined) boolean(entity[field], field);
    if (entity.pluralDisplayName !== undefined) nullableString(entity.pluralDisplayName, 'pluralDisplayName');
    for (const value of array(entity.attributes, 'entity.attributes')) {
      const attr = object(value, 'attribute'); id(attr.metadataId, 'attribute.metadataId');
      for (const field of ['logicalName', 'schemaName', 'attributeType', 'requiredLevel']) string(attr[field], `attribute.${field}`);
      nullableString(attr.displayName, 'attribute.displayName'); nullableString(attr.description, 'attribute.description');
      boolean(attr.isCustomAttribute, 'isCustomAttribute'); boolean(attr.isManaged, 'attribute.isManaged');
      const details = object(attr.details, 'attribute.details');
      for (const field of ['MaxLength', 'maxLength']) if (details[field] !== undefined && details[field] !== null) integer(details[field], field);
      for (const field of ['Targets', 'targets']) if (details[field] !== undefined && details[field] !== null) strings(details[field], field);
    }
    for (const value of array(entity.relationships, 'entity.relationships')) {
      const rel = object(value, 'relationship'); id(rel.metadataId, 'relationship.metadataId'); string(rel.schemaName, 'relationship.schemaName');
      if (!['OneToMany', 'ManyToMany'].includes(rel.relationshipType as string)) throw new Error('Invalid snapshot relationshipType');
      for (const field of ['referencedEntity', 'referencingEntity', 'referencingAttribute']) nullableString(rel[field], `relationship.${field}`);
      boolean(rel.isCustomRelationship, 'isCustomRelationship'); boolean(rel.isManaged, 'relationship.isManaged');
    }
    return entity as unknown as ResolvedEntityDoc;
  });
  const recordDocs = records.map(file => {
    const record = object(artifact(file), 'record');
    integer(record.componentType, 'record.componentType'); id(record.objectId, 'record.objectId');
    string(record.componentTypeName, 'componentTypeName'); nullableString(record.name, 'record.name');
    if (record.isManaged !== null) boolean(record.isManaged, 'record.isManaged');
    const attributes = object(record.attributes, 'record.attributes');
    const primaryKeys: Record<number, string> = { 26: 'savedqueryid', 60: 'formid' };
    const primaryKey = (record.componentTypeName as string).toLowerCase() === 'connectionreference'
      ? 'connectionreferenceid' : primaryKeys[record.componentType as number];
    if (primaryKey && attributes[primaryKey] !== undefined) {
      id(attributes[primaryKey], primaryKey);
      if ((attributes[primaryKey] as string).toLowerCase() !== (record.objectId as string).toLowerCase()) throw new Error('Snapshot record primary key mismatch');
    }
    if (!['resolved', 'unmapped', 'failed'].includes(record.resolutionStatus as string)) throw new Error('Invalid snapshot resolutionStatus');
    if (record.documentation !== undefined) {
      object(record.documentation, 'documentation');
      if (record.resolutionStatus !== 'resolved') throw new Error('Unresolved snapshot record carries documentation');
      validateDocumentation(record.documentation as ResolvedComponentRecordDoc['documentation'] & {}, record as unknown as ResolvedComponentRecordDoc);
    }
    return record as unknown as ResolvedComponentRecordDoc;
  });
  if (recordDocs.some(r => r.documentation?.publicationMode === 'published') && !['published', 'mixed'].includes(manifest.metadataPublicationMode as string)) throw new Error('Snapshot hides published-only metadata provenance');
  if (manifest.metadataPublicationMode === 'published' && manifest.retrieveAsIfPublished) throw new Error('Conflicting snapshot publication provenance');
  const covered = new Set<string>();
  const matches = (type: number, guid: string, schemaName?: string): void => {
    const entryKey = key(type, guid);
    const entry = indexed.get(entryKey);
    if (!entry) throw new Error(`Snapshot artifact metadata ID is absent from index: ${entryKey}`);
    if (schemaName && entry.schemaName !== null && String(entry.schemaName).toLowerCase() !== schemaName.toLowerCase()) throw new Error(`Snapshot schema name mismatch: ${entryKey}`);
    if (covered.has(entryKey)) throw new Error(`Duplicate snapshot component artifact: ${entryKey}`);
    covered.add(entryKey);
  };
  const entityIds = new Set<string>(); const entityNames = new Set<string>();
  const attributeIds = new Set<string>();
  const relationships = new Map<string, string>();
  for (const entity of entityDocs) {
    if (entityIds.has(entity.metadataId.toLowerCase()) || entityNames.has(entity.logicalName.toLowerCase())) throw new Error('Duplicate snapshot entity');
    entityIds.add(entity.metadataId.toLowerCase()); entityNames.add(entity.logicalName.toLowerCase());
    if (indexed.has(key(1, entity.metadataId))) matches(1, entity.metadataId, entity.logicalName);
        const attributeNames = new Set<string>();
        for (const attr of entity.attributes) {
          const attrId = attr.metadataId.toLowerCase();
          if (attributeIds.has(attrId) || attributeNames.has(attr.logicalName.toLowerCase())) throw new Error('Duplicate snapshot attribute');
          attributeIds.add(attrId); attributeNames.add(attr.logicalName.toLowerCase());
          matches(2, attr.metadataId, `${entity.logicalName}.${attr.logicalName}`);
        }
        // A relationship can appear under both ends, but its metadata must agree.
        const localRelationships = new Set<string>();
        for (const rel of entity.relationships) {
          const relId = rel.metadataId.toLowerCase();
          const signature = JSON.stringify([rel.schemaName, rel.relationshipType, rel.referencedEntity, rel.referencingEntity, rel.referencingAttribute, rel.isCustomRelationship, rel.isManaged]);
          if (localRelationships.has(relId)) throw new Error('Duplicate snapshot relationship');
          if (relationships.has(relId) && relationships.get(relId) !== signature) throw new Error('Conflicting snapshot relationship metadata');
          localRelationships.add(relId); relationships.set(relId, signature);
          if (!covered.has(key(10, rel.metadataId))) matches(10, rel.metadataId, rel.schemaName);
        }
    if (!indexed.has(key(1, entity.metadataId)) && !entity.attributes.some(a => indexed.has(key(2, a.metadataId))) && !entity.relationships.some(r => indexed.has(key(10, r.metadataId)))) throw new Error('Snapshot entity does not correspond to indexed metadata');
  }
  for (const record of recordDocs) matches(record.componentType, record.objectId);
  const missing = [...indexed.keys()].filter(k => !covered.has(k));
  const failed = recordDocs.some(r => r.resolutionStatus === 'failed');
  if (manifest.complete && (missing.length || failed || (manifest.diagnostics as unknown[]).length)) throw new Error('Snapshot declares complete but contains missing/failed artifacts or diagnostics');
  if (!manifest.complete && !allowPartial) throw new Error('Snapshot is incomplete; set snapshot.allowPartial: true to explicitly accept partial documentation');
  if (!manifest.complete) {
    warn(`Snapshot is incomplete — partial documentation opted in (${missing.length} missing indexed artifacts).`);
    for (const value of manifest.diagnostics as JsonObject[]) warn(`Snapshot diagnostic [${value.stage}]: ${value.message}`);
  }
  return { manifest, index, entities: entityDocs, records: recordDocs } as unknown as ResolvedSnapshot;
}

const TYPES: Record<string, ColumnType> = {
  string: 'string', memo: 'memo', integer: 'integer', bigint: 'integer', decimal: 'decimal', double: 'decimal', money: 'money',
  boolean: 'boolean', datetime: 'datetime', lookup: 'lookup', customer: 'lookup', owner: 'lookup', picklist: 'optionset',
  multiselectpicklist: 'optionset', state: 'optionset', status: 'optionset', uniqueidentifier: 'uniqueidentifier',
};
function column(attr: ResolvedAttributeDoc): TableModel['columns'][number] {
  return {
    logicalName: attr.logicalName, displayName: attr.displayName ?? attr.logicalName, description: attr.description ?? '',
    type: TYPES[attr.attributeType.toLowerCase()] ?? 'unknown', isRequired: ['applicationrequired', 'systemrequired', 'required'].includes(attr.requiredLevel.toLowerCase()),
    isCustom: attr.isCustomAttribute, maxLength: (attr.details.MaxLength ?? attr.details.maxLength) as number | undefined,
    targets: (attr.details.Targets ?? attr.details.targets) as string[] | undefined,
  };
}
function xml(value: unknown, root: string): string {
  string(value, root);
  if (XMLValidator.validate(value) !== true || !new RegExp(`<${root}(?:\\s|/?>)`).test(value)) throw new Error(`Invalid ${root} XML`);
  return value;
}

/** One deduplicated union, not a reconstruction of individual solution layers. */
export function parseSnapshot(snapshot: ResolvedSnapshot, config: DocGenConfig, warn: (message: string) => void = console.warn): DocumentationCollections & { solution: SolutionModel; connectionReferences: ConnectionReferenceModel[]; sourceSolutions: ResolvedSnapshot['manifest']['solutions'] } {
  const tables: TableModel[] = snapshot.entities.map(entity => ({
    logicalName: entity.logicalName, displayName: entity.displayName ?? entity.logicalName, pluralDisplayName: entity.pluralDisplayName ?? '',
    description: entity.description ?? '', isCustom: entity.isCustomEntity ?? entity.logicalName.includes('_'), isActivity: entity.isActivity ?? false,
    columns: entity.attributes.map(column).filter(c => !config.parse.excludedColumns.includes(c.logicalName) && (!config.parse.customColumnsOnly || c.isCustom) && !(config.parse.excludeBaseCurrencyFields && c.type === 'money' && c.logicalName.endsWith('_base'))),
    relationships: config.components.relationships ? entity.relationships.filter(r => (!config.parse.excludeStandardRelationships || r.isCustomRelationship) && r.referencedEntity && r.referencingEntity).flatMap(r => {
      const base = { name: r.schemaName, referencingEntity: r.referencingEntity!, referencedEntity: r.referencedEntity!, referencingAttribute: r.referencingAttribute ?? '', description: '', isCustom: r.isCustomRelationship };
      if (r.relationshipType === 'ManyToMany') return [{ ...base, type: 'ManyToMany' as const }];
      const result: TableModel['relationships'] = [];
      if (r.referencingEntity === entity.logicalName) result.push({ ...base, type: 'ManyToOne' });
      if (r.referencedEntity === entity.logicalName) result.push({ ...base, type: 'OneToMany' });
      return result;
    }) : [], forms: [], views: [],
  }));
  const inventory: ComponentInventoryModel[] = [];
  if (config.components.relationships) {
    const unavailable = new Set<string>();
    for (const entity of snapshot.entities) for (const rel of entity.relationships) {
      if ((!rel.referencedEntity || !rel.referencingEntity) && !unavailable.has(rel.metadataId)) {
        unavailable.add(rel.metadataId);
        inventory.push({ componentType: 10, componentTypeName: 'Relationship', objectId: rel.metadataId, name: `${rel.schemaName} (relationship endpoints unavailable)`, isManaged: rel.isManaged, status: 'unmapped' });
        warn(`Snapshot relationship ${rel.schemaName} could not be mapped: relationship endpoints unavailable`);
      }
    }
  }
  const refs: ConnectionReferenceModel[] = [];
  const documentation = emptyDocumentation();
  const unsupportedPortalIds = new Map<string, Set<string>>();
  for (const record of snapshot.records) {
    // Use the resolved table name; the legacy numeric connection-reference code is not publicly verified.
    const isConnectionReference = record.componentTypeName.toLowerCase() === 'connectionreference';
    let mapped = record.resolutionStatus === 'resolved' && (
      (record.componentType === 60 && !config.components.forms) ||
      (record.componentType === 26 && !config.components.views) ||
      (isConnectionReference && !config.components.connectionReferences)
    );
    let status = record.resolutionStatus; let reason = '';
    if (status === 'resolved') {
      try {
        if (record.documentation) {
          const validated = validateDocumentation(record.documentation, record);
          for (const adapter of documentationAdapters) {
            const models = adapter(record, config, tables, validated);
            if (models !== undefined) { mergeDocumentation(documentation, models); mapped = true; break; }
          }
          if (record.documentation.kind === 'powerPages' && config.components.powerPages) {
            const data = record.documentation.data;
            const siteId = guid((data.definition as Record<string, unknown>).powerpagesiteid);
            const ids = unsupportedPortalIds.get(siteId) ?? new Set<string>();
            for (const c of metadataArray(data.components)) if (![1,2,3,4,5,6,7,8,9,10,11,12,13,15,17,27].includes(c.powerpagecomponenttype as number)) ids.add(guid(c.powerpagecomponentid));
            unsupportedPortalIds.set(siteId, ids);
          }
        }
        const a = record.attributes;
        const entityName = a.objecttypecode ?? a.returnedtypecode;
        const table = tables.find(t => t.logicalName === entityName);
        if (record.componentType === 60 && config.components.forms) {
          if (!table) throw new Error('form table metadata unavailable');
          integer(a.type, 'form.type');
          if (a.formactivationstate !== undefined) integer(a.formactivationstate, 'formactivationstate');
          const types = { 2: 'Main', 6: 'Quick View', 7: 'Quick Create', 11: 'Card' } as const;
          const form = parseFormContent(xml(a.formxml, 'form'), types[a.type as keyof typeof types] ?? 'Other', record.name ?? record.objectId, a.formactivationstate !== 0);
          if (form) table.forms.push(form);
          mapped = true;
        } else if (record.componentType === 26 && config.components.views) {
          if (!table) throw new Error('view table metadata unavailable');
          integer(a.querytype, 'querytype');
          for (const field of ['isquickfindquery', 'isdefault']) if (a[field] !== undefined) boolean(a[field], field);
          table.views.push(parseResolvedViewContent(xml(a.fetchxml, 'fetch'), xml(a.layoutxml, 'grid'), record.name ?? record.objectId, a.querytype as number, a.isquickfindquery === true, a.isdefault === true));
          mapped = true;
        } else if (isConnectionReference && config.components.connectionReferences) {
          string(a.connectionreferencelogicalname, 'connectionreferencelogicalname'); string(a.connectorid, 'connectorid');
          if (a.connectionreferencedisplayname !== undefined && a.connectionreferencedisplayname !== null) string(a.connectionreferencedisplayname, 'connectionreferencedisplayname');
          const api = a.connectorid.split('/').pop() ?? '';
          const connectorName = ({ shared_commondataserviceforapps: 'Microsoft Dataverse', shared_office365: 'Office 365 Outlook', shared_sharepointonline: 'SharePoint Online', shared_teams: 'Microsoft Teams' } as Record<string, string>)[api] ?? api.replace(/^shared_/, '').replace(/_/g, ' ');
          refs.push({ logicalName: a.connectionreferencelogicalname, displayName: (a.connectionreferencedisplayname as string | null | undefined) ?? record.name ?? a.connectionreferencelogicalname, connectorId: a.connectorid, connectorName });
          mapped = true;
        }
      } catch (err) {
        mapped = false; status = 'unmapped'; reason = (err as Error).message;
        if (record.documentation && !config.snapshot?.allowPartial) throw new Error(`Snapshot documentation could not be mapped: ${record.componentTypeName} ${record.objectId}: ${reason}`);
        warn(`Snapshot ${record.componentTypeName} ${record.objectId} could not be mapped: ${reason}`);
      }
    }
    if (!mapped) inventory.push({ componentType: record.componentType, componentTypeName: record.componentTypeName, objectId: record.objectId, name: reason ? `${record.name ?? record.objectId} (${reason})` : record.name, isManaged: record.isManaged, status });
  }
  const covered = new Set(snapshot.records.map(r => key(r.componentType, r.objectId)));
  for (const e of snapshot.entities) {
    covered.add(key(1, e.metadataId)); e.attributes.forEach(a => covered.add(key(2, a.metadataId))); e.relationships.forEach(r => covered.add(key(10, r.metadataId)));
  }
  for (const entry of snapshot.index.components) if (!covered.has(key(entry.componentType, entry.objectId))) inventory.push({ componentType: entry.componentType, componentTypeName: `Component type ${entry.componentType}`, objectId: entry.objectId, name: entry.schemaName, isManaged: null, status: 'failed' });
  const formOrder = ['Main', 'Quick Create', 'Quick View', 'Card', 'Other'];
  for (const table of tables) {
    table.forms.sort((a, b) => formOrder.indexOf(a.type) - formOrder.indexOf(b.type));
    table.views.sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name));
  }
  for (const site of documentation.powerPages) {
    site.otherComponentCount = unsupportedPortalIds.get(site.id)?.size ?? 0;
    for (const value of Object.values(site)) if (Array.isArray(value)) value.sort((a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name));
  }
  refs.sort((a, b) => a.displayName.localeCompare(b.displayName));
  const single = snapshot.manifest.solutions.length === 1 ? snapshot.manifest.solutions[0] : undefined;
  const provenance = {
    generatedUtc: snapshot.manifest.generatedUtc, sourceSolutions: snapshot.manifest.sourceSolutions,
    complete: snapshot.manifest.complete, retrieveAsIfPublished: snapshot.manifest.retrieveAsIfPublished,
    metadataPublicationMode: snapshot.manifest.metadataPublicationMode, documentationRequested: snapshot.manifest.documentationRequested,
  };
  const solution: SolutionModel = {
    uniqueName: single?.uniqueName ?? 'snapshot-union', displayName: single?.displayName ?? `Snapshot union (${snapshot.manifest.sourceSolutions.join(', ')})`,
    version: single?.version ?? '', isManaged: single?.isManaged ?? false,
    publisher: single?.publisher ?? { uniqueName: '', displayName: 'Multiple source publishers', prefix: '' }, tables, componentInventory: inventory,
    snapshotProvenance: provenance,
  };
  return { ...documentation, solution, connectionReferences: refs, sourceSolutions: snapshot.manifest.solutions };
}
