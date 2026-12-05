import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeMixedPublisherSolution } from '../fixtures/mixedPublisherSolution.js';
import { aConfig } from '../fixtures/config.js';
import { parseSolution } from '../../src/parsers/solutionParser.js';
import { parseSecurityRoles } from '../../src/parsers/securityRoleParser.js';
import { parseGlobalChoices } from '../../src/parsers/globalChoiceParser.js';
import { parseModelDrivenApps } from '../../src/parsers/modelDrivenAppParser.js';

let dir: string;
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'padocs-mixed-prefix-')); writeMixedPublisherSolution(dir); });
afterEach(() => { rmSync(dir, { recursive: true, force: true }); });
const prefixes = ['sol1', 'SOL2'];

describe('mixed publisher XML parsing', () => {
  it('retains a cross-prefix custom relationship without treating sol10 as sol1', () => {
    const tables = parseSolution(dir, aConfig(), prefixes);
    expect(tables).toHaveLength(3);
    expect(tables.find(t => t.logicalName === 'sol2_child')?.relationships.map(r => r.name)).toEqual(['sol2_parent_child']);
  });

  it('includes privileges from either prefix but excludes other publishers and standard entities', () => {
    const roles = parseSecurityRoles(dir, prefixes);
    expect(roles[0].privileges.map(p => p.entityLogicalName).sort()).toEqual(['sol1_parent', 'sol2_child']);
  });

  it('includes choices from both publishers exactly once', () => {
    expect(parseGlobalChoices(dir, ['sol1', 'sol2', 'SOL1']).map(c => c.schemaName)).toEqual(['sol1_priority', 'sol2_priority']);
  });

  it('classifies both publishers as custom app entities while retaining other entities separately', () => {
    const app = parseModelDrivenApps(dir, prefixes)[0];
    expect(app.customEntities).toEqual(['SoL2_Child', 'sol1_Parent']);
    expect(app.standardEntities).toEqual(['account', 'sol10_Other']);
  });

  it('retains the legacy single-prefix filter', () => {
    expect(parseSecurityRoles(dir, 'sol1')[0].privileges.map(p => p.entityLogicalName)).toEqual(['sol1_parent']);
    expect(parseGlobalChoices(dir, 'sol1').map(c => c.schemaName)).toEqual(['sol1_priority']);
    expect(parseModelDrivenApps(dir, 'sol1')[0].customEntities).toEqual(['sol1_Parent']);
  });
});
