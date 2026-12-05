import { describe, expect, it } from 'vitest';
import { resolveMetadataDocumentation } from '../../src/dataverse/metadataDocumentation.js';
import type { DocumentationContext } from '../../src/dataverse/documentationTypes.js';
import type { ResolvedComponentRecordDoc } from '../../src/dataverse/contracts.js';

const id = 'aaaaaaaa-0000-4000-8000-000000000001';
const privilegeId = 'aaaaaaaa-0000-4000-8000-000000000002';
const valueId = 'aaaaaaaa-0000-4000-8000-000000000003';
const role = { roleid: id, name: 'Fictional Reader', iscustomizable: { Value: true }, isautoassigned: 0 };
const env = { environmentvariabledefinitionid: id, schemaname: 'fictional_endpoint', displayname: 'Endpoint', type: 100000005,
  isrequired: false, secretstore: 0, defaultvalue: 'fictional-secret-reference' };
function record(type: number): ResolvedComponentRecordDoc {
  return { componentType: type, componentTypeName: '', objectId: id, name: null, isManaged: false, attributes: {}, resolutionStatus: 'resolved' };
}
function context(get: DocumentationContext['service']['get'], list: DocumentationContext['service']['list']): DocumentationContext {
  const unexpected = async (): Promise<never> => { throw new Error('Unexpected metadata request'); };
  return { service: { get, list }, metadata: { retrieveEntity: unexpected, retrieveAttribute: unexpected, retrieveRelationship: unexpected }, components: [] };
}

describe('metadata documentation GET resolution', () => {
  it('captures raw role grants, names and actual entity privilege bindings with a per-run metadata cache', async () => {
    const paths: string[] = [];
    const ctx = context(async path => {
      paths.push(path);
      if (path.startsWith('roles(')) return role;
      if (path.startsWith('RetrieveRolePrivilegesRole(')) return { RolePrivileges: [{ PrivilegeId: privilegeId, Depth: 'Global' }] };
      if (path.startsWith('RetrieveAllEntities(')) return { EntityMetadata: [{ LogicalName: 'account', Privileges: [{ PrivilegeId: privilegeId, Name: 'prvReadAccount', PrivilegeType: 'Read' }] }] };
      throw new Error('Unexpected GET');
    }, async path => {
      expect(path).toContain('/roleprivileges_association?');
      return [{ privilegeid: privilegeId, name: 'prvReadAccount', accessright: 1 }];
    });
    const doc = await resolveMetadataDocumentation(record(20), ctx);
    expect(doc?.data.definition).toEqual(role);
    expect(doc?.data.rolePrivileges).toEqual([{ PrivilegeId: privilegeId, Depth: 'Global' }]);
    await resolveMetadataDocumentation(record(20), ctx);
    expect(paths.filter(p => p.startsWith('RetrieveAllEntities('))).toHaveLength(1);
    expect(paths.every(p => !/AddPrivileges|ReplacePrivileges|RemovePrivilege/.test(p))).toBe(true);
  });

  it('captures definition and direct value rows without any secret-resolution API', async () => {
    const paths: string[] = [];
    const ctx = context(async path => { paths.push(path); return env; }, async path => {
      paths.push(path); return [{ environmentvariablevalueid: valueId, _environmentvariabledefinitionid_value: id,
        statecode: 0, value: 'fictional-vault-reference' }];
    });
    const doc = await resolveMetadataDocumentation(record(380), ctx);
    expect(doc?.data.definition).toEqual(env);
    expect(paths).toHaveLength(2);
    expect(paths.every(p => p.startsWith('environmentvariable'))).toBe(true);
  });

  it('captures a value-only component with its checked parent definition', async () => {
    const value = { environmentvariablevalueid: id, _environmentvariabledefinitionid_value: valueId, statecode: 0, value: 'fictional' };
    const ctx = context(async path => path.startsWith('environmentvariablevalues(') ? value : { ...env, environmentvariabledefinitionid: valueId }, async () => [value]);
    expect((await resolveMetadataDocumentation(record(381), ctx))?.kind).toBe('environmentVariable');
  });

  it('uses logical template target metadata rather than guessing numeric entity codes', async () => {
    const raw = { templateid: id, title: 'Fictional Notice', languagecode: 1033, templatetypecode: 'fictional_order', iscustomizable: { Value: true }, subject: '', body: '<p>Hello</p>' };
    const ctx = context(async () => raw, async () => []);
    ctx.metadata.retrieveEntity = async name => {
      expect(name).toBe('fictional_order'); return { LogicalName: name, ObjectTypeCode: 12345 };
    };
    expect((await resolveMetadataDocumentation(record(36), ctx))?.data.definition).toEqual(raw);
  });

  it('rejects wrong primary IDs, permission failures, missing grants and unsupported depths', async () => {
    await expect(resolveMetadataDocumentation(record(20), context(async () => ({ ...role, roleid: valueId }), async () => []))).rejects.toThrow('identity');
    await expect(resolveMetadataDocumentation(record(380), context(async () => { throw new Error('HTTP 403'); }, async () => []))).rejects.toThrow('HTTP 403');
    const ctx = context(async path => path.startsWith('roles(') ? role : path.startsWith('RetrieveRole') ? {} : { EntityMetadata: [] }, async () => []);
    await expect(resolveMetadataDocumentation(record(20), ctx)).rejects.toThrow('collection');
    const badDepth = context(async path => path.startsWith('roles(') ? role : path.startsWith('RetrieveRole') ? { RolePrivileges: [{ PrivilegeId: privilegeId, Depth: 'RecordFilter' }] } : { EntityMetadata: [] }, async () => [{ privilegeid: privilegeId, name: 'prvReadAccount' }]);
    await expect(resolveMetadataDocumentation(record(20), badDepth)).rejects.toThrow('depth');
  });

  it('captures published choices with explicit publication provenance and rejects incomplete or wrong-ID metadata', async () => {
    const raw = { MetadataId: id, Name: 'fictional_choice', OptionSetType: 'Picklist', IsGlobal: true, Options: [{ Value: 10 }] };
    const ctx = context(async path => { expect(path).toBe(`GlobalOptionSetDefinitions(${id})`); return raw; }, async () => []);
    expect(await resolveMetadataDocumentation(record(9), ctx)).toEqual({ schemaVersion: 1, kind: 'globalChoice', publicationMode: 'published', data: { definition: raw } });
    await expect(resolveMetadataDocumentation(record(9), context(async () => ({ ...raw, MetadataId: valueId }), async () => []))).rejects.toThrow('identity');
    await expect(resolveMetadataDocumentation(record(9), context(async () => ({ ...raw, Options: undefined }), async () => []))).rejects.toThrow('collection');
    expect(await resolveMetadataDocumentation(record(999), ctx)).toBeUndefined();
  });
});
