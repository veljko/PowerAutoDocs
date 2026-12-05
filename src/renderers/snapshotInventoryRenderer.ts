import type { SolutionModel } from '../ir/index.js';
import type { DocNode } from '../docmodel/nodes.js';
import { h, p, pt, bqt, c, t, table, ct, cc } from '../docmodel/nodes.js';

export function renderSnapshotInventory(solution: SolutionModel): DocNode[] {
  const provenance = solution.snapshotProvenance;
  const inventory = solution.componentInventory ?? [];
  if (!provenance && inventory.length === 0) return [];

  const nodes: DocNode[] = [h(1, 'Dataverse Snapshot')];
  if (provenance) {
    nodes.push(
      p(t('Captured at: '), c(provenance.generatedUtc)),
      p(t('Source solutions: '), ...provenance.sourceSolutions.flatMap((name, index) =>
        index === 0 ? [c(name)] : [t(', '), c(name)],
      )),
      pt('This snapshot is a deduplicated union of effective environment definitions, not individual solution-layer history.'),
      pt(provenance.metadataPublicationMode === 'mixed'
        ? 'Mixed publication: table metadata includes unpublished customizations (RetrieveAsIfPublished), but global choices contain published definitions only.'
        : provenance.retrieveAsIfPublished
          ? 'Metadata includes unpublished customizations (RetrieveAsIfPublished).'
          : 'Metadata represents published customizations.'),
    );
    if (provenance.documentationRequested === false) nodes.push(bqt('Inventory-only capture: extended definitions were not requested; detailed documentation is limited to the available snapshot data.'));
    if (!provenance.complete) {
      nodes.push(bqt('Incomplete capture: some definitions could not be retrieved. Missing definitions must not be interpreted as absent components.'));
    }
  }
  if (inventory.length > 0) {
    nodes.push(
      h(2, 'Component Inventory'),
      pt('These components are inventory-only, unsupported, or could not be mapped to detailed documentation. Captured means a record definition was retrieved, not that its full behavior is documented.'),
      table(['Component type', 'Name', 'Object ID', 'Managed', 'Resolution'],
        [...inventory].sort((a, b) => a.componentType - b.componentType || a.objectId.localeCompare(b.objectId))
          .map(record => [
            ct(`${record.componentTypeName} (${record.componentType})`),
            ct(record.name ?? '(unnamed)'),
            cc(record.objectId),
            ct(record.isManaged === null ? 'Unknown' : record.isManaged ? 'Yes' : 'No'),
            ct(record.status === 'resolved' ? 'Captured' : record.status === 'failed' ? 'Retrieval failed' : 'Unmapped'),
          ])),
    );
  }
  return nodes;
}
