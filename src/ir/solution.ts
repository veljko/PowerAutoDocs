import type { TableModel } from './table.js';

export interface PublisherModel {
  uniqueName: string;
  displayName: string;
  prefix: string;
}

export interface ComponentInventoryModel {
  componentType: number;
  componentTypeName: string;
  objectId: string;
  name: string | null;
  isManaged: boolean | null;
  status: 'resolved' | 'unmapped' | 'failed';
}

export interface SnapshotProvenanceModel {
  generatedUtc: string;
  sourceSolutions: string[];
  complete: boolean;
  retrieveAsIfPublished: boolean;
  metadataPublicationMode?: 'asIfPublished' | 'published' | 'mixed';
  documentationRequested?: boolean;
}

export interface SolutionModel {
  uniqueName: string;
  displayName: string;
  version: string;
  isManaged: boolean;
  publisher: PublisherModel;
  /** Optional XML documentation prefix selection; actual publisher metadata is unchanged. */
  publisherPrefixes?: string[];
  tables: TableModel[];
  componentInventory?: ComponentInventoryModel[];
  snapshotProvenance?: SnapshotProvenanceModel;
}