import { isDeepStrictEqual } from 'node:util';
import type { DocumentationCollections, SnapshotDocumentationAdapter } from './snapshotDocumentationTypes.js';
import type { PluginAssemblyModel, PowerPagesModel } from '../ir/index.js';
import { parseAutomationDocumentation } from './snapshotAutomationParser.js';
import { parseMetadataDocumentation } from './snapshotMetadataParser.js';
import { parseAppDocumentation } from './snapshotAppParser.js';

export const documentationAdapters: SnapshotDocumentationAdapter[] = [parseAutomationDocumentation, parseMetadataDocumentation, parseAppDocumentation];
export function emptyDocumentation(): DocumentationCollections {
  return { flows: [], classicWorkflows: [], businessRules: [], pluginAssemblies: [], webResources: [], securityRoles: [], globalChoices: [], environmentVariables: [], emailTemplates: [], modelDrivenApps: [], powerPages: [] };
}
// Only set-like collections are order-independent; action, step and parameter order remains meaningful.
const unorderedStrings = new Set(['runAfter', 'connectionReferences', 'filteringAttributes', 'attributes',
  'dependencies', 'conditionFields', 'setFields', 'dynamicFields', 'customEntities', 'standardEntities',
  'pluginTypeNames', 'webRoleIds', 'viewNames']);
const collectionIdentities: Record<string, string> = { images: 'id', options: 'value', privileges: 'entityLogicalName', appSettings: 'key', functions: 'name' };
function comparable(value: unknown, field = ''): unknown {
  if (Array.isArray(value)) {
    const items = value.map(item => comparable(item));
    if (unorderedStrings.has(field)) return [...items].sort((a, b) => String(a).localeCompare(String(b)));
    const identity = collectionIdentities[field];
    if (identity) return [...items].sort((a, b) => String((a as Record<string, unknown>)[identity]).localeCompare(String((b as Record<string, unknown>)[identity])));
    return items;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)
      .map(([key, item]) => [key, comparable(item, key)]));
  }
  return value;
}
function merge<T>(existing: T[], incoming: T[], key: (value: T) => string): T[] {
  const result = new Map(existing.map(value => [key(value).toLowerCase(), value]));
  for (const value of incoming) {
    const id = key(value).toLowerCase(), previous = result.get(id);
    if (previous && !isDeepStrictEqual(comparable(previous), comparable(value))) throw new Error('Conflicting snapshot documentation for the same component identity');
    result.set(id, value);
  }
  return [...result.values()];
}
function plugins(existing: PluginAssemblyModel[], incoming: PluginAssemblyModel[]): PluginAssemblyModel[] {
  const result = new Map(existing.map(value => [value.assemblyName, value]));
  for (const value of incoming) {
    const previous = result.get(value.assemblyName);
    if (!previous) { result.set(value.assemblyName, value); continue; }
    for (const field of ['version', 'isolationMode'] as const) if (previous[field] !== value[field]) throw new Error('Conflicting plugin assembly metadata');
    result.set(value.assemblyName, { ...previous, pluginTypeNames: [...new Set([...previous.pluginTypeNames, ...value.pluginTypeNames])].sort(), steps: merge(previous.steps, value.steps, s => s.id) });
  }
  return [...result.values()];
}
function sites(existing: PowerPagesModel[], incoming: PowerPagesModel[]): PowerPagesModel[] {
  const result = new Map(existing.map(value => [value.id, value]));
  for (const value of incoming) {
    const previous = result.get(value.id);
    if (!previous) { result.set(value.id, value); continue; }
    const combined: Record<string, unknown> = { ...previous };
    for (const [field, next] of Object.entries(value)) {
      if (Array.isArray(next)) combined[field] = merge(combined[field] as { id: string }[], next as { id: string }[], row => row.id);
      else if (field !== 'otherComponentCount' && combined[field] !== next) throw new Error('Conflicting Power Pages site metadata');
    }
    result.set(value.id, combined as unknown as PowerPagesModel);
  }
  return [...result.values()];
}
export function mergeDocumentation(target: DocumentationCollections, incoming: Partial<DocumentationCollections>): void {
  target.flows = merge(target.flows, incoming.flows ?? [], v => v.id);
  target.classicWorkflows = merge(target.classicWorkflows, incoming.classicWorkflows ?? [], v => v.id);
  target.businessRules = merge(target.businessRules, incoming.businessRules ?? [], v => v.id);
  target.webResources = merge(target.webResources, incoming.webResources ?? [], v => v.id);
  target.securityRoles = merge(target.securityRoles, incoming.securityRoles ?? [], v => v.id);
  target.globalChoices = merge(target.globalChoices, incoming.globalChoices ?? [], v => v.schemaName);
  target.environmentVariables = merge(target.environmentVariables, incoming.environmentVariables ?? [], v => v.schemaName);
  target.emailTemplates = merge(target.emailTemplates, incoming.emailTemplates ?? [], v => v.id);
  target.modelDrivenApps = merge(target.modelDrivenApps, incoming.modelDrivenApps ?? [], v => v.uniqueName);
  target.pluginAssemblies = plugins(target.pluginAssemblies, incoming.pluginAssemblies ?? []);
  target.powerPages = sites(target.powerPages, incoming.powerPages ?? []);
}
