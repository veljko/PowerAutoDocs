import { validateAutomationDocumentation } from '../dataverse/automationDocumentation.js';
import { validatedForMapping } from '../dataverse/documentation.js';
import type { SnapshotDocumentationAdapter } from './snapshotDocumentationTypes.js';
import { parseFlowContent } from './flowParser.js';
import { parseClassicWorkflowSteps } from './classicWorkflowParser.js';
import { parseBusinessRuleConditions } from './businessRuleParser.js';
import { parsePluginStepContent } from './pluginParser.js';
import { parseWebResourceScript, parseDependencyXml } from './webResourceParser.js';
import { WEB_RESOURCE_TYPE_MAP } from '../ir/index.js';
import { metadataString } from '../dataverse/metadataDocumentation.js';
import { metadataArray } from '../dataverse/metadataRepository.js';
import { guid, object, text } from '../dataverse/transport.js';

export const parseAutomationDocumentation: SnapshotDocumentationAdapter = (record, config, _tables, validated) => {
  const doc = record.documentation;
  if (!doc || !['workflow', 'plugin', 'webResource'].includes(doc.kind)) return undefined;
  const data = object(doc.data), raw = object(data.definition);
  const enabled = doc.kind === 'plugin' ? config.components.plugins : doc.kind === 'webResource' ? config.components.webResources
    : raw.category === 5 ? config.components.flows : raw.category === 2 ? true : config.components.classicWorkflows;
  if (!enabled) return {};
  const prepared = validatedForMapping(record, validated, validateAutomationDocumentation);
  if (doc.kind === 'workflow') {
    const meta = { id: guid(raw.workflowid), name: text(raw.name) };
    if (raw.category === 5) return { flows: [parseFlowContent({ ...meta, isActive: raw.statecode === 1 }, prepared.flow!)] };
    const base = { ...meta, entity: metadataString(raw.primaryentity), status: raw.statecode === 1 ? 'active' as const : 'inactive' as const };
    if (raw.category === 2) return { businessRules: [{ ...base, scope: raw.processtriggerscope === 1 ? 'specificForm' : raw.processtriggerscope === 2 ? 'allForms' : 'entity', conditions: parseBusinessRuleConditions(text(raw.xaml)) }] };
    const updateFields = metadataString(raw.triggeronupdateattributelist).split(',').map(f => f.trim()).filter(Boolean);
    return { classicWorkflows: [{ ...base, category: raw.category === 3 ? 'action' : 'workflow', mode: raw.mode === 0 ? 'realtime' : 'background',
      scope: raw.scope === 1 ? 'user' : raw.scope === 2 ? 'businessunit' : 'organization', runAs: raw.runas === 0 ? 'owner' : 'callinguser',
      triggers: { onCreate: raw.triggeroncreate === true, onDelete: raw.triggerondelete === true, onDemand: raw.ondemand === true, onUpdate: updateFields.length > 0 || raw.updatestage != null, updateFields },
      steps: parseClassicWorkflowSteps(text(raw.xaml)) }] };
  }
  if (doc.kind === 'webResource') {
    return { webResources: [{ id: guid(raw.webresourceid), name: text(raw.name), displayName: metadataString(raw.displayname) || text(raw.name),
      resourceType: WEB_RESOURCE_TYPE_MAP[raw.webresourcetype as number] ?? 'Unknown',       introducedVersion: metadataString(raw.introducedversion),
            dependencies: parseDependencyXml(metadataString(raw.dependencyxml)), fileName: text(raw.name),
      ...(raw.webresourcetype === 3 ? parseWebResourceScript(prepared.script!) : {}) }] };
  }
  const types = new Map(metadataArray(data.types).map(t => [guid(t.plugintypeid), t]));
  const messages = new Map(metadataArray(data.messages).map(m => [guid(m.sdkmessageid), m]));
  const filters = new Map(metadataArray(data.filters).map(f => [guid(f.sdkmessagefilterid), f]));
  const images = metadataArray(data.images);
  const assemblyName = text(raw.name);
  return { pluginAssemblies: [{ assemblyName, version: text(raw.version), isolationMode: raw.isolationmode === 2 ? 'Sandbox' : 'None', fileName: '',
    pluginTypeNames: [...types.values()].map(t => text(t.typename)).sort(),
    steps: metadataArray(data.steps).map(step => {
      const id = guid(step.sdkmessageprocessingstepid);
      const model = parsePluginStepContent({ '@_SdkMessageProcessingStepId': id, '@_Name': text(step.name),
        PluginTypeName: text(types.get(guid(step._eventhandler_value))!.typename), Stage: step.stage, Mode: step.mode,
        PrimaryEntity: step._sdkmessagefilterid_value == null ? '' : text(filters.get(guid(step._sdkmessagefilterid_value))!.primaryobjecttypecode),
        FilteringAttributes: step.filteringattributes,
        SdkMessageProcessingStepImages: { SdkMessageProcessingStepImage: images.filter(i => guid(i._sdkmessageprocessingstepid_value) === id).map(i => ({
          SdkMessageProcessingStepImageId: guid(i.sdkmessageprocessingstepimageid), '@_Name': i.name, EntityAlias: i.entityalias, ImageType: i.imagetype, Attributes: i.attributes,
        })) } });
      return { ...model, assemblyName, message: text(messages.get(guid(step._sdkmessageid_value))!.name) };
    }).sort((a, b) => a.name.localeCompare(b.name)) }] };
};
