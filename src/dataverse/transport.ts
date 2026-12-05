import { SafeExportError, safeErrorMessage } from './errors.js';
export type JsonObject = Record<string, unknown>;
export function object(value: unknown): JsonObject {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new SafeExportError('Malformed Dataverse object response');
  return value as JsonObject;
}
export function guid(value: unknown): string {
  if (typeof value !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value) || /^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(value)) throw new SafeExportError('Invalid or empty GUID');
  return value.toLowerCase();
}
export function text(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) throw new SafeExportError('Missing required Dataverse string');
  return value;
}
export const literal = (value: string): string => `'${value.replace(/'/g, "''")}'`;
export type TokenProvider = () => string | Promise<string>;
export function environmentTokenProvider(name = 'DATAVERSE_ACCESS_TOKEN', env: NodeJS.ProcessEnv = process.env): TokenProvider {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new SafeExportError('Invalid token environment variable name');
  return () => {
    const token = env[name]?.trim();
    if (!token || /[\r\n]/.test(token)) throw new SafeExportError('Bearer token environment variable is missing or invalid');
    return token;
  };
}
class RequestFailure extends SafeExportError {}
export interface TransportOptions { fetch?: typeof fetch; timeoutMs?: number; retries?: number; maxRetryDelayMs?: number; maxPages?: number }
export class DataverseTransport {
  readonly baseUrl: URL;
  private readonly fetcher: typeof fetch;
  private readonly timeoutMs: number;
  private readonly retries: number;
  private readonly maxDelay: number;
  private readonly maxPages: number;
  constructor(environmentUrl: string, private readonly token: TokenProvider, options: TransportOptions = {}) {
    let url: URL;
    try { url = new URL(environmentUrl); } catch { throw new SafeExportError('Environment must be an HTTPS origin URL'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !/^\/$/.test(url.pathname)) throw new SafeExportError('Environment must be an HTTPS origin URL');
    this.baseUrl = new URL('/api/data/v9.2/', url);
    this.fetcher = options.fetch ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 30000;
    this.retries = options.retries ?? 3;
    this.maxDelay = options.maxRetryDelayMs ?? 10000;
    this.maxPages = options.maxPages ?? 10000;
    if (!Number.isInteger(this.retries) || this.retries < 0 || this.retries > 10 || !Number.isFinite(this.timeoutMs) || this.timeoutMs <= 0 || !Number.isFinite(this.maxDelay) || this.maxDelay < 0 || !Number.isInteger(this.maxPages) || this.maxPages < 1) throw new SafeExportError('Invalid transport limits');
  }
  private safeUrl(path: string, base = this.baseUrl): URL {
    let url: URL;
    try { url = new URL(path, base); } catch { throw new SafeExportError('Invalid Dataverse continuation or redirect URL'); }
    if (url.origin !== this.baseUrl.origin || url.protocol !== 'https:' || url.username || url.password || url.hash || !url.pathname.startsWith(this.baseUrl.pathname)) throw new SafeExportError('Unsafe Dataverse continuation or redirect URL');
    return url;
  }
  async get(path: string): Promise<JsonObject> {
    const initial = this.safeUrl(path);
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      let bearer: string;
      try { bearer = await this.token(); }
      catch (error) { throw new SafeExportError(error instanceof SafeExportError ? safeErrorMessage(error) : 'Bearer token provider failed; verify token configuration'); }
      if (typeof bearer !== 'string' || !bearer.trim() || /[\r\n]/.test(bearer)) throw new SafeExportError('Bearer token provider returned an invalid token');
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      let delay = Math.min(this.maxDelay, 250 * 2 ** attempt);
      try {
        let url = initial;
        for (let redirects = 0; ; redirects++) {
          let response: Response;
          try {
            response = await this.fetcher(url, { method: 'GET', redirect: 'manual', signal: controller.signal, headers: { Authorization: `Bearer ${bearer}`, Accept: 'application/json', 'OData-Version': '4.0', 'OData-MaxVersion': '4.0', Prefer: 'odata.maxpagesize=5000,odata.include-annotations="Microsoft.Dynamics.CRM.lookuplogicalname,OData.Community.Display.V1.FormattedValue"' } });
          } catch { throw new RequestFailure(controller.signal.aborted ? 'Dataverse request timed out; retry or increase the transport timeout' : 'Dataverse network request failed; check connectivity'); }
          if (response.url) this.safeUrl(response.url);
          if ([301, 302, 303, 307, 308].includes(response.status)) {
            const location = response.headers.get('location');
            await response.body?.cancel();
            if (!location || redirects >= 5) throw new SafeExportError('Invalid or excessive Dataverse redirects');
            url = this.safeUrl(location, url); continue;
          }
          if (!response.ok) {
            const status = response.status;
            const retryAfter = response.headers.get('retry-after');
            await response.body?.cancel();
            if (![429, 502, 503, 504].includes(status) || attempt === this.retries) throw new SafeExportError(`Dataverse request failed (HTTP ${status})`);
            if (retryAfter) {
              const seconds = Number(retryAfter);
              const milliseconds = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now();
              if (Number.isFinite(milliseconds)) {
                if (milliseconds > this.maxDelay) throw new SafeExportError('Dataverse Retry-After exceeds the bounded wait; retry the export later');
                delay = Math.max(0, milliseconds);
              }
            }
            break;
          }
          try { return object(await response.json()); }
          catch {
            if (controller.signal.aborted) throw new RequestFailure('Dataverse response body timed out; retry or increase the transport timeout');
            throw new SafeExportError('Malformed Dataverse JSON response');
          }
        }
      } catch (error) {
        if (!(error instanceof RequestFailure) || attempt === this.retries) throw error;
      } finally { clearTimeout(timer); }
      await new Promise(resolve => setTimeout(resolve, delay));
    }
    throw new SafeExportError('Dataverse retry limit exceeded');
  }
  async list(path: string): Promise<JsonObject[]> {
    const rows: JsonObject[] = [], seen = new Set<string>();
    let next: string | undefined = path;
    while (next !== undefined) {
      const key = this.safeUrl(next).href;
      if (seen.has(key) || seen.size >= this.maxPages) throw new SafeExportError('Dataverse paging cycle or limit exceeded');
      seen.add(key);
      const page = await this.get(key);
      if (!Array.isArray(page.value)) throw new SafeExportError('Malformed Dataverse collection response');
      rows.push(...page.value.map(object));
      const link = page['@odata.nextLink'];
      if (link !== undefined && (typeof link !== 'string' || !link)) throw new SafeExportError('Malformed Dataverse next link');
      next = link as string | undefined;
    }
    return rows;
  }
}
