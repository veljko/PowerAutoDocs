import { SafeExportError } from './errors.js';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { ResolvedSnapshot } from './contracts.js';
import { h, pt, table, ct, type DocNode } from '../docmodel/nodes.js';
import { serialize } from '../docmodel/MarkdownSerializer.js';
import { guid } from './transport.js';

export function summaryNodes(snapshot: ResolvedSnapshot): DocNode[] {
  const nodes: DocNode[] = [h(1, 'Resolved Dataverse Schema & Component Documentation'), pt(`Complete: ${snapshot.manifest.complete}`)];
  for (const entity of [...snapshot.entities].sort((a,b) => a.logicalName.localeCompare(b.logicalName))) {
    nodes.push(h(2, `Table: ${entity.logicalName} (${entity.displayName ?? entity.schemaName})`), pt(`Managed: ${entity.isManaged}`));
    if (entity.description) nodes.push(pt(entity.description));
    if (entity.attributes.length) nodes.push(h(3, 'Columns'), table(['Logical Name', 'Display Name', 'Type', 'Required', 'Custom', 'Managed'], entity.attributes.map(a => [a.logicalName, a.displayName ?? '', a.attributeType, a.requiredLevel, String(a.isCustomAttribute), String(a.isManaged)].map(ct))));
    if (entity.relationships.length) nodes.push(h(3, 'Relationships'), table(['Schema Name', 'Type', 'Referenced', 'Referencing', 'Lookup Column', 'Managed'], entity.relationships.map(r => [r.schemaName, r.relationshipType, r.referencedEntity ?? '', r.referencingEntity ?? '', r.referencingAttribute ?? '', String(r.isManaged)].map(ct))));
  }
  if (snapshot.records.length) nodes.push(h(2, 'Other Indexed Components'), table(['Component Type', 'Name', 'Object ID', 'Managed', 'Resolution'], snapshot.records.map(r => [r.componentTypeName, r.name ?? '(unnamed)', r.objectId, String(r.isManaged), r.resolutionStatus].map(ct))));
  if (snapshot.manifest.diagnostics.length) nodes.push(h(2, 'Capture Diagnostics'), table(['Stage', 'Type', 'Object ID', 'Message'], snapshot.manifest.diagnostics.map(d => [d.stage, String(d.componentType ?? ''), d.objectId ?? '', d.message].map(ct))));
  return nodes;
}
const json = (value: unknown): string => JSON.stringify(value, null, 2) + '\n';
async function exists(file: string): Promise<boolean> { try { await fs.lstat(file); return true; } catch (e) { if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false; throw e; } }
async function renameWithRetry(from: string, to: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    try { await fs.rename(from, to); return; }
    catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (process.platform !== 'win32' || attempt >= 4 || !['EPERM', 'EACCES', 'EBUSY'].includes(code ?? '')) throw error;
      // Windows file watchers/antivirus can briefly lock freshly closed artifacts.
      await new Promise(resolve => setTimeout(resolve, 25 * 2 ** attempt));
    }
  }
}
async function noSymlink(file: string): Promise<void> {
  let current = path.resolve(file);
  while (true) {
    if (await exists(current) && (await fs.lstat(current)).isSymbolicLink()) throw new SafeExportError('Output paths must not traverse symbolic links');
    const parent = path.dirname(current); if (parent === current) return; current = parent;
  }
}
export async function writeSnapshot(snapshot: ResolvedSnapshot, directory: string, outPath = 'solution-components.json'): Promise<void> {
  const target = path.resolve(directory), out = path.resolve(outPath), cwd = process.cwd();
  if (target === path.parse(target).root || target === cwd || !path.relative(target, cwd).startsWith('..')) throw new SafeExportError('Snapshot output cannot replace a working directory or ancestor');
  await noSymlink(target); await noSymlink(out);
  if (await exists(out) && !(await fs.lstat(out)).isFile()) throw new SafeExportError('Index output must be a regular file');
  const relative = path.relative(target, out), inside = relative !== '' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
  if (inside && relative !== 'solution-components.json') throw new SafeExportError('Index inside the snapshot must use solution-components.json');
  if (out === target || (!inside && (!path.relative(out, target).startsWith('..')))) throw new SafeExportError('Index output conflicts with snapshot directory');
  if (await exists(target)) {
    if (!(await fs.lstat(target)).isDirectory()) throw new SafeExportError('Snapshot output must be a directory');
    const children = await fs.readdir(target);
    if (children.length && !children.includes('manifest.json')) throw new SafeExportError('Refusing to replace a non-snapshot output directory');
    if (children.length) {
      let previous: { schemaVersion?: unknown };
      const contents = await fs.readFile(path.join(target, 'manifest.json'), 'utf8');
      try { previous = JSON.parse(contents) as { schemaVersion?: unknown }; } catch { throw new SafeExportError('Refusing to replace a snapshot with a malformed manifest'); }
      if (previous?.schemaVersion !== 1) throw new SafeExportError('Refusing to replace an unknown snapshot');
    }
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  if (!inside) await fs.mkdir(path.dirname(out), { recursive: true });
  const nonce = randomUUID(), staging = `${target}.staging-${nonce}`, backup = `${target}.backup-${nonce}`, stagedIndex = `${out}.staging-${nonce}`, backupIndex = `${out}.backup-${nonce}`;
  let oldTarget = false, newTarget = false, oldIndex = false, newIndex = false, committed = false;
  const manifest = { ...snapshot.manifest, indexFile: 'solution-components.json', entityFiles: [] as string[], componentFiles: [] as string[] };
  try {
    await fs.mkdir(staging);
    await fs.mkdir(path.join(staging, 'entities'));
    await fs.mkdir(path.join(staging, 'components'));
    const seen = new Set<string>();
    for (const entity of snapshot.entities) {
      const name = entity.logicalName;
      if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) throw new SafeExportError('Unsafe entity filename');
      guid(entity.metadataId);
      const file = `entities/${name}.json`;
      if (seen.has(file.toLowerCase())) throw new SafeExportError('Duplicate entity filename'); seen.add(file.toLowerCase());
      await fs.writeFile(path.join(staging, 'entities', `${name}.json`), json(entity), { flag: 'wx' }); manifest.entityFiles.push(file);
    }
    for (const record of snapshot.records) {
      if (!Number.isInteger(record.componentType) || record.componentType <= 0) throw new SafeExportError('Invalid record component type');
      const folder = String(record.componentType), id = guid(record.objectId), file = `components/${folder}/${id}.json`;
      if (seen.has(file)) throw new SafeExportError('Duplicate component artifact'); seen.add(file);
      await fs.mkdir(path.join(staging, 'components', folder), { recursive: true });
      await fs.writeFile(path.join(staging, 'components', folder, `${id}.json`), json(record), { flag: 'wx' }); manifest.componentFiles.push(file);
    }
    await fs.writeFile(path.join(staging, 'solution-components.json'), json(snapshot.index), { flag: 'wx' });
    await fs.writeFile(path.join(staging, 'schema-summary.md'), serialize(summaryNodes(snapshot)), { flag: 'wx' });
    if (!inside) await fs.writeFile(stagedIndex, json(snapshot.index), { flag: 'wx' });
    // The manifest is the completion marker and is always written last in staging.
    await fs.writeFile(path.join(staging, 'manifest.json'), json(manifest), { flag: 'wx' });
    if (await exists(target)) { await renameWithRetry(target, backup); oldTarget = true; }
    await renameWithRetry(staging, target); newTarget = true;
    if (!inside) {
      if (await exists(out)) { await renameWithRetry(out, backupIndex); oldIndex = true; }
      await renameWithRetry(stagedIndex, out); newIndex = true;
    }
    committed = true;
    snapshot.manifest = manifest;
  } catch (error) {
    if (newIndex) await fs.rm(out, { force: true });
    if (oldIndex) await renameWithRetry(backupIndex, out);
    if (newTarget) await fs.rm(target, { recursive: true, force: true });
    if (oldTarget) await renameWithRetry(backup, target);
    throw error;
  } finally {
    await fs.rm(staging, { recursive: true, force: true });
    if (!inside) await fs.rm(stagedIndex, { force: true });
    if (committed) { await fs.rm(backup, { recursive: true, force: true }); if (!inside) await fs.rm(backupIndex, { force: true }); }
  }
}
export async function writeIndex(snapshot: ResolvedSnapshot, outPath: string): Promise<void> {
  const out = path.resolve(outPath); await noSymlink(out); await fs.mkdir(path.dirname(out), { recursive: true });
  const staging = `${out}.staging-${randomUUID()}`;
  try { await fs.writeFile(staging, json(snapshot.index), { flag: 'wx' }); await renameWithRetry(staging, out); }
  finally { await fs.rm(staging, { force: true }); }
}
