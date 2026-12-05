import type { DocumentationDefinition, ResolvedComponentRecordDoc } from './contracts.js';
import type { DocumentationContext, DocumentationResolver } from './documentationTypes.js';
import { SafeExportError } from './errors.js';
import { metadataArray } from './metadataRepository.js';
import { guid, object, text, type JsonObject } from './transport.js';

export const METADATA_DOCUMENTATION_COLUMNS = {
  role: ['roleid', 'name', 'iscustomizable', 'isautoassigned', 'ismanaged'],
  template: ['templateid', 'title', 'description', 'templatetypecode', 'languagecode', 'iscustomizable', 'subject', 'body', 'subjectpresentationxml', 'presentationxml', 'subjectsafehtml', 'safehtml', 'ismanaged'],
  environmentvariabledefinition: ['environmentvariabledefinitionid', 'schemaname', 'displayname', 'description', 'type', 'defaultvalue', 'isrequired', 'secretstore', 'valueschema', 'ismanaged'],
  environmentvariablevalue: ['environmentvariablevalueid', '_environmentvariabledefinitionid_value', 'value', 'statecode', 'createdon', 'ismanaged'],
} as const;

export function metadataString(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string') throw new SafeExportError('Malformed documentation string');
  return value;
}
export function metadataLocalizedLabel(value: unknown): string {
  if (value == null) return '';
  const label = object(value);
  const labels = metadataArray(label.LocalizedLabels ?? []);
  for (const item of labels) { metadataNumber(item.LanguageCode); metadataString(item.Label); }
  const preferred = labels.find(item => item.LanguageCode === 1033) ?? labels[0];
  return metadataString(preferred?.Label ?? (label.UserLocalizedLabel == null ? '' : object(label.UserLocalizedLabel).Label));
}
export function metadataBoolean(value: unknown): boolean {
  if (typeof value !== 'boolean') throw new SafeExportError('Malformed documentation boolean');
  return value;
}
export function managedBoolean(value: unknown): boolean {
  return metadataBoolean(object(value).Value);
}
export function metadataNumber(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) throw new SafeExportError('Malformed documentation number');
  return value;
}
export function privilegeDepth(value: unknown): string {
  const levels = ['Basic', 'Local', 'Deep', 'Global'];
  if (typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 4) return levels[value];
  if (typeof value === 'string' && levels.includes(value)) return value;
  // RecordFilter cannot be represented by the existing four-level IR matrix.
  throw new SafeExportError('Unsupported privilege depth; cannot produce a truthful privilege matrix');
}
export function privilegeOperation(value: unknown): 'create' | 'read' | 'write' | 'delete' | 'assign' | 'share' | 'append' | 'appendTo' {
  const operations = ['create', 'read', 'write', 'delete', 'assign', 'share', 'append', 'appendTo'] as const;
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 8) return operations[value - 1];
  const index = operations.findIndex(operation => typeof value === 'string' && operation.toLowerCase() === value.toLowerCase());
  if (index >= 0) return operations[index];
  throw new SafeExportError('Unsupported entity privilege operation');
}
function identity(row: JsonObject, column: string, expected: string): void {
  if (guid(row[column]) !== guid(expected)) throw new SafeExportError('Documentation record identity mismatch');
}
function uniqueRows(rows: JsonObject[], column: string): void {
  const ids = rows.map(row => guid(row[column]));
  if (new Set(ids).size !== ids.length) throw new SafeExportError('Duplicate documentation record identity');
}

/** Validate raw definitions before capture and again at the offline trust boundary. */
export function validateMetadataDocumentation(doc: DocumentationDefinition, record: ResolvedComponentRecordDoc): void {
  const data = object(doc.data), definition = object(data.definition);
  if (doc.kind === 'securityRole') {
    identity(definition, 'roleid', record.objectId); text(definition.name);
    managedBoolean(definition.iscustomizable);
    if (![0, 1].includes(metadataNumber(definition.isautoassigned))) throw new SafeExportError('Malformed auto-assigned role flag');
    const privileges = metadataArray(data.privileges), grants = metadataArray(data.rolePrivileges), entities = metadataArray(data.entities);
    uniqueRows(privileges, 'privilegeid');
    const names = new Map(privileges.map(p => [guid(p.privilegeid), text(p.name)]));
    const bindings = new Map<string, string>();
    const entityNames = new Set<string>();
    for (const entity of entities) {
      const name = text(entity.LogicalName).toLowerCase();
      if (entityNames.has(name)) throw new SafeExportError('Duplicate privilege entity binding');
      entityNames.add(name);
      for (const privilege of metadataArray(entity.Privileges)) {
        const id = guid(privilege.PrivilegeId);
        if (bindings.has(id)) throw new SafeExportError('Ambiguous privilege entity binding');
        bindings.set(id, text(privilege.Name)); privilegeOperation(privilege.PrivilegeType);
      }
    }
    const grantKeys = new Set<string>();
    const grantedIds = new Set<string>();
    for (const grant of grants) {
      const id = guid(grant.PrivilegeId), depth = privilegeDepth(grant.Depth);
      if (!names.has(id)) throw new SafeExportError('Privilege definition missing from role association');
      if (grant.PrivilegeName != null && text(grant.PrivilegeName) !== names.get(id)) throw new SafeExportError('Privilege name mismatch');
      if (bindings.has(id) && bindings.get(id) !== names.get(id)) throw new SafeExportError('Entity privilege name mismatch');
      const key = `${id}:${depth}`;
      if (grantKeys.has(key) || [...grantKeys].some(k => k.startsWith(`${id}:`))) throw new SafeExportError('Ambiguous role privilege depth');
      grantKeys.add(key); grantedIds.add(id);
    }
    if (grantedIds.size !== names.size) throw new SafeExportError('Role association and privilege grants disagree');
  } else if (doc.kind === 'environmentVariable') {
    const id = guid(definition.environmentvariabledefinitionid);
    if (record.componentType === 380 || record.componentTypeName === 'environmentvariabledefinition') identity(definition, 'environmentvariabledefinitionid', record.objectId);
    text(definition.schemaname); metadataNumber(definition.type); metadataBoolean(definition.isrequired);
    if (definition.secretstore != null) metadataNumber(definition.secretstore);
    for (const key of ['displayname', 'description', 'defaultvalue', 'valueschema']) metadataString(definition[key]);
    const values = metadataArray(data.values); uniqueRows(values, 'environmentvariablevalueid');
    for (const value of values) {
      if (guid(value._environmentvariabledefinitionid_value) !== id) throw new SafeExportError('Environment value parent mismatch');
      metadataString(value.value); metadataNumber(value.statecode);
    }
    if (record.componentType === 381 || record.componentTypeName === 'environmentvariablevalue') {
      if (!values.some(value => guid(value.environmentvariablevalueid) === guid(record.objectId))) throw new SafeExportError('Environment value identity missing');
    }
    if (values.filter(v => v.statecode === 0).length > 1) throw new SafeExportError('Multiple active environment values; current value is ambiguous');
  } else if (doc.kind === 'emailTemplate') {
    identity(definition, 'templateid', record.objectId); text(definition.title); text(definition.templatetypecode);
    metadataNumber(definition.languagecode); managedBoolean(definition.iscustomizable);
    for (const key of ['description', 'subject', 'body', 'subjectpresentationxml', 'presentationxml', 'subjectsafehtml', 'safehtml']) metadataString(definition[key]);
    for (const keys of [['subject', 'subjectpresentationxml', 'subjectsafehtml'], ['body', 'presentationxml', 'safehtml']]) {
      if (!keys.some(key => Object.prototype.hasOwnProperty.call(definition, key))) throw new SafeExportError('Template source content missing');
    }
    if (definition.templatetypecode !== 'global') {
      const entity = object(data.targetEntityMetadata);
      if (text(entity.LogicalName) !== definition.templatetypecode) throw new SafeExportError('Template target entity mismatch');
      metadataNumber(entity.ObjectTypeCode);
    }
  } else if (doc.kind === 'globalChoice') {
    if (doc.publicationMode !== 'published' && doc.publicationMode !== 'asIfPublished') throw new SafeExportError('Global choice publication provenance missing');
    identity(definition, 'MetadataId', record.objectId); text(definition.Name);
    if (definition.IsGlobal !== true) throw new SafeExportError('Expected global choice definition');
    text(definition.OptionSetType);
    const options = definition.OptionSetType === 'Boolean'
      ? [object(definition.FalseOption), object(definition.TrueOption)] : metadataArray(definition.Options);
    metadataLocalizedLabel(definition.DisplayName); metadataLocalizedLabel(definition.Description);
    for (const option of options) {
      metadataLocalizedLabel(option.Label); metadataLocalizedLabel(option.Description); metadataString(option.ExternalValue);
      if (option.IsHidden != null) metadataBoolean(option.IsHidden);
    }
    const values = options.map(option => metadataNumber(option.Value));
    if (new Set(values).size !== values.length) throw new SafeExportError('Duplicate global choice option value');
  }
}

const entityMetadata = new WeakMap<DocumentationContext, Promise<JsonObject[]>>();
async function roleEntities(context: DocumentationContext): Promise<JsonObject[]> {
  let cached = entityMetadata.get(context);
  if (!cached) {
    cached = context.service.get("RetrieveAllEntities(EntityFilters=Microsoft.Dynamics.CRM.EntityFilters'Entity',RetrieveAsIfPublished=true)")
      .then(response => metadataArray(response.EntityMetadata));
    entityMetadata.set(context, cached);
  }
  return cached;
}
function definition(kind: DocumentationDefinition['kind'], data: JsonObject, record: ResolvedComponentRecordDoc): DocumentationDefinition {
  const result: DocumentationDefinition = { schemaVersion: 1, kind, data };
  validateMetadataDocumentation(result, record);
  return result;
}

/** Public GET APIs only. Never call RetrieveEnvironmentVariableValue or a secret-store API. */
export const resolveMetadataDocumentation: DocumentationResolver = async (record, context) => {
  const id = guid(record.objectId), { service, metadata } = context;
  if (record.componentType === 9) {
    // Learn: webapi/create-update-optionsets maps SDK RetrieveOptionSet/AllOptionSets
    // to GlobalOptionSetDefinitions GET, not functions. This endpoint does not offer
    // RetrieveAsIfPublished; mark its published-only provenance explicitly.
    const raw = await service.get(`GlobalOptionSetDefinitions(${id})`);
    const result: DocumentationDefinition = { schemaVersion: 1, kind: 'globalChoice', publicationMode: 'published', data: { definition: raw } };
    validateMetadataDocumentation(result, record);
    return result;
  }
  if (record.componentType === 20 || record.componentTypeName === 'role') {
    // Learn: reference/retrieveroleprivilegesrole (unbound function), role, privilege,
    // roleprivilege, securityprivilegemetadata and privilegedepth.
    const row = await service.get(`roles(${id})?$select=${METADATA_DOCUMENTATION_COLUMNS.role.join(',')}`);
    identity(row, 'roleid', id);
    const response = await service.get(`RetrieveRolePrivilegesRole(RoleId=${id})`);
    const privileges = await service.list(`roles(${id})/roleprivileges_association?$select=privilegeid,name,accessright`);
    return definition('securityRole', { definition: row, rolePrivileges: metadataArray(response.RolePrivileges), privileges, entities: await roleEntities(context) }, record);
  }
  if ([380, 381].includes(record.componentType) || ['environmentvariabledefinition', 'environmentvariablevalue'].includes(record.componentTypeName)) {
    // Learn: reference/environmentvariabledefinition and environmentvariablevalue.
    const isValue = record.componentType === 381 || record.componentTypeName === 'environmentvariablevalue';
    let definitionId = id;
    if (isValue) {
      const value = await service.get(`environmentvariablevalues(${id})?$select=${METADATA_DOCUMENTATION_COLUMNS.environmentvariablevalue.join(',')}`);
      identity(value, 'environmentvariablevalueid', id);
      definitionId = guid(value._environmentvariabledefinitionid_value);
    }
    const row = await service.get(`environmentvariabledefinitions(${definitionId})?$select=${METADATA_DOCUMENTATION_COLUMNS.environmentvariabledefinition.join(',')}`);
    identity(row, 'environmentvariabledefinitionid', definitionId);
    const values = await service.list(`environmentvariablevalues?$select=${METADATA_DOCUMENTATION_COLUMNS.environmentvariablevalue.join(',')}&$filter=_environmentvariabledefinitionid_value eq ${definitionId}`);
    return definition('environmentVariable', { definition: row, values }, record);
  }
  if (record.componentType === 36 || record.componentTypeName === 'template') {
    // Learn: reference/template; templatetypecode is a logical name, not an integer.
    const row = await service.get(`templates(${id})?$select=${METADATA_DOCUMENTATION_COLUMNS.template.join(',')}`);
    identity(row, 'templateid', id);
    const targetEntityMetadata = row.templatetypecode === 'global' ? undefined : await metadata.retrieveEntity(text(row.templatetypecode));
    return definition('emailTemplate', { definition: row, ...(targetEntityMetadata ? { targetEntityMetadata } : {}) }, record);
  }
  return undefined;
};
