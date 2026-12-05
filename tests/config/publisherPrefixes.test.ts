import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dump } from 'js-yaml';
import { loadConfig } from '../../src/config/loader.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'padocs-prefix-config-')); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); vi.restoreAllMocks(); });
function load(prefixes: unknown, legacy?: string) {
  writeFileSync(join(dir, 'doc-gen.config.yml'), dump({ solutions: [{ path: './fictional', publisherPrefixes: prefixes, publisherPrefix: legacy }] }));
  return loadConfig(dir);
}

describe('publisherPrefixes configuration', () => {
  it('accepts a plural-only entry, normalizes and deduplicates it without a missing-prefix warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const config = load([' SoL1 ', 'sol2', 'SOL1']);
    expect(config.solutions[0].publisherPrefixes).toEqual(['sol1', 'sol2']);
    expect(warn).not.toHaveBeenCalled();
  });

  it('preserves the legacy field while an explicit plural list selects different prefixes', () => {
    const config = load(['sol1', 'sol2'], 'legacy');
    expect(config.solutions[0]).toMatchObject({ publisherPrefix: 'legacy', publisherPrefixes: ['sol1', 'sol2'] });
  });

  it.each([null, [], 'sol1,sol2', [null], [''], ['  '], ['sol1_'], ['sol1', 2]])('rejects invalid plural input %j', prefixes => {
    expect(() => load(prefixes)).toThrow('publisherPrefixes must be a nonempty array');
  });

  it('keeps legacy single-prefix configurations working without inventing a plural list', () => {
    writeFileSync(join(dir, 'doc-gen.config.yml'), dump({ solutions: [{ path: './fictional', publisherPrefix: 'sol1' }] }));
    const entry = loadConfig(dir).solutions[0];
    expect(entry.publisherPrefix).toBe('sol1');
    expect(entry.publisherPrefixes).toBeUndefined();
  });
});
