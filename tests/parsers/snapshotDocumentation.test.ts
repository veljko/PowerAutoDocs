import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyDocumentation, mergeDocumentation } from '../../src/parsers/snapshotDocumentation.js';
import { parseSnapshot } from '../../src/parsers/snapshotParser.js';
import { parseAutomationDocumentation } from '../../src/parsers/snapshotAutomationParser.js';
import { validateDocumentation } from '../../src/dataverse/documentation.js';
import * as content from '../../src/dataverse/documentationValidation.js';
import * as automation from '../../src/dataverse/automationDocumentation.js';
import { captureSnapshot } from '../../src/dataverse/exporter.js';
import { documentationFixture, liveId } from '../fixtures/dataverse.js';
import { aConfig } from '../fixtures/config.js';

const config = () => aConfig({ components: { flows: true, plugins: true, webResources: true, globalChoices: true, powerPages: true } });
async function captured() {
  const fixture = documentationFixture();
  return captureSnapshot(fixture.service, fixture.metadata, ['AcmeDemo']);
}
function reverseProperties<T>(value: T): T {
  if (Array.isArray(value)) return value.map(reverseProperties) as T;
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, reverseProperties(item)])) as T;
  return value;
}
afterEach(() => vi.restoreAllMocks());

describe('snapshot documentation cleanup', () => {
  it('deduplicates equivalent property order and set-like collections without mutating incoming models', async () => {
    const parsed = parseSnapshot(await captured(), config());
    const models = emptyDocumentation();
    models.webResources = parsed.webResources;
    models.globalChoices = parsed.globalChoices;
    models.pluginAssemblies = parsed.pluginAssemblies;
    models.webResources[0].dependencies = ['acme_one.js', 'acme_two.js'];
    models.webResources[0].functions!.push({ name: 'second', isAsync: false, params: ['first', 'second'] });
    models.globalChoices[0].options.push({ ...models.globalChoices[0].options[0], value: 20, label: 'Waiting' });
    models.pluginAssemblies[0].steps[0].filteringAttributes = ['acme_name', 'acme_other'];
    const reordered = reverseProperties(structuredClone(models));
    reordered.webResources[0].dependencies.reverse();
    reordered.webResources[0].functions!.reverse();
    reordered.globalChoices[0].options.reverse();
    reordered.pluginAssemblies[0].steps[0].filteringAttributes.reverse();
    const before = structuredClone(reordered);
    const target = emptyDocumentation();
    mergeDocumentation(target, models);
    expect(() => mergeDocumentation(target, reordered)).not.toThrow();
    expect(target.webResources).toHaveLength(1);
    expect(target.globalChoices).toHaveLength(1);
    expect(target.pluginAssemblies[0].steps).toHaveLength(1);
    expect(reordered).toEqual(before);
  });

  it('still rejects conflicting values and meaningful parameter/action ordering', async () => {
    const parsed = parseSnapshot(await captured(), config());
    const target = emptyDocumentation();
    mergeDocumentation(target, parsed);
    const conflicting = structuredClone(parsed.webResources);
    conflicting[0].displayName = 'Different definition';
    expect(() => mergeDocumentation(target, { webResources: conflicting })).toThrow('Conflicting');
    const parameters = structuredClone(parsed.webResources);
    parameters[0].functions![0].params = ['first', 'second'];
    const parameterTarget = emptyDocumentation(); mergeDocumentation(parameterTarget, { webResources: parameters });
    const reversed = structuredClone(parameters); reversed[0].functions![0].params.reverse();
    expect(() => mergeDocumentation(parameterTarget, { webResources: reversed })).toThrow('Conflicting');
    const flows = structuredClone(parsed.flows);
    flows[0].actions.push({ ...flows[0].actions[0], name: 'Second action' });
    const flowTarget = emptyDocumentation(); mergeDocumentation(flowTarget, { flows });
    const reordered = structuredClone(flows); reordered[0].actions.reverse();
    expect(() => mergeDocumentation(flowTarget, { flows: reordered })).toThrow('Conflicting');
  });

  it('validates and decodes each automation definition once during capture and once during mapping', async () => {
    const validate = vi.spyOn(automation, 'validateAutomationDocumentation');
    const decode = vi.spyOn(content, 'decodeScript');
    const flow = vi.spyOn(content, 'flowContent');
    const snapshot = await captured();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(flow).toHaveBeenCalledTimes(1);
    validate.mockClear(); decode.mockClear(); flow.mockClear();
    parseSnapshot(snapshot, config());
    expect(validate).toHaveBeenCalledTimes(9);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(flow).toHaveBeenCalledTimes(1);
  });

  it('does not retain validation across snapshot mutations and validates standalone adapters', async () => {
    const snapshot = await captured();
    parseSnapshot(snapshot, config());
    const record = snapshot.records.find(r => r.componentType === 61)!;
    const prepared = validateDocumentation(record.documentation!, record);
    record.documentation!.data.definition = { ...(record.documentation!.data.definition as Record<string, unknown>), content: '%%%invalid' };
    expect(() => parseSnapshot(snapshot, config())).toThrow('base64');
    expect(() => parseAutomationDocumentation(record, config(), [])).toThrow('base64');
    const other = { ...record, objectId: liveId(999) };
    expect(() => parseAutomationDocumentation(other, config(), [], prepared)).toThrow('identity');
  });
});
