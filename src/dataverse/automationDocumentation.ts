import type { DocumentationDefinition, ResolvedComponentRecordDoc } from './contracts.js';
import type { DocumentationContext, DocumentationResolver } from './documentationTypes.js';
import { SafeExportError } from './errors.js';
import { metadataArray } from './metadataRepository.js';
import { guid, object, text, type JsonObject } from './transport.js';
import { rawRecord, identity, uniqueRows, sourceXml, flowContent, decodeScript } from './documentationValidation.js';

const STEP_COLUMNS = 'sdkmessageprocessingstepid,name,stage,mode,filteringattributes,_eventhandler_value,_sdkmessageid_value,_sdkmessagefilterid_value';
const TYPE_COLUMNS = 'plugintypeid,typename,_pluginassemblyid_value';
const IMAGE_COLUMNS = 'sdkmessageprocessingstepimageid,name,imagetype,attributes,entityalias,_sdkmessageprocessingstepid_value';
const cache = new WeakMap<DocumentationContext, Map<string, Promise<JsonObject>>>();
function get(context: DocumentationContext, path: string): Promise<JsonObject> {
  let records = cache.get(context);
  if (!records) { records = new Map(); cache.set(context, records); }
  if (!records.has(path)) records.set(path, context.service.get(path));
  return records.get(path)!;
}
function step(context: DocumentationContext, id: string): Promise<JsonObject> {
  return get(context, `sdkmessageprocessingsteps(${guid(id)})?$select=${STEP_COLUMNS}`);
}

export function validateAutomationDocumentation(doc: DocumentationDefinition, record: ResolvedComponentRecordDoc): { flow?: JsonObject; script?: string } {
  const prepared: { flow?: JsonObject; script?: string } = {};
  const data = object(doc.data), raw = object(data.definition);
  if (doc.kind === 'workflow') {
    identity(raw, 'workflowid', record.objectId); text(raw.name);
    if (![0, 2, 3, 5].includes(raw.category as number) || raw.type !== 1) throw new SafeExportError('Unsupported workflow definition');
    if (typeof raw.statecode !== 'number') throw new SafeExportError('Missing workflow status');
    if (raw.category === 5) prepared.flow = flowContent(raw.clientdata);
    else {
      sourceXml(raw.xaml);
      for (const field of ['mode', 'scope', 'runas', 'processtriggerscope']) if (raw[field] != null && !Number.isInteger(raw[field])) throw new SafeExportError('Malformed workflow metadata');
      for (const field of ['triggeroncreate', 'triggerondelete', 'ondemand']) if (raw[field] != null && typeof raw[field] !== 'boolean') throw new SafeExportError('Malformed workflow trigger');
    }
  } else if (doc.kind === 'webResource') {
    identity(raw, 'webresourceid', record.objectId); text(raw.name);
    if (!Number.isInteger(raw.webresourcetype)) throw new SafeExportError('Malformed web-resource type');
    if (raw.webresourcetype === 3) prepared.script = decodeScript(raw.content);
    if (raw.dependencyxml) sourceXml(raw.dependencyxml);
  } else if (doc.kind === 'plugin') {
    const assemblyId = identity(raw, 'pluginassemblyid'); text(raw.name);
    const types = metadataArray(data.types), steps = metadataArray(data.steps), images = metadataArray(data.images);
    const messages = metadataArray(data.messages), filters = metadataArray(data.filters);
    for (const [rows, field] of [[types, 'plugintypeid'], [steps, 'sdkmessageprocessingstepid'], [images, 'sdkmessageprocessingstepimageid'], [messages, 'sdkmessageid'], [filters, 'sdkmessagefilterid']] as const) uniqueRows(rows, field);
    const typeIds = new Set(types.map(row => { text(row.typename); identity(row, '_pluginassemblyid_value', assemblyId); return guid(row.plugintypeid); }));
    const stepIds = new Set(steps.map(row => guid(row.sdkmessageprocessingstepid)));
    const messageIds = new Set(messages.map(row => { text(row.name); return guid(row.sdkmessageid); }));
    const filterIds = new Set(filters.map(row => { text(row.primaryobjecttypecode); return guid(row.sdkmessagefilterid); }));
    for (const row of steps) {
      if (!typeIds.has(guid(row._eventhandler_value)) || !messageIds.has(guid(row._sdkmessageid_value))) throw new SafeExportError('Incomplete plugin registration graph');
      if (row._sdkmessagefilterid_value != null && !filterIds.has(guid(row._sdkmessagefilterid_value))) throw new SafeExportError('Missing plugin message filter');
      if (![10, 20, 40].includes(row.stage as number) || ![0, 1].includes(row.mode as number)) throw new SafeExportError('Unsupported plugin stage or mode');
    }
    for (const row of images) if (!stepIds.has(guid(row._sdkmessageprocessingstepid_value)) || ![0, 1, 2].includes(row.imagetype as number)) throw new SafeExportError('Invalid plugin image parent or type');
    const selected = record.componentType === 91 ? assemblyId : record.componentType === 90 ? typeIds : record.componentType === 92 ? stepIds : new Set(images.map(row => guid(row.sdkmessageprocessingstepimageid)));
    if (typeof selected === 'string' ? selected !== guid(record.objectId) : !selected.has(guid(record.objectId))) throw new SafeExportError('Plugin graph does not contain indexed component');
  }
  return prepared;
}

export const resolveAutomationDocumentation: DocumentationResolver = async (record, context) => {
  const row = rawRecord(record), id = guid(record.objectId);
  let doc: DocumentationDefinition;
  if (record.componentType === 29) {
    if (row.type !== 1 || ![0, 2, 3, 5].includes(row.category as number)) return undefined;
    doc = { schemaVersion: 1, kind: 'workflow', data: { definition: row } };
  } else if (record.componentType === 61) {
    doc = { schemaVersion: 1, kind: 'webResource', data: { definition: row } };
  } else if ([90, 91, 92, 93].includes(record.componentType)) {
    let selectedStep: JsonObject | undefined;
    if (record.componentType === 93) selectedStep = await step(context, guid(row._sdkmessageprocessingstepid_value));
    if (record.componentType === 92) selectedStep = await step(context, id);
    let selectedType: JsonObject | undefined;
    if (selectedStep) {
      const handler = selectedStep['_eventhandler_value@Microsoft.Dynamics.CRM.lookuplogicalname'];
      if (handler && handler !== 'plugintype') return undefined;
      selectedType = await get(context, `plugintypes(${guid(selectedStep._eventhandler_value)})?$select=${TYPE_COLUMNS}`);
      identity(selectedType, 'plugintypeid', guid(selectedStep._eventhandler_value));
    } else if (record.componentType === 90) selectedType = row;
    const assemblyId = selectedType ? guid(selectedType._pluginassemblyid_value) : id;
    const assembly = await get(context, `pluginassemblies(${assemblyId})?$select=pluginassemblyid,name,version,isolationmode`);
    identity(assembly, 'pluginassemblyid', assemblyId);
    const types = record.componentType === 91
      ? await context.service.list(`plugintypes?$select=${TYPE_COLUMNS}&$filter=_pluginassemblyid_value eq ${assemblyId}`)
      : [selectedType!];
    const typeIds = new Set(types.map(t => guid(t.plugintypeid)));
    // Only selected registrations, plus the parent of an explicitly selected image.
    // Do not sweep unrelated registrations from the environment.
    const steps: JsonObject[] = [];
    for (const component of context.components.filter(c => c.componentType === 92)) {
      const candidate = await step(context, component.objectId);
      identity(candidate, 'sdkmessageprocessingstepid', component.objectId);
      if (typeIds.has(guid(candidate._eventhandler_value))) steps.push(candidate);
    }
    if (selectedStep && !steps.some(s => guid(s.sdkmessageprocessingstepid) === guid(selectedStep!.sdkmessageprocessingstepid))) steps.push(selectedStep);
    const images: JsonObject[] = [], messages: JsonObject[] = [], filters: JsonObject[] = [];
    for (const registration of steps) {
      const stepId = guid(registration.sdkmessageprocessingstepid);
      images.push(...await context.service.list(`sdkmessageprocessingstepimages?$select=${IMAGE_COLUMNS}&$filter=_sdkmessageprocessingstepid_value eq ${stepId}`));
      const messageId = guid(registration._sdkmessageid_value);
      if (!messages.some(m => guid(m.sdkmessageid) === messageId)) messages.push(await get(context, `sdkmessages(${messageId})?$select=sdkmessageid,name`));
      if (registration._sdkmessagefilterid_value != null) {
        const filterId = guid(registration._sdkmessagefilterid_value);
        if (!filters.some(f => guid(f.sdkmessagefilterid) === filterId)) filters.push(await get(context, `sdkmessagefilters(${filterId})?$select=sdkmessagefilterid,primaryobjecttypecode`));
      }
    }
    doc = { schemaVersion: 1, kind: 'plugin', data: { definition: assembly, types, steps, images, messages, filters } };
  } else return undefined;
  validateAutomationDocumentation(doc, record);
  return doc;
};
