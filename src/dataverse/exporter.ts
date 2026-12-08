import { SafeExportError, safeErrorMessage } from './errors.js';
import type { ComponentIndexEntry, ExportDiagnostic, ResolvedAttributeDoc, ResolvedComponentRecordDoc, ResolvedEntityDoc, ResolvedRelationshipDoc, ResolvedSnapshot, ResolvedSolutionDoc } from './contracts.js';
import { guid, literal, object, text, type JsonObject } from './transport.js';
import { metadataArray, type MetadataService } from './metadataRepository.js';
import { resolveDocumentation } from './documentation.js';
import { APP_DOCUMENTATION_COLUMNS } from './appDocumentation.js';

export interface ReadService { list(path: string): Promise<JsonObject[]>; get(path: string): Promise<JsonObject> }
export const RECORD_MAPS: Record<number, { table: string; set: string; id: string; name: string; columns: string[] }> = {
  20: { table: 'role', set: 'roles', id: 'roleid', name: 'name', columns: ['ismanaged', '_businessunitid_value'] },
  26: { table: 'savedquery', set: 'savedqueries', id: 'savedqueryid', name: 'name', columns: ['returnedtypecode', 'querytype', 'ismanaged', 'isquickfindquery', 'isdefault', 'fetchxml', 'layoutxml'] },
  29: { table: 'workflow', set: 'workflows', id: 'workflowid', name: 'name', columns: ['category', 'type', 'primaryentity', 'ismanaged', 'clientdata', 'xaml', 'statecode', 'mode', 'scope', 'runas', 'triggeroncreate', 'triggerondelete', 'triggeronupdateattributelist', 'updatestage', 'ondemand', 'processtriggerscope', 'processtriggerformid', 'description'] },
  36: { table: 'template', set: 'templates', id: 'templateid', name: 'title', columns: ['ismanaged'] },
  59: { table: 'savedqueryvisualization', set: 'savedqueryvisualizations', id: 'savedqueryvisualizationid', name: 'name', columns: ['primaryentitytypecode', 'ismanaged', 'datadescription', 'presentationdescription'] },
  60: { table: 'systemform', set: 'systemforms', id: 'formid', name: 'name', columns: ['objecttypecode', 'type', 'ismanaged', 'formactivationstate', 'formxml'] },
  61: { table: 'webresource', set: 'webresourceset', id: 'webresourceid', name: 'name', columns: ['displayname', 'webresourcetype', 'ismanaged', 'content', 'dependencyxml', 'introducedversion'] },
  62: { table: 'sitemap', set: 'sitemaps', id: 'sitemapid', name: 'sitemapname', columns: ['sitemapnameunique', 'ismanaged', 'sitemapxml'] },
  80: { table: 'appmodule', set: 'appmodules', id: 'appmoduleid', name: 'uniquename', columns: ['appmoduleidunique', 'name', 'description', 'ismanaged', 'clienttype', 'formfactor', 'statecode'] },
  90: { table: 'plugintype', set: 'plugintypes', id: 'plugintypeid', name: 'name', columns: ['typename', '_pluginassemblyid_value', 'ismanaged'] },
  91: { table: 'pluginassembly', set: 'pluginassemblies', id: 'pluginassemblyid', name: 'name', columns: ['version', 'isolationmode', 'sourcetype', 'ismanaged'] },
  92: { table: 'sdkmessageprocessingstep', set: 'sdkmessageprocessingsteps', id: 'sdkmessageprocessingstepid', name: 'name', columns: ['stage', 'mode', 'rank', 'filteringattributes', 'ismanaged'] },
  93: { table: 'sdkmessageprocessingstepimage', set: 'sdkmessageprocessingstepimages', id: 'sdkmessageprocessingstepimageid', name: 'name', columns: ['imagetype', 'attributes', 'entityalias', '_sdkmessageprocessingstepid_value', 'ismanaged'] },
  300: { table: 'canvasapp', set: 'canvasapps', id: 'canvasappid', name: 'name', columns: ['displayname', 'description', 'ismanaged'] },
  380: { table: 'environmentvariabledefinition', set: 'environmentvariabledefinitions', id: 'environmentvariabledefinitionid', name: 'schemaname', columns: ['ismanaged'] },
  381: { table: 'environmentvariablevalue', set: 'environmentvariablevalues', id: 'environmentvariablevalueid', name: 'environmentvariablevalueid', columns: ['_environmentvariabledefinitionid_value', 'ismanaged'] },
  // Retained from the source C# mapping; a stable public solutioncomponent choice
  // for 10142 is not documented. Preserve index identity; do not remap Connector types.
  10142: { table: 'connectionreference', set: 'connectionreferences', id: 'connectionreferenceid', name: 'connectionreferencelogicalname', columns: ['connectionreferencedisplayname', 'connectorid', 'ismanaged'] },
};
const nullable = (value: unknown): string | null => value == null ? null : text(value);
const bool = (value: unknown): boolean => { if (value == null) return false; if (typeof value !== 'boolean') throw new SafeExportError('Malformed metadata boolean'); return value; };
export function metadataLabel(value: unknown): string | null {
  if (value == null) return null;
  const label = object(value);
  const user = label.UserLocalizedLabel == null ? null : object(label.UserLocalizedLabel).Label;
  if (typeof user === 'string' && user.trim()) return user;
  if (label.LocalizedLabels == null) return null;
  const localized = metadataArray(label.LocalizedLabels).filter(item => typeof item.Label === 'string' && !!item.Label.trim());
  return (localized.find(item => item.LanguageCode === 1033)?.Label ?? localized[0]?.Label ?? null) as string | null;
}
const label = metadataLabel;
export function shouldSkipAttribute(attribute: JsonObject): boolean {
  return ['createdby', 'modifiedby', 'statecode', 'statuscode', 'ownerid', 'owningbusinessunit', 'owninguser', 'owningteam'].includes(text(attribute.LogicalName).toLowerCase()) || attribute.AttributeType === 'Owner';
}
export function mapAttribute(a: JsonObject): ResolvedAttributeDoc {
  const type = nullable(a.AttributeType) ?? 'Unknown', details: Record<string, unknown> = {};
  const properties: Record<string, string[]> = { String: ['MaxLength', 'Format'], Memo: ['MaxLength'], Integer: ['MinValue', 'MaxValue'], Decimal: ['Precision', 'MinValue', 'MaxValue'], Money: ['Precision'], Double: ['Precision', 'MinValue', 'MaxValue'], DateTime: ['Format'], Lookup: ['Targets'], Customer: ['Targets'], Owner: ['Targets'] };
  for (const key of properties[type] ?? []) {
    const value = a[key] ?? null;
    if (value !== null) {
      if (key === 'Targets') {
        if (!Array.isArray(value) || value.some(target => typeof target !== 'string' || !target.trim())) throw new SafeExportError('Malformed lookup target metadata');
      } else if (key === 'Format') { text(value); }
      else if (typeof value !== 'number' || !Number.isFinite(value) || (['MaxLength', 'Precision'].includes(key) && !Number.isInteger(value))) throw new SafeExportError('Malformed numeric attribute metadata');
    }
    details[key[0].toLowerCase() + key.slice(1)] = value;
  }
  if (type === 'DateTime') details.behavior = a.DateTimeBehavior == null ? null : nullable(object(a.DateTimeBehavior).Value);
  if (a.OptionSet != null) {
    const options = object(a.OptionSet);
    details.optionSetName = options.Name ?? null;
    const values = type === 'Boolean'
      ? [options.FalseOption, options.TrueOption].filter(value => value != null).map(object)
      : options.Options == null ? [] : metadataArray(options.Options);
    details.options = values.map(o => {
      if (o.Value != null && (typeof o.Value !== 'number' || !Number.isInteger(o.Value))) throw new SafeExportError('Malformed option metadata value');
      return { value: o.Value ?? null, label: label(o.Label) };
    });
  }
  return { metadataId: guid(a.MetadataId), logicalName: text(a.LogicalName), schemaName: text(a.SchemaName), displayName: label(a.DisplayName), attributeType: type, requiredLevel: a.RequiredLevel == null ? 'None' : nullable(object(a.RequiredLevel).Value) ?? 'None', isCustomAttribute: bool(a.IsCustomAttribute), isManaged: bool(a.IsManaged), description: label(a.Description), details };
}
export function mapRelationship(r: JsonObject): ResolvedRelationshipDoc {
  const many = r.Entity1LogicalName != null;
  return { metadataId: guid(r.MetadataId), schemaName: text(r.SchemaName), relationshipType: many ? 'ManyToMany' : 'OneToMany', referencedEntity: nullable(many ? r.Entity1LogicalName : r.ReferencedEntity), referencingEntity: nullable(many ? r.Entity2LogicalName : r.ReferencingEntity), referencingAttribute: nullable(r.ReferencingAttribute), isCustomRelationship: bool(r.IsCustomRelationship), isManaged: bool(r.IsManaged) };
}
export function normalizeRecord(record: JsonObject): Record<string, unknown> {
  const attributes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key.startsWith('@') || key.includes('@')) continue;
    const lookup = /^_(.+)_value$/.exec(key);
    if (lookup) {
      attributes[lookup[1]] = value == null ? null : { LogicalName: text(record[`${key}@Microsoft.Dynamics.CRM.lookuplogicalname`]), Id: guid(value), Name: nullable(record[`${key}@OData.Community.Display.V1.FormattedValue`]) };
    } else attributes[key] = value;
  }
  return attributes;
}
export class CaptureError extends SafeExportError {
  constructor(readonly snapshot: ResolvedSnapshot) { super(`Capture failed with ${snapshot.manifest.diagnostics.length} resolution error(s): ${snapshot.manifest.diagnostics[0]?.message ?? 'Definition resolution failed'}. Use --allow-partial to retain an incomplete snapshot`); }
}
export interface CaptureOptions { allowPartial?: boolean; indexOnly?: boolean; documentation?: boolean; generatedUtc?: string }
export async function captureSnapshot(service: ReadService, metadata: MetadataService, suppliedSolutions: string[], options: CaptureOptions = {}): Promise<ResolvedSnapshot> {
  const names = [...new Map(suppliedSolutions.map(n => [text(n).trim().toLowerCase(), n.trim()])).values()];
  if (!names.length) throw new SafeExportError('At least one solution is required');
  const diagnostics: ExportDiagnostic[] = [], entries = new Map<string, ComponentIndexEntry>(), entities: ResolvedEntityDoc[] = [], records: ResolvedComponentRecordDoc[] = [];
  const failures = new Set<string>();
  const diagnostic = (stage: string, componentType?: number, objectId?: string, error?: unknown): void => {
    const key = `${stage}:${componentType}:${objectId}`;
    if (!failures.has(key)) { failures.add(key); diagnostics.push({ stage, componentType, objectId, message: safeErrorMessage(error) }); }
  };
  const add = (type: number, id: unknown, schemaName: string | null, includeAll = false, source = 'solutioncomponent'): void => {
    const objectId = guid(id), key = `${type}:${objectId}`, previous = entries.get(key);
    if (previous) { if (includeAll) previous.doNotIncludeSubcomponents = false; if (schemaName) previous.schemaName = schemaName; }
    else entries.set(key, { componentType: type, objectId, schemaName, doNotIncludeSubcomponents: !includeAll, source });
  };
  const rows = await service.list(`solutions?$select=solutionid,uniquename,friendlyname,version,ismanaged&$expand=publisherid($select=uniquename,friendlyname,customizationprefix)&$filter=${names.map(n => `uniquename eq ${literal(n)}`).join(' or ')}`);
  const solutions: ResolvedSolutionDoc[] = [], ids: string[] = [];
  for (const name of names) {
    const matches = rows.filter(r => text(r.uniquename).toLowerCase() === name.toLowerCase());
    if (matches.length !== 1) throw new SafeExportError('A requested solution is missing or ambiguous');
    const row = matches[0], publisher = object(row.publisherid);
    ids.push(guid(row.solutionid));
    solutions.push({ uniqueName: text(row.uniquename), displayName: text(row.friendlyname), version: text(row.version), isManaged: bool(row.ismanaged), publisher: { uniqueName: text(publisher.uniquename), displayName: text(publisher.friendlyname), prefix: text(publisher.customizationprefix) } });
  }
  const raw = await service.list(`solutioncomponents?$select=componenttype,objectid,rootcomponentbehavior,_solutionid_value&$filter=${ids.map(id => `_solutionid_value eq ${id}`).join(' or ')}`);
  for (const row of raw) {
    const type = row.componenttype;
    if (typeof type !== 'number' || !Number.isInteger(type) || type <= 0) throw new SafeExportError('Invalid component type');
    const id = guid(row.objectid);
    if (!ids.includes(guid(row._solutionid_value))) throw new SafeExportError('Unexpected solution component parent');
    if (row.rootcomponentbehavior != null && ![0, 1, 2].includes(row.rootcomponentbehavior as number)) throw new SafeExportError('Invalid root component behavior');
    add(type, id, null, type === 1 && row.rootcomponentbehavior === 0);
  }
  const attributeCache = new Map<string, Promise<JsonObject>>(), relationshipCache = new Map<string, Promise<JsonObject>>(), entityCache = new Map<string, Promise<JsonObject>>();
  const entity = (key: string): Promise<JsonObject> => { if (!entityCache.has(key)) entityCache.set(key, metadata.retrieveEntity(key)); return entityCache.get(key)!; };
  const attribute = (id: string): Promise<JsonObject> => { if (!attributeCache.has(id)) attributeCache.set(id, metadata.retrieveAttribute(id)); return attributeCache.get(id)!; };
  const relationship = (id: string): Promise<JsonObject> => { if (!relationshipCache.has(id)) relationshipCache.set(id, metadata.retrieveRelationship(id)); return relationshipCache.get(id)!; };
  const parents = new Map<string, boolean>();
  for (const entry of [...entries.values()]) {
    if (entry.componentType === 1) parents.set(entry.objectId, !entry.doNotIncludeSubcomponents);
    if (entry.componentType === 2 || entry.componentType === 10) {
      try {
        const data = entry.componentType === 2 ? await attribute(entry.objectId) : await relationship(entry.objectId);
        if (guid(data.MetadataId) !== entry.objectId) throw new SafeExportError('Metadata identity mismatch');
        if (entry.componentType === 2 && shouldSkipAttribute(data)) { entries.delete(`2:${entry.objectId}`); continue; }
        entry.schemaName = entry.componentType === 2 ? `${text(data.EntityLogicalName)}.${text(data.LogicalName)}` : text(data.SchemaName);
        const parentNames = entry.componentType === 2 ? [text(data.EntityLogicalName)] : [data.ReferencedEntity, data.ReferencingEntity, data.Entity1LogicalName, data.Entity2LogicalName].filter((n): n is string => typeof n === 'string' && !!n);
        if (!parentNames.length) throw new SafeExportError('Relationship parents missing');
        for (const name of new Set(parentNames)) { const parent = await entity(name), id = guid(parent.MetadataId); if (!parents.has(id)) parents.set(id, false); entityCache.set(id, Promise.resolve(parent)); }
      } catch (error) { diagnostic('metadata', entry.componentType, entry.objectId, error); }
    }
  }
  for (const [id, includeAll] of parents) {
    try {
      const meta = await entity(id), logical = text(meta.LogicalName);
      if (guid(meta.MetadataId) !== id) throw new SafeExportError('Metadata identity mismatch');
      const entityEntry = entries.get(`1:${id}`); if (entityEntry) entityEntry.schemaName = logical;
      const attrs = metadataArray(meta.Attributes).filter(a => !shouldSkipAttribute(a));
      const rels = [...metadataArray(meta.OneToManyRelationships), ...metadataArray(meta.ManyToManyRelationships)];
      if (includeAll) {
        for (const a of attrs) add(2, a.MetadataId, `${logical}.${text(a.LogicalName)}`, false, `expanded:${logical}`);
        for (const r of rels) add(10, r.MetadataId, text(r.SchemaName), false, `expanded:${logical}`);
        // Web API exposes these table-type fields as Edm.String logical names, not SDK numeric codes.
        for (const [type, field] of [[60, 'objecttypecode'], [26, 'returnedtypecode'], [59, 'primaryentitytypecode']] as const) {
          try { const map = RECORD_MAPS[type]; for (const child of await service.list(`${map.set}?$select=${map.id}&$filter=${field} eq ${literal(logical)}`)) add(type, child[map.id], `${logical}:${map.table}`, false, `expanded:${logical}`); }
          catch (error) { diagnostic(`expand:${type}`, 1, id, error); }
        }
      }
      if (!options.indexOnly) entities.push({ metadataId: id, logicalName: logical, schemaName: text(meta.SchemaName), displayName: label(meta.DisplayName), description: label(meta.Description), isManaged: bool(meta.IsManaged), isCustomEntity: bool(meta.IsCustomEntity), isActivity: bool(meta.IsActivity), pluralDisplayName: label(meta.DisplayCollectionName), attributes: attrs.filter(a => includeAll || entries.has(`2:${guid(a.MetadataId)}`)).map(mapAttribute).sort((a,b) => a.logicalName.localeCompare(b.logicalName)), relationships: [...new Map(rels.filter(r => includeAll || entries.has(`10:${guid(r.MetadataId)}`)).map(mapRelationship).map(r => [r.metadataId, r])).values()].sort((a,b) => a.schemaName.localeCompare(b.schemaName)) });
    } catch (error) { diagnostic('entity', 1, id, error); }
  }
  const resolvedMetadata = new Set(entities.flatMap(e => [`1:${e.metadataId}`, ...e.attributes.map(a => `2:${a.metadataId}`), ...e.relationships.map(r => `10:${r.metadataId}`)]));
  for (let i = diagnostics.length - 1; i >= 0; i--) {
    const item = diagnostics[i];
    if (item.stage === 'metadata' && item.componentType !== undefined && item.objectId && resolvedMetadata.has(`${item.componentType}:${item.objectId}`)) diagnostics.splice(i, 1);
  }
  if (!options.indexOnly) {
    for (const entry of entries.values()) if ([1, 2, 10].includes(entry.componentType) && !resolvedMetadata.has(`${entry.componentType}:${entry.objectId}`)) diagnostic('resolution', entry.componentType, entry.objectId);
  }
  const recordMaps = { ...RECORD_MAPS };
  if (!options.indexOnly && [...entries.values()].some(e => e.componentType >= 10000 && !recordMaps[e.componentType])) {
    try {
      const allowed = [...Object.keys(APP_DOCUMENTATION_COLUMNS), 'connectionreference'];
      const definitions = await service.list(`EntityDefinitions?$select=LogicalName,EntitySetName,PrimaryIdAttribute,PrimaryNameAttribute,ObjectTypeCode&$filter=${allowed.map(n => `LogicalName eq ${literal(n)}`).join(' or ')}`);
      for (const definition of definitions) {
        const table = text(definition.LogicalName), type = definition.ObjectTypeCode;
        if (!allowed.includes(table) || typeof type !== 'number' || !Number.isInteger(type)) throw new SafeExportError('Malformed component table discovery');
        if (![definition.EntitySetName, definition.PrimaryIdAttribute, definition.PrimaryNameAttribute].every(v => typeof v === 'string' && /^[a-z][a-z0-9_]*$/i.test(v))) throw new SafeExportError('Invalid discovered component table identifier');
        if (recordMaps[type] && recordMaps[type].table !== table) throw new SafeExportError('Conflicting discovered component type');
        recordMaps[type] = { table, set: text(definition.EntitySetName), id: text(definition.PrimaryIdAttribute), name: text(definition.PrimaryNameAttribute),
          columns: table === 'connectionreference' ? RECORD_MAPS[10142].columns : APP_DOCUMENTATION_COLUMNS[table as keyof typeof APP_DOCUMENTATION_COLUMNS] };
      }
    } catch (error) { diagnostic('component-table-discovery', undefined, undefined, error); }
  }
  const context = { service, metadata, components: [...entries.values()] };
  if (!options.indexOnly) for (const entry of entries.values()) {
    if (resolvedMetadata.has(`${entry.componentType}:${entry.objectId}`)) continue;
    const map = recordMaps[entry.componentType];
    const isChoice = entry.componentType === 9 && options.documentation !== false;
    const doc: ResolvedComponentRecordDoc = { componentType: entry.componentType, componentTypeName: isChoice ? 'optionset' : map?.table ?? `UnmappedType_${entry.componentType}`, objectId: entry.objectId, name: entry.schemaName, isManaged: null, attributes: {}, resolutionStatus: map || isChoice ? 'failed' : 'unmapped' };
    if ([1, 2, 10].includes(entry.componentType)) doc.resolutionStatus = 'failed';
    else if (map) try {
      const row = await service.get(`${map.set}(${entry.objectId})?$select=${[...new Set([map.id, map.name, ...map.columns])].join(',')}`);
      if (guid(row[map.id]) !== entry.objectId) throw new SafeExportError('Record identity mismatch');
      const numericFields = new Set(['category', 'type', 'querytype', 'webresourcetype', 'clienttype', 'isolationmode', 'sourcetype', 'stage', 'mode', 'rank', 'formactivationstate', 'statecode', 'scope', 'runas', 'updatestage', 'processtriggerscope', 'imagetype', 'formfactor', 'powerpagecomponenttype', 'lcid']);
      const booleanFields = new Set(['ismanaged', 'isquickfindquery', 'isdefault', 'triggeroncreate', 'triggerondelete', 'ondemand']);
      for (const key of map.columns) {
        const value = row[key];
        if (value == null) continue;
        if (booleanFields.has(key)) { bool(value); continue; }
        if (numericFields.has(key) ? typeof value !== 'number' || !Number.isInteger(value) : typeof value !== 'string') throw new SafeExportError('Malformed component record field');
      }
      doc.name = nullable(row[map.name]); doc.isManaged = row.ismanaged == null ? null : bool(row.ismanaged); doc.attributes = normalizeRecord(row); doc.resolutionStatus = 'resolved';
    } catch (error) { diagnostic('record', entry.componentType, entry.objectId, error); }
    if (options.documentation !== false && (doc.resolutionStatus === 'resolved' || isChoice)) {
      try {
        doc.documentation = await resolveDocumentation(doc, context);
        if (isChoice && doc.documentation) {
          const definition = object(doc.documentation.data.definition);
          doc.attributes = definition; doc.name = text(definition.Name); doc.resolutionStatus = 'resolved';
        }
      } catch (error) { doc.resolutionStatus = 'failed'; diagnostic('documentation', entry.componentType, entry.objectId, error); }
    }
    if (doc.resolutionStatus === 'failed') doc.attributes._retrievalError = 'Definition retrieval or validation failed';
    records.push(doc);
  }
  const generatedUtc = options.generatedUtc ?? new Date().toISOString();
  const snapshot: ResolvedSnapshot = { index: { sourceSolutions: names, generatedUtc, components: [...entries.values()].sort((a,b) => a.componentType - b.componentType || a.objectId.localeCompare(b.objectId)) }, entities, records, manifest: { schemaVersion: 1, generatedUtc, sourceSolutions: names, solutions, retrieveAsIfPublished: true, metadataPublicationMode: records.some(r => r.documentation?.publicationMode === 'published') ? 'mixed' : 'asIfPublished', documentationRequested: !options.indexOnly && options.documentation !== false, complete: diagnostics.length === 0, diagnostics, indexFile: 'solution-components.json', entityFiles: [], componentFiles: [] } };
  if (!options.allowPartial && diagnostics.length) throw new CaptureError(snapshot);
  return snapshot;
}
