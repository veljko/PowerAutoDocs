import { validatedForMapping } from '../dataverse/documentation.js';
import type { SnapshotDocumentationAdapter } from './snapshotDocumentationTypes.js';
import { parseModelDrivenAppContent } from './modelDrivenAppParser.js';
import { parsePowerPagesRecords } from './powerPagesParser.js';
import { validateAppDocumentation, portalContent, portalGuid } from '../dataverse/appDocumentation.js';
import { metadataArray } from '../dataverse/metadataRepository.js';
import { guid, object, text } from '../dataverse/transport.js';

function normalizeContent(value: unknown): Record<string, unknown> {
  const content = portalContent(value);
  return Object.fromEntries(Object.entries(content).map(([key, value]) => [key,
    /id$|^defaultlanguage$|_webrole$/.test(key) ? Array.isArray(value) ? value.map(v => portalGuid(v)) : value ? portalGuid(value) : value : value]));
}
export const parseAppDocumentation: SnapshotDocumentationAdapter = (record, config, _tables, validated) => {
  const doc = record.documentation;
  if (!doc || !['modelDrivenApp', 'powerPages'].includes(doc.kind)) return undefined;
  if (!(doc.kind === 'modelDrivenApp' ? config.components.modelDrivenApps : config.components.powerPages)) return {};
  validatedForMapping(record, validated, (doc, record) => { validateAppDocumentation(doc, record); return {}; });
  const data = object(doc.data), raw = object(data.definition);
  if (doc.kind === 'modelDrivenApp') {
    const entities = metadataArray(data.entities);
    const model = parseModelDrivenAppContent({ UniqueName: raw.uniquename,
      LocalizedNames: { LocalizedName: [{ '@_languagecode': 1033, '@_description': raw.name }] },
      Descriptions: { Description: [{ '@_languagecode': 1033, '@_description': raw.description }] },
      statecode: raw.statecode, FormFactor: raw.formfactor,
      AppModuleRoleMaps: { Role: metadataArray(data.roles) },
      appsettings: { appsetting: metadataArray(data.settings).map(s => ({ '@_settingdefinitionid.uniquename': object(s.definition).uniquename, value: object(s.value).value })) },
    });
    model.customEntities = entities.filter(e => e.IsCustomEntity === true).map(e => text(e.SchemaName)).sort();
    model.standardEntities = entities.filter(e => e.IsCustomEntity === false).map(e => text(e.SchemaName)).sort();
    return { modelDrivenApps: [model] };
  }
  const attachments = metadataArray(data.attachments).filter(a => a.regardingfieldname === 'filecontent' && a.mimetype);
  const mimeTypes = new Map(attachments.map(a => [guid(a._objectid_value), text(a.mimetype)]));
  const components = metadataArray(data.components).map(c => ({ ...c, powerpagecomponentid: guid(c.powerpagecomponentid), content: normalizeContent(c.content),
    _powerpagesitelanguageid_value: c._powerpagesitelanguageid_value == null ? null : guid(c._powerpagesitelanguageid_value) }));
  const languages = metadataArray(data.languages).map(l => ({ ...l, powerpagesitelanguageid: guid(l.powerpagesitelanguageid) }));
  return { powerPages: [parsePowerPagesRecords({ ...raw, powerpagesiteid: guid(raw.powerpagesiteid), content: normalizeContent(raw.content) }, languages, components,
    new Map(metadataArray(data.views).map(v => [guid(v.savedqueryid), text(v.name)])), mimeTypes)] };
};
