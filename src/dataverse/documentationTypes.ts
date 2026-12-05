import type { ComponentIndexEntry, DocumentationDefinition, ResolvedComponentRecordDoc } from './contracts.js';
import type { ReadService } from './exporter.js';
import type { MetadataService } from './metadataRepository.js';

export interface DocumentationContext {
  service: ReadService;
  metadata: MetadataService;
  components: readonly ComponentIndexEntry[];
}

export type DocumentationResolver = (
  record: ResolvedComponentRecordDoc,
  context: DocumentationContext,
) => Promise<DocumentationDefinition | undefined>;

/** Prepared content is scoped to one validation/mapping call, never persisted or cached across mutations. */
export interface ValidatedDocumentation {
  definition: DocumentationDefinition;
  componentType: number;
  objectId: string;
  flow?: Record<string, unknown>;
  script?: string;
}
