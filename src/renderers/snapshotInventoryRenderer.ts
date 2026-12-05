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
      pt(provenance.retrieveAsIfPublished
        ? 'Metadata includes unpublished customizations (RetrieveAsIfPublished).'
        : 'Metadata represents published customizations.'),
    );
    if (!provenance.complete) {
      nodes.push(bqt('Incomplete capture: some definitions could not be retrieved. Missing definitions must not be interpreted as absent components.'));
    }
  }
  if (inventory.length > 0) {
    nodes.push(
      h(2, 'Component Inventory'),
      pt('These components are indexed but do not have detailed documentation adapters. Captured means a record definition was retrieved, not that its full behavior is documented.'),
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
