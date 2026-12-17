export const DEFAULT_BASE_URL = "https://www.onelook.com/api";
const USER_AGENT = "onelook-mcp/0.1.0 (+https://www.onelook.com)";

export interface OneLookEntry {
  word: string;
  score?: number;
  defs?: string[];
  tags?: string[];
  numSyllables?: number;
}

export interface WordSearchParams {
  /** Spelling pattern: exact word, or wildcards `*` (any letters) and `?`/`_` (one letter). */
  sp?: string;
  /** "Means like": words related to this meaning/description. */
  ml?: string;
  /** Sound-alike constraint, e.g. `rhy:<word>`. */
  sl?: string;
  /** Approximate (perfect) rhymes; used together with `sl`. */
  arhy?: "1";
  /** Metadata flags: `d` defs, `s` syllables, `r` pronunciation, `p` parts of speech, `f` frequency. */
  md?: string;
  /** Maximum results requested from the API. */
  max?: number;
  /** Query expansion (`ml` to include the query echo in reverse lookups). */
  qe?: string;
}

export class OneLookError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "OneLookError";
  }
}

export interface OneLookClientOptions {
  baseUrl?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
}

interface CacheEntry {
  expiresAt: number;
  value: OneLookEntry[];
}

export class OneLookClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: OneLookClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.cacheTtlMs = options.cacheTtlMs ?? 10 * 60_000;
    this.maxCacheEntries = options.maxCacheEntries ?? 200;
  }

  async words(params: WordSearchParams, signal?: AbortSignal): Promise<OneLookEntry[]> {
    const query = new URLSearchParams({ v: "ol_gte2" });
    if (params.sp) query.set("sp", params.sp);
    if (params.ml) query.set("ml", params.ml);
    if (params.sl) query.set("sl", params.sl);
    if (params.arhy) query.set("arhy", params.arhy);
    if (params.md) query.set("md", params.md);
    if (params.max !== undefined) query.set("max", String(params.max));
    if (params.qe) query.set("qe", params.qe);

    const url = `${this.baseUrl}/words?${query.toString()}`;
    const cached = this.cache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const body = await this.request(url, signal);
    if (!Array.isArray(body)) {
      throw new OneLookError("OneLook API returned an unexpected response shape.");
    }
    const entries: OneLookEntry[] = body.filter(
      (item): item is OneLookEntry =>
        typeof item === "object" && item !== null && typeof item.word === "string",
    );

    this.store(url, entries);
    return entries;
  }

  private store(url: string, entries: OneLookEntry[]): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(url, { expiresAt: Date.now() + this.cacheTtlMs, value: entries });
  }

  private async request(url: string, externalSignal?: AbortSignal): Promise<unknown> {
    const timeoutSignal = AbortSignal.timeout(this.timeoutMs);
    const signal = externalSignal
      ? AbortSignal.any([externalSignal, timeoutSignal])
      : timeoutSignal;

    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        headers: {
          Accept: "application/json",
          "User-Agent": USER_AGENT,
        },
        signal,
      });
    } catch (error) {
      if (timeoutSignal.aborted) {
        throw new OneLookError(`OneLook request timed out after ${this.timeoutMs}ms.`);
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new OneLookError(`Could not reach OneLook: ${reason}`);
    }

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      const suffix = detail ? `: ${detail.slice(0, 200)}` : "";
      throw new OneLookError(
        `OneLook API responded with HTTP ${response.status}${suffix}`,
        response.status,
      );
    }

    try {
      return await response.json();
    } catch {
      throw new OneLookError("OneLook API returned invalid JSON.");
    }
  }
}
