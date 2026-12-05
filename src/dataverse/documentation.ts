import type { DocumentationDefinition, ResolvedComponentRecordDoc } from './contracts.js';
import type { DocumentationResolver, ValidatedDocumentation } from './documentationTypes.js';
import { resolveAutomationDocumentation, validateAutomationDocumentation } from './automationDocumentation.js';
import { resolveMetadataDocumentation, validateMetadataDocumentation } from './metadataDocumentation.js';
import { resolveAppDocumentation, validateAppDocumentation } from './appDocumentation.js';
import { SafeExportError } from './errors.js';
import { object } from './transport.js';

const families: Record<string, string[]> = {
  workflow: ['workflow'], plugin: ['pluginassembly', 'plugintype', 'sdkmessageprocessingstep', 'sdkmessageprocessingstepimage'],
  webResource: ['webresource'], securityRole: ['role'], globalChoice: ['optionset'],
  environmentVariable: ['environmentvariabledefinition', 'environmentvariablevalue'], emailTemplate: ['template'],
  modelDrivenApp: ['appmodule'], powerPages: ['powerpagesite', 'powerpagecomponent', 'powerpagesitelanguage'],
};
function validateEnvelope(doc: DocumentationDefinition, record: ResolvedComponentRecordDoc): void {
  if (doc.schemaVersion !== 1 || !families[doc.kind]?.includes(record.componentTypeName)) throw new SafeExportError('Unsupported or mismatched documentation definition');
  const numericTypes: Partial<Record<DocumentationDefinition['kind'], number[]>> = { workflow: [29], plugin: [90,91,92,93], webResource: [61], securityRole: [20], globalChoice: [9], environmentVariable: [380,381], emailTemplate: [36], modelDrivenApp: [80] };
  if (numericTypes[doc.kind] && !numericTypes[doc.kind]!.includes(record.componentType)) throw new SafeExportError('Documentation component type mismatch');
  if (doc.publicationMode !== undefined && !['asIfPublished', 'published', 'notApplicable'].includes(doc.publicationMode)) throw new SafeExportError('Invalid documentation publication mode');
  object(doc.data);
}
export function validateDocumentation(doc: DocumentationDefinition, record: ResolvedComponentRecordDoc): ValidatedDocumentation {
  validateEnvelope(doc, record);
  let prepared: Pick<ValidatedDocumentation, 'flow' | 'script'> = {};
  if (['workflow', 'plugin', 'webResource'].includes(doc.kind)) prepared = validateAutomationDocumentation(doc, record);
  else if (['securityRole', 'globalChoice', 'environmentVariable', 'emailTemplate'].includes(doc.kind)) validateMetadataDocumentation(doc, record);
  else validateAppDocumentation(doc, record);
  return { definition: doc, componentType: record.componentType, objectId: record.objectId, ...prepared };
}
export const resolveDocumentation: DocumentationResolver = async (record, context) => {
  for (const resolver of [resolveAutomationDocumentation, resolveMetadataDocumentation, resolveAppDocumentation]) {
    const doc = await resolver(record, context);
    if (doc) { validateEnvelope(doc, record); return doc; }
  }
  return undefined;
};

export function validatedForMapping(
  record: ResolvedComponentRecordDoc,
  prepared: ValidatedDocumentation | undefined,
  validate: (doc: DocumentationDefinition, record: ResolvedComponentRecordDoc) => Pick<ValidatedDocumentation, 'flow' | 'script'>,
): ValidatedDocumentation {
  if (!record.documentation) throw new SafeExportError('Missing documentation definition');
  if (prepared && prepared.definition === record.documentation && prepared.componentType === record.componentType && prepared.objectId === record.objectId) return prepared;
  return { definition: record.documentation, componentType: record.componentType, objectId: record.objectId, ...validate(record.documentation, record) };
}
