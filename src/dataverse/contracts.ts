export interface ComponentIndexEntry {
  componentType: number;
  objectId: string;
  schemaName: string | null;
  doNotIncludeSubcomponents: boolean;
  source: string;
}

export interface SolutionComponentIndex {
  sourceSolutions: string[];
  generatedUtc: string;
  components: ComponentIndexEntry[];
}

export interface ResolvedAttributeDoc {
  metadataId: string;
  logicalName: string;
  schemaName: string;
  displayName: string | null;
  attributeType: string;
  requiredLevel: string;
  isCustomAttribute: boolean;
  isManaged: boolean;
  description: string | null;
  details: Record<string, unknown>;
}

export interface ResolvedRelationshipDoc {
  metadataId: string;
  schemaName: string;
  relationshipType: 'OneToMany' | 'ManyToMany';
  referencedEntity: string | null;
  referencingEntity: string | null;
  referencingAttribute: string | null;
  isCustomRelationship: boolean;
  isManaged: boolean;
}

export interface ResolvedEntityDoc {
  metadataId: string;
  logicalName: string;
  schemaName: string;
  displayName: string | null;
  description: string | null;
  isManaged: boolean;
  isCustomEntity?: boolean;
  isActivity?: boolean;
  pluralDisplayName?: string | null;
  attributes: ResolvedAttributeDoc[];
  relationships: ResolvedRelationshipDoc[];
}

export type DocumentationKind = 'workflow' | 'plugin' | 'webResource' | 'securityRole' | 'globalChoice' | 'environmentVariable' | 'emailTemplate' | 'modelDrivenApp' | 'powerPages';

export interface DocumentationDefinition {
  schemaVersion: 1;
  kind: DocumentationKind;
  /** Explicit when metadata APIs cannot include unpublished changes. */
  publicationMode?: 'asIfPublished' | 'published' | 'notApplicable';
  data: Record<string, unknown>;
}

export interface ResolvedComponentRecordDoc {
  componentType: number;
  componentTypeName: string;
  objectId: string;
  name: string | null;
  isManaged: boolean | null;
  attributes: Record<string, unknown>;
  resolutionStatus: 'resolved' | 'unmapped' | 'failed';
  /** Raw, versioned source definition plus related records needed by offline adapters. Absent in legacy snapshots. */
  documentation?: DocumentationDefinition;
}

export interface ResolvedSolutionDoc {
  uniqueName: string;
  displayName: string;
  version: string;
  isManaged: boolean;
  publisher: { uniqueName: string; displayName: string; prefix: string };
}

export interface ExportDiagnostic {
  stage: string;
  componentType?: number;
  objectId?: string;
  message: string;
}

export interface SnapshotManifest {
  schemaVersion: 1;
  generatedUtc: string;
  sourceSolutions: string[];
  solutions: ResolvedSolutionDoc[];
  retrieveAsIfPublished: boolean;
  metadataPublicationMode?: 'asIfPublished' | 'published' | 'mixed';
  documentationRequested?: boolean;
  complete: boolean;
  diagnostics: ExportDiagnostic[];
  indexFile: string;
  entityFiles: string[];
  componentFiles: string[];
}

export interface ResolvedSnapshot {
  manifest: SnapshotManifest;
  index: SolutionComponentIndex;
  entities: ResolvedEntityDoc[];
  records: ResolvedComponentRecordDoc[];
}
