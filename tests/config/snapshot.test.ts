import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import * as fs from 'fs';
import * as path from 'path';
import { randomUUID } from 'crypto';
import { loadConfig, CONFIG_DEFAULTS } from '../../src/config/loader.js';
let dir: string;
const load = (yaml: string) => { fs.writeFileSync(path.join(dir, 'doc-gen.config.yml'), yaml); return loadConfig(dir); };
beforeEach(() => { dir = path.join(process.cwd(), `.test-snapshot-config-${randomUUID()}`); fs.mkdirSync(dir); vi.spyOn(console, 'log').mockImplementation(() => {}); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });
describe('snapshot config selection', () => {
  it('selects snapshot over default XML input without mutating defaults', () => {
    expect(load('snapshot:\n  path: ./snapshot\n').solutions).toEqual([]);
    expect(CONFIG_DEFAULTS.solutions).toHaveLength(1);
  });
  it('accepts explicit empty solutions and boolean partial opt-in', () => {
    expect(load('solutions: []\nsnapshot:\n  path: ./snapshot\n  allowPartial: true\n').snapshot).toEqual({ path: './snapshot', allowPartial: true });
  });
  it('rejects explicit mixed XML/snapshot sources', () => {
    expect(() => load('solutions:\n  - path: ./xml\n    publisherPrefix: demo\nsnapshot:\n  path: ./snapshot\n')).toThrow(/cannot be mixed/);
  });
  it.each(['null', '[]', 'path: 123', 'path: " "', 'path: ./snapshot\n  allowPartial: "true"'])('rejects malformed snapshot %s', value => {
    expect(() => load(value === 'null' || value === '[]' ? `snapshot: ${value}\n` : `snapshot:\n  ${value}\n`)).toThrow(/snapshot must contain/);
  });
});
