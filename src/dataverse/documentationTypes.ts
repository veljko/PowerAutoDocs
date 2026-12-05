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
