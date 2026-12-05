import { SafeExportError, safeErrorMessage } from './errors.js';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { DataverseTransport, environmentTokenProvider } from './transport.js';
import { MetadataRepository, type MetadataService } from './metadataRepository.js';
import { captureSnapshot, type ReadService } from './exporter.js';
import { writeIndex, writeSnapshot } from './snapshotWriter.js';
import type { ResolvedSnapshot } from './contracts.js';

export interface IndexCliOptions { url: string; solutions: string[]; out: string; resolvedOut: string; indexOnly: boolean; inventoryOnly?: boolean; allowPartial: boolean; tokenEnv: string }
export const HELP = `powerautodocs-index --url https://org.crm.dynamics.com --solutions SolA SolB
  --out FILE           Index JSON (default: solution-components.json)
  --resolved-out DIR   Snapshot directory (default: resolved-definitions)
  --inventory-only     Capture rows without extended documentation definitions
  --index-only         Write only the component index
  --allow-partial      Explicitly permit incomplete capture
  --token-env NAME     Bearer token variable (default: DATAVERSE_ACCESS_TOKEN)
  --help               Show help
Read-only Web API export; unpublished metadata is retrieved with RetrieveAsIfPublished.
Attribute/relationship ID lookup uses cached environment-wide RetrieveAllEntities
metadata, which can be a large payload. These SDK messages have no public targeted
RetrieveAttribute/RetrieveRelationship Web API functions. Global choices use published
GlobalOptionSetDefinitions; the manifest records mixed publication explicitly.
Capture uses sequential reads and is not a server-transactional snapshot.
Component artifacts use numeric components/<componentType>/<objectId>.json folders.
`;
export function parseIndexArgs(args: string[]): IndexCliOptions | null {
  if (args.length === 1 && args[0] === '--help') return null;
  const options: IndexCliOptions = { url: '', solutions: [], out: 'solution-components.json', resolvedOut: 'resolved-definitions', indexOnly: false, allowPartial: false, tokenEnv: 'DATAVERSE_ACCESS_TOKEN' };
  const seen = new Set<string>();
  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (seen.has(flag)) throw new SafeExportError('Duplicate CLI option'); seen.add(flag);
    if (flag === '--index-only') options.indexOnly = true;
    else if (flag === '--inventory-only') options.inventoryOnly = true;
    else if (flag === '--allow-partial') options.allowPartial = true;
    else if (flag === '--solutions') {
      while (i + 1 < args.length && !args[i + 1].startsWith('--')) options.solutions.push(args[++i]);
      if (!options.solutions.length) throw new SafeExportError('--solutions needs one or more unique names');
    } else {
      const keys = { '--url': 'url', '--out': 'out', '--resolved-out': 'resolvedOut', '--token-env': 'tokenEnv' } as const;
      const key = keys[flag as keyof typeof keys];
      if (!key) throw new SafeExportError('Unknown CLI option');
      const value = args[++i]; if (!value || value.startsWith('--') || !value.trim()) throw new SafeExportError('CLI option requires a value');
      options[key] = value;
    }
  }
  if (!options.url || !options.solutions.length) throw new SafeExportError('--url and --solutions are required');
  return options;
}
export interface RunDependencies { service?: ReadService; metadata?: MetadataService; log?: (message: string) => void }
export async function run(options: IndexCliOptions, dependencies: RunDependencies = {}): Promise<ResolvedSnapshot> {
  // Validate the URL even when a synthetic service is supplied.
  const transport = new DataverseTransport(options.url, environmentTokenProvider(options.tokenEnv));
  const service = dependencies.service ?? transport, metadata = dependencies.metadata ?? new MetadataRepository(transport);
  const snapshot = await captureSnapshot(service, metadata, options.solutions, { indexOnly: options.indexOnly, documentation: !options.inventoryOnly, allowPartial: options.allowPartial });
  if (options.indexOnly) await writeIndex(snapshot, options.out);
  else await writeSnapshot(snapshot, options.resolvedOut, options.out);
  dependencies.log?.(`Exported ${snapshot.index.components.length} unique components; complete: ${snapshot.manifest.complete}`);
  return snapshot;
}
export async function main(args = process.argv.slice(2), dependencies: RunDependencies = {}): Promise<number> {
  try {
    const options = parseIndexArgs(args);
    if (!options) { (dependencies.log ?? console.log)(HELP); return 0; }
    await run(options, { ...dependencies, log: dependencies.log ?? console.log }); return 0;
  } catch (error) { (dependencies.log ?? console.error)(`Dataverse export failed: ${safeErrorMessage(error)}`); return 1; }
}
function isCliEntry(): boolean {
  if (!process.argv[1]) return false;
  try { return import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
}
if (isCliEntry()) main().then(code => { process.exitCode = code; });
