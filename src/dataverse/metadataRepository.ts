import { SafeExportError } from './errors.js';
import { DataverseTransport, guid, object, text, literal, type JsonObject } from './transport.js';

export interface MetadataService {
  retrieveEntity(idOrName: string): Promise<JsonObject>;
  retrieveAttribute(id: string): Promise<JsonObject>;
  retrieveRelationship(id: string): Promise<JsonObject>;
}
export function metadataArray(value: unknown): JsonObject[] {
  if (!Array.isArray(value)) throw new SafeExportError('Missing metadata collection');
  return value.map(object);
}
export function validateEntity(value: unknown): JsonObject {
  const entity = object(value);
  guid(entity.MetadataId); text(entity.LogicalName); text(entity.SchemaName);
  for (const key of ['Attributes', 'OneToManyRelationships', 'ManyToManyRelationships']) {
    for (const item of metadataArray(entity[key])) { guid(item.MetadataId); }
  }
  return entity;
}
/** RetrieveAttribute/RetrieveRelationship are SDK messages, not public Web API functions.
 * Resolve their IDs against RetrieveAllEntities so unpublished semantics are preserved.
 * See Microsoft Learn webapi/reference/functions and retrieveallentities.
 */
export class MetadataRepository implements MetadataService {
  private readonly entities = new Map<string, Promise<JsonObject>>();
  private all?: Promise<void>;
  private readonly attributes = new Map<string, JsonObject | null>();
  private readonly relationships = new Map<string, JsonObject | null>();
  constructor(private readonly transport: DataverseTransport) {}
  retrieveEntity(idOrName: string): Promise<JsonObject> {
    const isId = /^[0-9a-f-]{36}$/i.test(idOrName);
    const key = isId ? guid(idOrName) : text(idOrName).toLowerCase();
    let cached = this.entities.get(key);
    if (!cached) {
      const params = isId ? `LogicalName=null,MetadataId=${key}` : `LogicalName=${literal(key)},MetadataId=00000000-0000-0000-0000-000000000000`;
      cached = this.transport.get(`RetrieveEntity(EntityFilters=Microsoft.Dynamics.CRM.EntityFilters'Entity,Attributes,Relationships',${params},RetrieveAsIfPublished=true)`).then(response => {
        const entity = validateEntity(response.EntityMetadata);
        if (isId ? guid(entity.MetadataId) !== key : text(entity.LogicalName).toLowerCase() !== key) throw new SafeExportError('Entity metadata identity mismatch');
        this.entities.set(guid(entity.MetadataId), Promise.resolve(entity));
        this.entities.set(text(entity.LogicalName).toLowerCase(), Promise.resolve(entity));
        return entity;
      });
      this.entities.set(key, cached);
    }
    return cached;
  }
  private allEntities(): Promise<void> {
    return this.all ??= this.transport.get("RetrieveAllEntities(EntityFilters=Microsoft.Dynamics.CRM.EntityFilters'Entity,Attributes,Relationships',RetrieveAsIfPublished=true)").then(response => {
      const entities = metadataArray(response.EntityMetadata).map(validateEntity), ids = new Set<string>(), names = new Set<string>();
      const attributes = new Map<string, JsonObject | null>(), relationships = new Map<string, JsonObject | null>();
      for (const entity of entities) {
        const id = guid(entity.MetadataId), name = text(entity.LogicalName).toLowerCase();
        if (ids.has(id) || names.has(name)) throw new SafeExportError('Duplicate entity metadata identity');
        ids.add(id); names.add(name);
        for (const attribute of metadataArray(entity.Attributes)) {
          const aid = guid(attribute.MetadataId);
          attributes.set(aid, attributes.has(aid) ? null : { ...attribute, EntityLogicalName: entity.LogicalName });
        }
        for (const property of ['OneToManyRelationships', 'ManyToManyRelationships']) for (const rel of metadataArray(entity[property])) {
          const rid = guid(rel.MetadataId), previous = relationships.get(rid);
          const fields = ['SchemaName', 'ReferencedEntity', 'ReferencingEntity', 'ReferencingAttribute', 'Entity1LogicalName', 'Entity2LogicalName'];
          const ambiguous = relationships.has(rid) && (previous === null || fields.some(field => previous?.[field] !== rel[field]));
          relationships.set(rid, ambiguous ? null : rel);
        }
      }
      for (const [id, value] of attributes) this.attributes.set(id, value);
      for (const [id, value] of relationships) this.relationships.set(id, value);
      for (const entity of entities) {
        const value = Promise.resolve(entity);
        this.entities.set(guid(entity.MetadataId), value); this.entities.set(text(entity.LogicalName).toLowerCase(), value);
      }
    });
  }
  async retrieveAttribute(id: string): Promise<JsonObject> {
    const key = guid(id); await this.allEntities();
    const match = this.attributes.get(key);
    if (!match) throw new SafeExportError('Attribute metadata missing or ambiguous');
    return match;
  }
  async retrieveRelationship(id: string): Promise<JsonObject> {
    const key = guid(id); await this.allEntities();
    const match = this.relationships.get(key);
    if (!match) throw new SafeExportError('Relationship metadata missing or ambiguous');
    return match;
  }
}
