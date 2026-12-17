export const DEFAULT_BASE_URL = "https://api.onelook.com";
const USER_AGENT = "onelook-mcp/0.1.0 (+https://www.onelook.com)";

export interface OneLookEntry {
  word: string;
  score?: number;
  defs?: string[];
  tags?: string[];
  numSyllables?: number;
}

export interface WordSearchParams {
  /**
   * Spelling pattern: exact word, or OneLook pattern operators
   * `*` (any letters), `?`/`_` (one letter), `#` (consonant), `@` (vowel),
   * `,` (OR), `//…//` (anagram), `-letters` (exclude), `+letters` (restrict).
   */
  sp?: string;
  /** "Means like": words related to this meaning/description. */
  ml?: string;
  /** Sound-alike constraint, e.g. `rhy:<word>`, `stress:10`, `pp:???`, `vowels:ball`, or plain text. */
  sl?: string;
  /** Part-of-speech preference/filter: `adj`, `n`, `v`, `adv`. */
  pos?: string;
  /** Perfect rhymes for this word (Datamuse-compatible relation). */
  rel_rhy?: string;
  /** Near rhymes for this word. */
  rel_nry?: string;
  /** Approximate rhymes; legacy alternative to `rel_rhy`, used together with `sl`. */
  arhy?: "1";
  /** Metadata flags: `d` defs, `s` syllables, `r` pronunciation, `p` parts of speech, `f` frequency. */
  md?: string;
  /** Maximum results requested from the API. */
  max?: number;
  /** Query expansion (`ml` to include the query echo in reverse lookups). */
  qe?: string;
  /** Tracking/feature key, e.g. `olt_spellcheck` for spelling suggestions. */
  k?: string;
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
    if (params.pos) query.set("pos", params.pos);
    if (params.rel_rhy) query.set("rel_rhy", params.rel_rhy);
    if (params.rel_nry) query.set("rel_nry", params.rel_nry);
    if (params.arhy) query.set("arhy", params.arhy);
    if (params.md) query.set("md", params.md);
    if (params.max !== undefined) query.set("max", String(params.max));
    if (params.qe) query.set("qe", params.qe);
    if (params.k) query.set("k", params.k);

    const url = `${this.baseUrl}/words?${query.toString()}`;
    const cached = this.cache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }

    const body = await this.request(url, signal);
    if (!Array.isArray(body)) {
      throw new OneLookError("OneLook API returned an unexpected response shape.");
    }
    const entries: OneLookEntry[] = body
      .filter(
        (item): item is OneLookEntry =>
          typeof item === "object" && item !== null && typeof item.word === "string",
      )
      // `qe=...` responses begin with an echo of the query tagged "query"; callers never want it.
      .filter((entry) => !(entry.tags?.includes("query") ?? false));

    this.store(url, entries);
    return entries;
  }

  /**
   * Ask OneLook for spelling suggestions for a word. Returns suggested words
   * (excluding the input itself) ranked by the API.
   */
  async spellcheck(word: string, max = 3, signal?: AbortSignal): Promise<string[]> {
    const entries = await this.words(
      { sp: word, k: "olt_spellcheck", max },
      signal,
    );
    const needle = word.trim().toLowerCase();
    const seen = new Set<string>();
    const suggestions: string[] = [];
    for (const entry of entries) {
      const candidate = entry.word.trim();
      const key = candidate.toLowerCase();
      if (!candidate || key === needle || seen.has(key)) continue;
      seen.add(key);
      suggestions.push(candidate);
    }
    return suggestions;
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
