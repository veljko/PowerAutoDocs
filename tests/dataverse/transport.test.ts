import { describe, expect, it } from 'vitest';
import { DataverseTransport, environmentTokenProvider } from '../../src/dataverse/transport.js';
import { MetadataRepository } from '../../src/dataverse/metadataRepository.js';
const id = (n: number): string => `11111111-1111-1111-1111-${String(n).padStart(12,'0')}`;
const response = (value: unknown, status = 200, headers?: HeadersInit): Response => new Response(JSON.stringify(value), { status, headers });
describe('read-only Dataverse transport', () => {
  it('enforces HTTPS origin and prevents token forwarding on foreign continuations/redirects', async () => {
    expect(() => new DataverseTransport('http://example.test', () => 'token')).toThrow('HTTPS');
    expect(() => new DataverseTransport('https://user:pass@example.test', () => 'token')).toThrow();
    const requests: string[] = [];
    const fetcher: typeof fetch = async (input, init) => { requests.push(String(input)); expect(init?.method).toBe('GET'); expect(init?.redirect).toBe('manual'); return response({}, 302, { location: 'https://foreign.test/api/data/v9.2/solutions' }); };
    const transport = new DataverseTransport('https://example.test', () => 'token', { fetch: fetcher });
    await expect(transport.get('solutions')).rejects.toThrow('Unsafe');
    expect(requests).toHaveLength(1);
    const paged = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => response({ value: [], '@odata.nextLink': 'https://foreign.test/api/data/v9.2/solutions' }) });
    await expect(paged.list('solutions')).rejects.toThrow('Unsafe');
  });
  it('bounds retry-after and retries only transient HTTP failures', async () => {
    let count = 0;
    const transport = new DataverseTransport('https://example.test', () => 'token', { maxRetryDelayMs: 0, retries: 2, fetch: async () => ++count < 3 ? response({},429,{'retry-after':'0'}) : response({value:[]}) });
    expect(await transport.list('solutions')).toEqual([]); expect(count).toBe(3);
    let denied = 0;
    const noRetry = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => { denied++; return response({secret:'raw'},403); } });
    await expect(noRetry.get('solutions')).rejects.toThrow('HTTP 403'); expect(denied).toBe(1);
  });
  it('validates paging, cycle limits, JSON shape, and cancels timed out calls', async () => {
    let count = 0;
    const pages = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => ++count === 1 ? response({value:[{n:1}], '@odata.nextLink':'https://example.test/api/data/v9.2/solutions?page=2'}) : response({value:[{n:2}]}) });
    expect(await pages.list('solutions')).toEqual([{n:1},{n:2}]);
    const cycle = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => response({value:[], '@odata.nextLink':'https://example.test/api/data/v9.2/solutions'}) });
    await expect(cycle.list('solutions')).rejects.toThrow('cycle');
    const malformed = new DataverseTransport('https://example.test', () => 'token', { fetch: async () => response({value:null}) });
    await expect(malformed.list('solutions')).rejects.toThrow('collection');
    const timeout = new DataverseTransport('https://example.test', () => 'token', { timeoutMs: 5, retries: 0, fetch: async (_input, init) => new Promise((_resolve,reject) => init?.signal?.addEventListener('abort', () => reject(new Error('raw token secret')))) });
    await expect(timeout.get('solutions')).rejects.toThrow('timed out');
  });
  it('stops rather than retrying before a server Retry-After exceeding bounded wait', async () => {
    let calls = 0;
    const transport = new DataverseTransport('https://example.test', () => 'token', { maxRetryDelayMs: 1, fetch: async () => { calls++; return response({}, 429, { 'retry-after': '60' }); } });
    await expect(transport.get('solutions')).rejects.toThrow('retry the export later');
    expect(calls).toBe(1);
  });
  it('missing tokens fail immediately before fetch without transient retries', async () => {
    let providers = 0, calls = 0;
    const transport = new DataverseTransport('https://example.test', () => { providers++; return environmentTokenProvider('TOKEN', {})(); }, { fetch: async () => { calls++; return response({}); } });
    await expect(transport.get('solutions')).rejects.toThrow('token environment variable');
    expect(providers).toBe(1); expect(calls).toBe(0);
  });
  it('reports response-body timeout distinctly from malformed JSON', async () => {
    const transport = new DataverseTransport('https://example.test', () => 'token', { timeoutMs: 5, retries: 0, fetch: async (_input, init) => new Response(new ReadableStream({ start(controller) { init?.signal?.addEventListener('abort', () => controller.error(new Error('raw secret'))); } })) });
    await expect(transport.get('solutions')).rejects.toThrow('response body timed out');
  });
  it('reads token only from supplied env, rejects missing variables without leaking values', () => {
    expect(environmentTokenProvider('TOKEN',{TOKEN:'demo'})()).toBe('demo');
    expect(() => environmentTokenProvider('TOKEN',{})()).toThrow('missing');
    expect(() => environmentTokenProvider('TOKEN',{TOKEN:'demo\nsecret'})()).toThrow('invalid');
  });
});
describe('unpublished metadata repository', () => {
  it('uses documented functions, caches concurrent entity and global parent discovery', async () => {
    const paths: string[] = [];
    const entity = { MetadataId:id(1), LogicalName:'demo_table', SchemaName:'demo_Table', Attributes:[{MetadataId:id(2),LogicalName:'demo_name'}], OneToManyRelationships:[{MetadataId:id(3),SchemaName:'demo_rel',ReferencedEntity:'demo_table',ReferencingEntity:'demo_child'}], ManyToManyRelationships:[] };
    const transport = new DataverseTransport('https://example.test', () => 'token', { fetch: async input => { const url = new URL(String(input)); paths.push(decodeURIComponent(url.pathname)); return response({ EntityMetadata: url.pathname.includes('RetrieveAllEntities') ? [entity] : entity }); } });
    const metadata = new MetadataRepository(transport);
    await Promise.all([metadata.retrieveEntity(id(1)),metadata.retrieveEntity(id(1))]);
    await Promise.all([metadata.retrieveAttribute(id(2)),metadata.retrieveRelationship(id(3))]);
    expect(paths).toHaveLength(2);
    expect(paths.every(p => p.includes('RetrieveAsIfPublished=true'))).toBe(true);
    expect(paths[0]).toContain("EntityFilters'Entity,Attributes,Relationships'");
    expect(paths.every(p => !p.includes('RetrieveAttribute(') && !p.includes('RetrieveRelationship('))).toBe(true);
    await metadata.retrieveEntity('demo_table'); expect(paths).toHaveLength(2);
    await expect(metadata.retrieveAttribute(id(8))).rejects.toThrow('missing');
  });
  it('builds global ID maps once, detecting ambiguous attributes and conflicting relationship identities', async () => {
    let calls = 0;
    const first = { MetadataId: id(1), LogicalName: 'demo_table', SchemaName: 'demo_Table', Attributes: [{ MetadataId: id(2), LogicalName: 'demo_name' }], OneToManyRelationships: [{ MetadataId: id(3), SchemaName: 'demo_rel' }], ManyToManyRelationships: [] };
    const second = { ...first, MetadataId: id(4), LogicalName: 'demo_other', OneToManyRelationships: [{ MetadataId: id(3), SchemaName: 'conflicting_rel' }] };
    const metadata = new MetadataRepository(new DataverseTransport('https://example.test', () => 'token', { fetch: async () => { calls++; return response({ EntityMetadata: [first, second] }); } }));
    await expect(metadata.retrieveAttribute(id(2))).rejects.toThrow('ambiguous');
    await expect(metadata.retrieveAttribute(id(2))).rejects.toThrow('ambiguous');
    await expect(metadata.retrieveRelationship(id(3))).rejects.toThrow('ambiguous');
    await expect(metadata.retrieveRelationship(id(9))).rejects.toThrow('missing');
    expect(calls).toBe(1);
  });
  it('rejects null metadata without silently falling back to published definitions', async () => {
    let count = 0;
    const metadata = new MetadataRepository(new DataverseTransport('https://example.test', () => 'token', { fetch: async () => { count++; return response({EntityMetadata:null}); } }));
    await expect(metadata.retrieveEntity(id(1))).rejects.toThrow('Malformed');
    await expect(metadata.retrieveEntity(id(1))).rejects.toThrow('Malformed'); expect(count).toBe(1);
  });
});
