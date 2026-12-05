import type { DocumentationDefinition, ResolvedComponentRecordDoc } from './contracts.js';
import type { DocumentationResolver, DocumentationContext } from './documentationTypes.js';
import { SafeExportError } from './errors.js';
import { metadataArray } from './metadataRepository.js';
import { guid, object, text, type JsonObject } from './transport.js';
import { identity, rawRecord, uniqueRows } from './documentationValidation.js';

export const APP_DOCUMENTATION_COLUMNS = {
  powerpagesite: ['content', 'datamodelversion', 'ismanaged'],
  powerpagecomponent: ['content', 'powerpagecomponenttype', '_powerpagesiteid_value', '_powerpagesitelanguageid_value', 'ismanaged'],
  powerpagesitelanguage: ['displayname', 'languagecode', 'lcid', '_powerpagesiteid_value'],
};
const SITE_COLUMNS = 'powerpagesiteid,name,content,datamodelversion';
const COMPONENT_COLUMNS = 'powerpagecomponentid,name,content,powerpagecomponenttype,_powerpagesiteid_value,_powerpagesitelanguageid_value';
const LANGUAGE_COLUMNS = 'powerpagesitelanguageid,name,displayname,languagecode,lcid,_powerpagesiteid_value';
export function portalContent(raw: unknown): JsonObject {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'object') return object(raw);
  const value = text(raw);
  try { return object(JSON.parse(value)); } catch {
    const decoded = value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
    try { return object(JSON.parse(decoded)); } catch { throw new SafeExportError('Malformed Power Pages content JSON'); }
  }
}
export function portalGuid(value: unknown): string {
  const raw = text(value);
  return guid(/^\{[^{}]+\}$/.test(raw) ? raw.slice(1, -1) : raw);
}
export function portalViewIds(components: JsonObject[]): string[] {
  const ids = new Set<string>();
  for (const component of components.filter(c => c.powerpagecomponenttype === 17)) {
    const content = portalContent(component.content);
    if (content.view) ids.add(portalGuid(content.view));
    if (content.views) {
      let views: JsonObject;
      try { views = typeof content.views === 'string' ? object(JSON.parse(content.views)) : object(content.views); }
      catch { throw new SafeExportError('Malformed Power Pages list views JSON'); }
      for (const view of metadataArray(views.Views)) ids.add(portalGuid(view.ViewId));
    }
  }
  return [...ids];
}
export function validateAppDocumentation(doc: DocumentationDefinition, record: ResolvedComponentRecordDoc): void {
  const data = object(doc.data), raw = object(data.definition);
  if (doc.kind === 'modelDrivenApp') {
    identity(raw, 'appmoduleid', record.objectId); text(raw.uniquename); identity(raw, 'appmoduleidunique');
    if (!Number.isInteger(raw.formfactor) || !Number.isInteger(raw.statecode)) throw new SafeExportError('Malformed app metadata');
    const entities = metadataArray(data.entities), roles = metadataArray(data.roles), components = metadataArray(data.components);
    uniqueRows(entities, 'MetadataId'); uniqueRows(roles, 'roleid'); uniqueRows(components, 'appmodulecomponentid');
    const entityIds = new Set(entities.map(e => guid(e.MetadataId)));
    const referencedIds = new Set<string>();
    for (const component of components) {
      identity(component, '_appmoduleidunique_value', guid(raw.appmoduleidunique));
      if (!Number.isInteger(component.componenttype)) throw new SafeExportError('Malformed app component type');
      const id = guid(component.objectid);
      if (component.componenttype === 1) { if (!entityIds.has(id)) throw new SafeExportError('App table metadata missing'); referencedIds.add(id); }
    }
    if (referencedIds.size !== entityIds.size) throw new SafeExportError('Unexpected app table metadata');
    for (const entity of entities) { text(entity.LogicalName); text(entity.SchemaName); if (typeof entity.IsCustomEntity !== 'boolean') throw new SafeExportError('Missing app table classification'); }
    const settingNames = new Set<string>();
    for (const entry of metadataArray(data.settings)) {
      const setting = object(entry.definition), value = object(entry.value), name = text(setting.uniquename);
      if (settingNames.has(name)) throw new SafeExportError('Ambiguous app setting value'); settingNames.add(name);
      if (value.value != null && typeof value.value !== 'string') throw new SafeExportError('Malformed app setting value');
      const parent = text(entry.parentAttribute), parentKey = text(entry.parentKey);
      if (!/^[a-z][a-z0-9_]*$/i.test(parent) || !['appmoduleid', 'appmoduleidunique'].includes(parentKey)) throw new SafeExportError('Invalid app setting ownership metadata');
      identity(value, `_${parent}_value`, guid(raw[parentKey]));
    }
  } else if (doc.kind === 'powerPages') {
    const siteId = identity(raw, 'powerpagesiteid'); text(raw.name); portalContent(raw.content);
    const components = metadataArray(data.components), languages = metadataArray(data.languages), views = metadataArray(data.views), attachments = metadataArray(data.attachments);
    uniqueRows(components, 'powerpagecomponentid'); uniqueRows(languages, 'powerpagesitelanguageid'); uniqueRows(views, 'savedqueryid'); uniqueRows(attachments, 'fileattachmentid');
    const languageIds = new Set(languages.map(l => guid(l.powerpagesitelanguageid)));
    for (const language of languages) identity(language, '_powerpagesiteid_value', siteId);
    for (const component of components) {
      identity(component, '_powerpagesiteid_value', siteId);
      if (!Number.isInteger(component.powerpagecomponenttype)) throw new SafeExportError('Malformed Power Pages component type');
      if (component._powerpagesitelanguageid_value != null && !languageIds.has(guid(component._powerpagesitelanguageid_value))) throw new SafeExportError('Power Pages component language missing');
      portalContent(component.content);
    }
    const componentIds = new Set(components.map(c => guid(c.powerpagecomponentid)));
    for (const attachment of attachments) if (!componentIds.has(guid(attachment._objectid_value))) throw new SafeExportError('Unexpected Power Pages attachment parent');
    const viewIds = new Set(views.map(v => guid(v.savedqueryid)));
    for (const id of portalViewIds(components)) if (!viewIds.has(id)) throw new SafeExportError('Missing Power Pages list view');
    const selected = record.componentTypeName === 'powerpagesite' ? siteId === guid(record.objectId)
      : record.componentTypeName === 'powerpagesitelanguage' ? languageIds.has(guid(record.objectId)) : componentIds.has(guid(record.objectId));
    if (!selected) throw new SafeExportError('Power Pages dataset does not contain indexed component');
  }
}
async function appSettings(context: DocumentationContext, app: JsonObject): Promise<JsonObject[]> {
  // Discover table sets and both lookup attributes from public metadata rather than
  // relying on undocumented appsetting API paths or assuming appmoduleid ownership.
  const meta = await context.metadata.retrieveEntity('appsetting');
  const relationships = metadataArray(meta.ManyToOneRelationships);
  const parent = relationships.find(r => r.ReferencedEntity === 'appmodule');
  const definition = relationships.find(r => r.ReferencedEntity === 'settingdefinition');
  if (!parent || !definition) throw new SafeExportError('App-setting relationship metadata unavailable');
  const attributes = metadataArray(meta.Attributes);
  if (!attributes.some(a => a.LogicalName === 'value')) throw new SafeExportError('App-setting value metadata unavailable');
  const parentColumn = `_${text(parent.ReferencingAttribute)}_value`, definitionColumn = `_${text(definition.ReferencingAttribute)}_value`;
  const rows = await context.service.list(`${text(meta.EntitySetName)}?$select=${text(meta.PrimaryIdAttribute)},value,${definitionColumn},${parentColumn}&$filter=${parentColumn} eq ${guid(app[text(parent.ReferencedAttribute)])}`);
  if (!rows.length) return [];
  const definitionMeta = await context.metadata.retrieveEntity('settingdefinition');
  if (!metadataArray(definitionMeta.Attributes).some(a => a.LogicalName === 'uniquename')) throw new SafeExportError('Setting-definition name metadata unavailable');
  const settings: JsonObject[] = [];
  for (const row of rows) {
    const id = guid(row[definitionColumn]);
    const setting = await context.service.get(`${text(definitionMeta.EntitySetName)}(${id})?$select=${text(definitionMeta.PrimaryIdAttribute)},uniquename`);
    identity(setting, text(definitionMeta.PrimaryIdAttribute), id);
    settings.push({ definition: setting, value: row, parentAttribute: parent.ReferencingAttribute, parentKey: parent.ReferencedAttribute });
  }
  return settings;
}

export const resolveAppDocumentation: DocumentationResolver = async (record, context) => {
  const raw = rawRecord(record), id = guid(record.objectId);
  let doc: DocumentationDefinition;
  if (record.componentType === 80) {
    const appId = guid(raw.appmoduleidunique);
    const components = await context.service.list(`appmodulecomponents?$select=appmodulecomponentid,componenttype,objectid,_appmoduleidunique_value&$filter=_appmoduleidunique_value eq ${appId}`);
    const entities: JsonObject[] = [];
    for (const component of components) {
      identity(component, '_appmoduleidunique_value', appId);
      if (component.componenttype !== 1) continue;
      const metadataId = guid(component.objectid), entity = await context.metadata.retrieveEntity(metadataId);
      identity(entity, 'MetadataId', metadataId); entities.push(entity);
    }
    doc = { schemaVersion: 1, kind: 'modelDrivenApp', data: { definition: raw, components, entities: [...new Map(entities.map(e => [guid(e.MetadataId), e])).values()],
      roles: await context.service.list(`appmodules(${id})/appmoduleroles_association?$select=roleid,name`), settings: await appSettings(context, raw) } };
  } else if (Object.keys(APP_DOCUMENTATION_COLUMNS).includes(record.componentTypeName)) {
    const siteId = record.componentTypeName === 'powerpagesite' ? id : guid(raw._powerpagesiteid_value);
    const site = record.componentTypeName === 'powerpagesite' ? raw : await context.service.get(`powerpagesites(${siteId})?$select=${SITE_COLUMNS}`);
    identity(site, 'powerpagesiteid', siteId);
    const components = record.componentTypeName === 'powerpagecomponent' ? [raw] : record.componentTypeName === 'powerpagesite'
      ? await context.service.list(`powerpagecomponents?$select=${COMPONENT_COLUMNS}&$filter=_powerpagesiteid_value eq ${siteId}`) : [];
    const languages = await context.service.list(`powerpagesitelanguages?$select=${LANGUAGE_COLUMNS}&$filter=_powerpagesiteid_value eq ${siteId}`);
    const views: JsonObject[] = [], attachments: JsonObject[] = [];
    for (const viewId of portalViewIds(components)) {
      const view = await context.service.get(`savedqueries(${viewId})?$select=savedqueryid,name`);
      identity(view, 'savedqueryid', viewId); views.push(view);
    }
    for (const component of components.filter(c => c.powerpagecomponenttype === 3)) attachments.push(...await context.service.list(`fileattachments?$select=fileattachmentid,mimetype,regardingfieldname,_objectid_value&$filter=_objectid_value eq ${guid(component.powerpagecomponentid)}`));
    doc = { schemaVersion: 1, kind: 'powerPages', data: { definition: site, components, languages, views, attachments } };
  } else return undefined;
  validateAppDocumentation(doc, record);
  return doc;
};
