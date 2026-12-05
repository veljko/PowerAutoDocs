import { XMLValidator } from 'fast-xml-parser';
import type { ResolvedComponentRecordDoc } from './contracts.js';
import { SafeExportError } from './errors.js';
import { guid, object, text, type JsonObject } from './transport.js';

export function rawRecord(record: ResolvedComponentRecordDoc): JsonObject {
  const row: JsonObject = {};
  for (const [key, value] of Object.entries(record.attributes)) {
    if (value && typeof value === 'object' && !Array.isArray(value) && 'Id' in value) {
      row[`_${key}_value`] = guid(object(value).Id);
    } else row[key] = value;
  }
  return row;
}
export function identity(row: JsonObject, field: string, expected?: string): string {
  const id = guid(row[field]);
  if (expected && id !== guid(expected)) throw new SafeExportError('Documentation record identity mismatch');
  return id;
}
export function uniqueRows(rows: JsonObject[], field: string): void {
  const ids = rows.map(row => identity(row, field));
  if (new Set(ids).size !== ids.length) throw new SafeExportError('Duplicate documentation record identity');
}
export function sourceXml(value: unknown): string {
  const xml = text(value);
  if (!xml.trim() || XMLValidator.validate(xml) !== true) throw new SafeExportError('Malformed documentation XML');
  return xml;
}
export function decodeScript(value: unknown): string {
  if (typeof value !== 'string') throw new SafeExportError('Missing web-resource content');
  const encoded = value.replace(/\s/g, '');
  const buffer = Buffer.from(encoded, 'base64');
  if (buffer.toString('base64') !== encoded) throw new SafeExportError('Malformed web-resource base64 content');
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
  catch { throw new SafeExportError('Web-resource content is not UTF-8'); }
}
export function flowContent(value: unknown): JsonObject {
  let raw: JsonObject;
  try { raw = object(JSON.parse(text(value))); }
  catch { throw new SafeExportError('Malformed workflow clientdata JSON'); }
  const properties = object(raw.properties ?? raw);
  const definition = object(properties.definition);
  const triggers = object(definition.triggers);
  for (const trigger of Object.values(triggers)) text(object(trigger).type);
  const actions = (value: unknown): void => {
    for (const raw of Object.values(object(value))) {
      const action = object(raw); text(action.type);
      if (action.actions != null) actions(action.actions);
      for (const branch of [action.else, action.default]) if (branch != null) actions(object(branch).actions ?? {});
      if (action.cases != null) for (const branch of Object.values(object(action.cases))) actions(object(branch).actions ?? {});
    }
  };
  actions(definition.actions);
  if (properties.connectionReferences != null) {
    for (const value of Object.values(object(properties.connectionReferences))) {
      const reference = object(value);
      const logical = reference.connection == null ? reference.connectionReferenceLogicalName : object(reference.connection).connectionReferenceLogicalName;
      if (logical != null) text(logical);
    }
  }
  return { properties };
}
