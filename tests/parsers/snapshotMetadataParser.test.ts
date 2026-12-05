import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseMetadataDocumentation } from '../../src/parsers/snapshotMetadataParser.js';
import { parseSecurityRoleContent, parseSecurityRoles } from '../../src/parsers/securityRoleParser.js';
import { parseEnvironmentVariableContent, parseEnvironmentVariables } from '../../src/parsers/environmentVariableParser.js';
import { parseGlobalChoices } from '../../src/parsers/globalChoiceParser.js';
import { parseEmailTemplates, extractEmailTemplateText } from '../../src/parsers/emailTemplateParser.js';
import { CONFIG_DEFAULTS } from '../../src/config/loader.js';
import type { DocumentationDefinition, ResolvedComponentRecordDoc } from '../../src/dataverse/contracts.js';
const id = 'aaaaaaaa-0000-4000-8000-000000000001';
const privilegeId = 'aaaaaaaa-0000-4000-8000-000000000002';
const valueId = 'aaaaaaaa-0000-4000-8000-000000000003';
const label = (value: string) => ({ LocalizedLabels: [{ LanguageCode: 1033, Label: value }] });
const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'solutions', 'ContosoDemo');
const config = () => ({ ...CONFIG_DEFAULTS, components: { ...CONFIG_DEFAULTS.components, securityRoles: true, globalChoices: true,
  emailTemplates: true, environmentVariables: { enabled: true, showDefaultValue: true, showCurrentValue: true } } });
function record(kind: DocumentationDefinition['kind'], data: Record<string, unknown>, componentType = 20): ResolvedComponentRecordDoc {
  return { componentType, componentTypeName: '', objectId: id, name: 'Fictional', isManaged: false, attributes: {}, resolutionStatus: 'resolved', documentation: { schemaVersion: 1, kind, data } };
}
const roleData = { definition: { roleid: id, name: 'Fictional Reader', iscustomizable: { Value: true }, isautoassigned: 1 },
  rolePrivileges: [{ PrivilegeId: privilegeId, Depth: 'Basic' }], privileges: [{ privilegeid: privilegeId, name: 'prvReadAccount' }],
  entities: [{ LogicalName: 'account', DisplayName: label('Account'), Privileges: [{ PrivilegeId: privilegeId, Name: 'prvReadAccount', PrivilegeType: 'Read' }] }] };
const envData = { definition: { environmentvariabledefinitionid: id, schemaname: 'fictional_endpoint', displayname: 'Endpoint',
  description: 'An endpoint', type: 100000000, isrequired: true, secretstore: 0, defaultvalue: 'https://example.invalid' },
  values: [{ environmentvariablevalueid: valueId, _environmentvariabledefinitionid_value: id, statecode: 0, value: 'https://current.invalid' }] };

describe('snapshot metadata adapters', () => {
  it('adapts several families with full standard-table role matrix and explicit denied rights', () => {
    const c = config();
    const role = parseMetadataDocumentation(record('securityRole', roleData), c, [])!.securityRoles![0];
    expect(role.privileges).toEqual([{ entityLogicalName: 'account', entityName: 'Account', read: 'Basic', create: 'None', write: 'None', delete: 'None', append: 'None', appendTo: 'None', assign: 'None', share: 'None' }]);
    const env = parseMetadataDocumentation(record('environmentVariable', envData, 380), c, [])!.environmentVariables![0];
    expect(env).toEqual(parseEnvironmentVariableContent({ schemaName: 'fictional_endpoint', displayName: 'Endpoint', description: 'An endpoint', type: 100000000,
      defaultValue: 'https://example.invalid', currentValue: 'https://current.invalid', isRequired: true, secretStore: 0 }));
    const choice = record('globalChoice', { definition: { MetadataId: id, Name: 'fictional_choice', IsGlobal: true,
      OptionSetType: 'Picklist', DisplayName: label('Choice'), Description: label('Description'),
      Options: [{ Value: 10, Label: label('First'), Description: label('One'), IsHidden: true, ExternalValue: 'external' }] } }, 9);
    choice.documentation!.publicationMode = 'published';
    expect(parseMetadataDocumentation(choice, c, [])!.globalChoices![0]).toMatchObject({ displayName: 'Choice', options: [{ value: 10, label: 'First', description: 'One', isHidden: true, externalValue: 'external' }] });
  });

  it('matches synthetic XML choices and environment variables using raw definitions', () => {
    const xml = parseGlobalChoices(fixture).find(choice => choice.schemaName === 'contoso_ServiceTier')!;
    const row = record('globalChoice', { definition: { MetadataId: id, Name: xml.schemaName, OptionSetType: 'Picklist', IsGlobal: true,
      DisplayName: label(xml.displayName), Description: label(xml.description), Options: xml.options.map(option => ({ Value: option.value,
        Label: label(option.label), Description: label(option.description), IsHidden: option.isHidden, ExternalValue: option.externalValue })) } }, 9);
    row.documentation!.publicationMode = 'asIfPublished';
    expect(parseMetadataDocumentation(row, config(), [])!.globalChoices![0]).toEqual(xml);
    const env = parseEnvironmentVariables(fixture).find(variable => variable.type === 'String')!;
    const raw = record('environmentVariable', { definition: { environmentvariabledefinitionid: id, schemaname: env.schemaName,
      displayname: env.displayName, description: env.description, type: 100000000, isrequired: env.isRequired,
      secretstore: env.secretStore, defaultvalue: env.defaultValue }, values: env.currentValue ? [{ environmentvariablevalueid: valueId,
        _environmentvariabledefinitionid_value: id, statecode: 0, value: env.currentValue }] : [] }, 380);
    expect(parseMetadataDocumentation(raw, config(), [])!.environmentVariables![0]).toEqual(env);
  });

  it('adapts boolean choices, checks localization and validates option metadata', () => {
    const option = (value: number, text: string) => ({ Value: value, Label: label(text) });
    const data = { definition: { MetadataId: id, Name: 'fictional_boolean', IsGlobal: true, OptionSetType: 'Boolean',
      FalseOption: option(0, 'No'), TrueOption: option(1, 'Yes') } };
    const row = record('globalChoice', data, 9); row.documentation!.publicationMode = 'published';
    expect(parseMetadataDocumentation(row, config(), [])!.globalChoices![0]).toMatchObject({ optionSetType: 'bool', options: [{ value: 0, label: 'No' }, { value: 1, label: 'Yes' }] });
    row.documentation!.data = { definition: { ...data.definition, TrueOption: { ...option(1, 'Yes'), IsHidden: 'true' } } };
    expect(() => parseMetadataDocumentation(row, config(), [])).toThrow('boolean');
  });

  it('adapts a value-only component and rejects missing or unrelated value identity', () => {
    const row = record('environmentVariable', envData, 381); row.objectId = valueId;
    expect(parseMetadataDocumentation(row, config(), [])!.environmentVariables![0].currentValue).toBe('https://current.invalid');
    row.objectId = privilegeId;
    expect(() => parseMetadataDocumentation(row, config(), [])).toThrow('identity');
    const bad = record('environmentVariable', { ...envData, values: [{ ...envData.values[0], _environmentvariabledefinitionid_value: privilegeId }] }, 380);
    expect(() => parseMetadataDocumentation(bad, config(), [])).toThrow('parent');
  });

  it('uses metadata privilege types, retains miscellaneous privileges raw and rejects invalid operations', () => {
    const data = { ...roleData, rolePrivileges: [{ PrivilegeId: privilegeId, Depth: 2 }, { PrivilegeId: valueId, Depth: 3 }],
      privileges: [{ privilegeid: privilegeId, name: 'SpecialBoundPrivilege' }, { privilegeid: valueId, name: 'prvReadMiscellaneous' }],
      entities: [{ LogicalName: 'account', DisplayName: label('Account'), Privileges: [{ PrivilegeId: privilegeId, Name: 'SpecialBoundPrivilege', PrivilegeType: 2 }] }] };
    expect(parseMetadataDocumentation(record('securityRole', data), config(), [])!.securityRoles![0].privileges[0].read).toBe('Deep');
    expect(() => parseMetadataDocumentation(record('securityRole', { ...data, entities: [{ ...data.entities[0],
      Privileges: [{ ...data.entities[0].Privileges[0], PrivilegeType: 999 }] }] }), config(), [])).toThrow('operation');
  });

  it('preserves XML security privilege mapping via the extracted content helper', () => {
    const xml = parseSecurityRoles(fixture, 'contoso').find(r => r.name === 'Contoso Widget Reader')!;
    const content = parseSecurityRoleContent({ id: xml.id, name: xml.name, isCustomizable: xml.isCustomizable, isAutoAssigned: xml.isAutoAssigned,
      privileges: [{ name: 'prvReadcontoso_Widget', level: 'Basic' }] }, 'contoso');
    expect(content).toEqual(xml);
  });

  it('adapts the same synthetic XSL body and placeholders as XML parsing, with real logical-name target codes', () => {
    const xml = parseEmailTemplates(fixture).find(t => t.title === 'Order Shipped')!;
    const root = path.join(fixture, 'Templates', 'EmailDocuments', String(xml.languageCode), `{${xml.id}}`);
    const subject = fs.readFileSync(path.join(root, 'subject.xsl'), 'utf8');
    const body = fs.readFileSync(path.join(root, 'body.xsl'), 'utf8');
    const row = record('emailTemplate', { definition: { templateid: id, title: xml.title, description: xml.description,
      languagecode: xml.languageCode, templatetypecode: 'salesorder', iscustomizable: { Value: true }, subjectpresentationxml: subject, presentationxml: body },
      targetEntityMetadata: { LogicalName: 'salesorder', ObjectTypeCode: 1088, DisplayName: label('Order') } }, 36);
    expect(parseMetadataDocumentation(row, config(), [])!.emailTemplates![0]).toEqual({ ...xml, id, templateTypeCode: 1088 });
    expect(extractEmailTemplateText('<p>Hello &amp; welcome</p><p>Next</p>').text).toBe('Hello & welcome\n\nNext');
    expect(extractEmailTemplateText('Plain message').text).toBe('Plain message');
  });

  it('honors both environment value visibility toggles and identifies Secret references without resolving them', () => {
    const c = config(); c.components.environmentVariables.showCurrentValue = false; c.components.environmentVariables.showDefaultValue = false;
    const row = record('environmentVariable', { ...envData, definition: { ...envData.definition, type: 100000005 } }, 380);
    const env = parseMetadataDocumentation(row, c, [])!.environmentVariables![0];
    expect(env).toMatchObject({ type: 'Unknown', defaultValue: '', currentValue: undefined });
    expect(env.description).toContain('Secret reference (not resolved); secret store: Azure Key Vault');
    expect(row.documentation!.data).toEqual({ ...envData, definition: { ...envData.definition, type: 100000005 } });
  });

  it('returns inventory-only for legacy/unsupported rows and empty collections for disabled families', () => {
    const row = record('securityRole', roleData); delete row.documentation;
    expect(parseMetadataDocumentation(row, config(), [])).toBeUndefined();
    expect(parseMetadataDocumentation(record('workflow', {}), config(), [])).toBeUndefined();
    const c = config(); c.components.securityRoles = false; c.components.globalChoices = false; c.components.emailTemplates = false; c.components.environmentVariables.enabled = false;
    for (const kind of ['securityRole', 'globalChoice', 'emailTemplate', 'environmentVariable'] as const) {
      expect(parseMetadataDocumentation(record(kind, {}), c, [])).toEqual({});
    }
  });

  it('rejects malformed complete definitions and ambiguous values rather than emitting fabricated empty docs', () => {
    expect(() => parseMetadataDocumentation(record('securityRole', { ...roleData, rolePrivileges: undefined }), config(), [])).toThrow('collection');
    expect(() => parseMetadataDocumentation(record('globalChoice', { definition: {} }, 9), config(), [])).toThrow('provenance');
    expect(() => parseMetadataDocumentation(record('environmentVariable', { ...envData, values: [...envData.values,
      { ...envData.values[0], environmentvariablevalueid: privilegeId }] }, 380), config(), [])).toThrow('ambiguous');
    expect(() => parseMetadataDocumentation(record('emailTemplate', { definition: { templateid: id, title: 'Fictional' } }, 36), config(), [])).toThrow();
    const malformedXsl = record('emailTemplate', { definition: { templateid: id, title: 'Fictional', languagecode: 1033, templatetypecode: 'global',
      iscustomizable: { Value: true }, subject: '', body: '<xsl:stylesheet><broken>' } }, 36);
    expect(() => parseMetadataDocumentation(malformedXsl, config(), [])).toThrow('XSL');
  });
});
