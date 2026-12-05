import { validatedForMapping } from '../dataverse/documentation.js';
import { XMLValidator } from 'fast-xml-parser';
import type { SnapshotDocumentationAdapter } from './snapshotDocumentationTypes.js';
import { parseSecurityRoleContent } from './securityRoleParser.js';
import { parseGlobalChoiceContent } from './globalChoiceParser.js';
import { parseEnvironmentVariableContent } from './environmentVariableParser.js';
import { buildEmailTemplateContent, extractEmailTemplateText } from './emailTemplateParser.js';
import { validateMetadataDocumentation, managedBoolean, metadataString, privilegeDepth, privilegeOperation, metadataLocalizedLabel as localized } from '../dataverse/metadataDocumentation.js';
import { metadataArray } from '../dataverse/metadataRepository.js';
import { object, guid, text } from '../dataverse/transport.js';
import { SafeExportError } from '../dataverse/errors.js';

export const parseMetadataDocumentation: SnapshotDocumentationAdapter = (record, config, tables, validated) => {
  const doc = record.documentation;
  if (!doc || !['securityRole', 'globalChoice', 'environmentVariable', 'emailTemplate'].includes(doc.kind)) return undefined;
  const enabled = doc.kind === 'securityRole' ? config.components.securityRoles
    : doc.kind === 'globalChoice' ? config.components.globalChoices
    : doc.kind === 'environmentVariable' ? config.components.environmentVariables.enabled
    : config.components.emailTemplates;
  if (!enabled) return {};
  if (doc.schemaVersion !== 1) throw new SafeExportError('Unsupported metadata documentation schema');
  validatedForMapping(record, validated, (doc, record) => { validateMetadataDocumentation(doc, record); return {}; });
  const data = object(doc.data), raw = object(data.definition);
  if (doc.kind === 'securityRole') {
    const bindings = new Map(metadataArray(data.entities).flatMap(entity => metadataArray(entity.Privileges).map(privilege =>
      [guid(privilege.PrivilegeId), { entity, privilege }] as const)));
    const names = new Map(metadataArray(data.privileges).map(p => [guid(p.privilegeid), text(p.name)]));
    const privileges = metadataArray(data.rolePrivileges).flatMap(grant => {
      const id = guid(grant.PrivilegeId), binding = bindings.get(id);
      if (!binding) return []; // Non-table privileges remain in the raw definition.
      const logicalName = text(binding.entity.LogicalName);
      return [{ name: names.get(id)!, operation: privilegeOperation(binding.privilege.PrivilegeType), level: privilegeDepth(grant.Depth), entityLogicalName: logicalName,
        entityName: tables.find(t => t.logicalName === logicalName)?.displayName || localized(binding.entity.DisplayName) || logicalName }];
    });
    return { securityRoles: [parseSecurityRoleContent({ id: guid(raw.roleid), name: text(raw.name),
      isCustomizable: managedBoolean(raw.iscustomizable), isAutoAssigned: raw.isautoassigned === 1, privileges })] };
  }
  if (doc.kind === 'environmentVariable') {
    const settings = config.components.environmentVariables;
    const secret = raw.type === 100000005;
    // The public IR has no Secret enum member. Identify the reference explicitly,
    // retaining the raw type/store/schema without pretending to resolve its value.
    const secretInfo = secret ? `Secret reference (not resolved); secret store: ${raw.secretstore === 0 ? 'Azure Key Vault' : raw.secretstore === 1 ? 'Microsoft Dataverse' : 'unspecified'}.` : '';
    const current = metadataArray(data.values).find(value => value.statecode === 0);
    return { environmentVariables: [parseEnvironmentVariableContent({ schemaName: text(raw.schemaname),
      displayName: metadataString(raw.displayname) || text(raw.schemaname),
      description: [metadataString(raw.description), secretInfo].filter(Boolean).join('\n'),
      type: raw.type as number, defaultValue: settings.showDefaultValue ? metadataString(raw.defaultvalue) : '',
      currentValue: settings.showCurrentValue && current ? metadataString(current.value) : undefined,
      isRequired: raw.isrequired as boolean, secretStore: (raw.secretstore as number | null) ?? 0 })] };
  }
  if (doc.kind === 'emailTemplate') {
    if (!managedBoolean(raw.iscustomizable)) return { emailTemplates: [] };
    const subjectSource = metadataString(raw.subjectpresentationxml) || metadataString(raw.subject) || metadataString(raw.subjectsafehtml);
    const bodySource = metadataString(raw.presentationxml) || metadataString(raw.body) || metadataString(raw.safehtml);
    for (const source of [subjectSource, bodySource]) {
      if (/<xsl:/i.test(source) && XMLValidator.validate(source) !== true) throw new SafeExportError('Malformed template XSL source');
    }
    const subject = extractEmailTemplateText(subjectSource);
    const body = extractEmailTemplateText(bodySource);
    const target = raw.templatetypecode === 'global' ? undefined : object(data.targetEntityMetadata);
    return { emailTemplates: [buildEmailTemplateContent({ id: guid(raw.templateid), title: text(raw.title),
      description: metadataString(raw.description), templateTypeCode: target ? target.ObjectTypeCode as number : 0,
      targetEntity: target ? localized(target.DisplayName) || text(target.LogicalName) : 'Global',
      languageCode: raw.languagecode as number, isCustomizable: true,
      subject: subject.text, body: body.text, dynamicFields: [...subject.dynamicFields, ...body.dynamicFields] })] };
  }
  const options = raw.OptionSetType === 'Boolean' ? [object(raw.FalseOption), object(raw.TrueOption)] : metadataArray(raw.Options);
  return { globalChoices: [parseGlobalChoiceContent({ schemaName: text(raw.Name), displayName: localized(raw.DisplayName) || text(raw.Name),
    description: localized(raw.Description), optionSetType: text(raw.OptionSetType), isGlobal: true,
    options: options.map(option => ({ value: option.Value as number, label: localized(option.Label),
      description: localized(option.Description), isHidden: option.IsHidden === true, externalValue: metadataString(option.ExternalValue) })) })] };
};
