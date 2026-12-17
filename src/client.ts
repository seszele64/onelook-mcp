import { setTimeout as sleep } from "node:timers/promises";

export const DEFAULT_BASE_URL = "https://api.onelook.com";
const USER_AGENT = "onelook-mcp/0.3.0 (+https://www.onelook.com)";
const RETRYABLE_STATUSES = new Set([429, 502, 503]);
const MAX_RETRY_AFTER_MS = 5_000;

export interface PronInfo {
  word?: string;
  phones?: string[];
  segments?: Array<{ start: number; end: number; phones: string[] }>;
}

export interface OneLookEntry {
  word: string;
  score?: number;
  defs?: string[];
  tags?: string[];
  numSyllables?: number;
  pronInfo?: PronInfo;
}

export interface OneLookSuggestion {
  word: string;
  score?: number;
  defs?: string[];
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
  /** Language index override (`v` param). Omit/`ol_gte2` for English, `es` for Spanish. */
  v?: string;
  /** Optional topic boost used with `ml` (e.g. `Happiness`). */
  topics?: string;
  /** Synonyms of this word (Datamuse-compatible relation). */
  rel_syn?: string;
  /** Antonyms of this word. */
  rel_ant?: string;
  /** Usage examples in sentences (entries encoded as `q:<pos>:<source>:<sentence>`). */
  rel_wke?: string;
  /** Perfect rhymes for this word. */
  rel_rhy?: string;
  /** Near rhymes for this word. */
  rel_nry?: string;
  /** Associated words / triggers for this word. */
  rel_trg?: string;
  /** Nouns commonly modified by this adjective. */
  rel_jja?: string;
  /** Adjectives commonly used to modify this noun. */
  rel_jjb?: string;
  /** More specific terms (hyponyms/related). */
  rel_spc?: string;
  /** More general terms (hypernyms/related). */
  rel_gen?: string;
  /** Things this word comprises / is made of. */
  rel_com?: string;
  /** Wholes or groups this word is part of. */
  rel_par?: string;
  /** Homophones (words that sound the same). */
  rel_hom?: string;
  /** Consonant-match words. */
  rel_cns?: string;
  /** Concept cluster id for `rel_cls`. */
  rel_cls?: string;
  /** Randomize cluster results (`rand=1`). */
  rand?: string;
  /** Approximate rhymes; legacy alternative to `rel_rhy`, used together with `sl`. */
  arhy?: "1";
  /** Metadata flags: `d` defs, `s` syllables, `r` pronunciation, `p` parts of speech, `f` frequency, `x` relation JSON. */
  md?: string;
  /** Maximum results requested from the API. */
  max?: number;
  /** Query expansion (`ml` to include the query echo in reverse lookups; `rel_wke` for timeline data). */
  qe?: string;
  /** Tracking/feature key, e.g. `olt_spellcheck` for spelling suggestions. */
  k?: string;
  /** Usage-example normalization toggle (`1` disables normalization). */
  nonorm?: "1";
  /** Usage-example reference corpus (`wmd` for the timeline request). */
  relref?: string;
}

export interface UsageExample {
  kind: string;
  pos?: string;
  source?: string;
  /** Sentence with `<b>…</b>` converted to Markdown `**…**` and HTML entities decoded. */
  sentence: string;
}

export interface UsageTimeline {
  word?: string;
  /** Mentions per million words, keyed by decade (`pre_1800`, `1800` … `2010`, `_TOTAL_`). */
  probs?: Record<string, number>;
  meanYear?: number;
  firstYear?: number;
  firstYear5Books?: number;
  raw: Record<string, unknown>;
}

export interface UsageExamplesResult {
  examples: UsageExample[];
  timeline?: UsageTimeline;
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
  /** Number of retries for transient HTTP statuses (429/502/503). Defaults to 1. */
  maxRetries?: number;
  /** Base delay before a retry, in milliseconds. Defaults to 300. */
  retryDelayMs?: number;
}

interface CacheEntry {
  expiresAt: number;
  value: unknown;
}

export class OneLookClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly timeoutMs: number;
  private readonly cacheTtlMs: number;
  private readonly maxCacheEntries: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly cache = new Map<string, CacheEntry>();

  constructor(options: OneLookClientOptions = {}) {
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.timeoutMs = options.timeoutMs ?? 20_000;
    this.cacheTtlMs = options.cacheTtlMs ?? 10 * 60_000;
    this.maxCacheEntries = options.maxCacheEntries ?? 200;
    this.maxRetries = options.maxRetries ?? 1;
    this.retryDelayMs = options.retryDelayMs ?? 300;
  }

  async words(params: WordSearchParams, signal?: AbortSignal): Promise<OneLookEntry[]> {
    const query = new URLSearchParams({ v: params.v ?? "ol_gte2" });
    if (params.sp) query.set("sp", params.sp);
    if (params.ml) query.set("ml", params.ml);
    if (params.sl) query.set("sl", params.sl);
    if (params.pos) query.set("pos", params.pos);
    if (params.topics) query.set("topics", params.topics);
    if (params.rel_syn) query.set("rel_syn", params.rel_syn);
    if (params.rel_ant) query.set("rel_ant", params.rel_ant);
    if (params.rel_wke) query.set("rel_wke", params.rel_wke);
    if (params.rel_rhy) query.set("rel_rhy", params.rel_rhy);
    if (params.rel_nry) query.set("rel_nry", params.rel_nry);
    if (params.rel_trg) query.set("rel_trg", params.rel_trg);
    if (params.rel_jja) query.set("rel_jja", params.rel_jja);
    if (params.rel_jjb) query.set("rel_jjb", params.rel_jjb);
    if (params.rel_spc) query.set("rel_spc", params.rel_spc);
    if (params.rel_gen) query.set("rel_gen", params.rel_gen);
    if (params.rel_com) query.set("rel_com", params.rel_com);
    if (params.rel_par) query.set("rel_par", params.rel_par);
    if (params.rel_hom) query.set("rel_hom", params.rel_hom);
    if (params.rel_cns) query.set("rel_cns", params.rel_cns);
    if (params.rel_cls) query.set("rel_cls", params.rel_cls);
    if (params.rand) query.set("rand", params.rand);
    if (params.arhy) query.set("arhy", params.arhy);
    if (params.md) query.set("md", params.md);
    if (params.max !== undefined) query.set("max", String(params.max));
    if (params.qe) query.set("qe", params.qe);
    if (params.k) query.set("k", params.k);
    if (params.nonorm) query.set("nonorm", params.nonorm);
    if (params.relref) query.set("relref", params.relref);

    const url = `${this.baseUrl}/words?${query.toString()}`;
    const body = await this.fetchJson(url, "OneLook API returned an unexpected response shape.", signal);
    if (!Array.isArray(body)) {
      throw new OneLookError("OneLook API returned an unexpected response shape.");
    }
    return body
      .filter(
        (item): item is OneLookEntry =>
          typeof item === "object" && item !== null && typeof (item as OneLookEntry).word === "string",
      )
      // `qe=...` responses begin with an echo of the query tagged "query"; callers never want it.
      .filter((entry) => !(entry.tags?.includes("query") ?? false));
  }

  /**
   * Ask OneLook for spelling suggestions for a word. Returns suggested words
   * (excluding the input itself) ranked by the API.
   */
  async spellcheck(
    word: string,
    max = 3,
    signal?: AbortSignal,
    language?: "en" | "es",
  ): Promise<string[]> {
    const entries = await this.words(
      { sp: word, k: "olt_spellcheck", max, v: language === "es" ? "es" : undefined },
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

  /**
   * Autocomplete / fuzzy suggestions from OneLook's `/sug` endpoint.
   * With `fuzzy: true`, asks for "did you mean" style suggestions (`v=ol_gte2_suggest`).
   */
  async suggest(
    text: string,
    options: { fuzzy?: boolean; max?: number; language?: "en" | "es" } = {},
    signal?: AbortSignal,
  ): Promise<OneLookSuggestion[]> {
    const version =
      options.language === "es"
        ? options.fuzzy
          ? "es_suggest"
          : "es"
        : options.fuzzy
          ? "ol_gte2_suggest"
          : "ol_gte2";
    const query = new URLSearchParams({
      v: version,
      s: text,
    });
    if (options.max !== undefined) query.set("max", String(options.max));

    const url = `${this.baseUrl}/sug?${query.toString()}`;
    const body = await this.fetchJson(url, "OneLook suggestions returned an unexpected response shape.", signal);
    if (!Array.isArray(body)) {
      throw new OneLookError("OneLook suggestions returned an unexpected response shape.");
    }
    return body.filter(
      (item): item is OneLookSuggestion =>
        typeof item === "object" && item !== null && typeof (item as OneLookSuggestion).word === "string",
    );
  }

  /**
   * Fetch usage examples (via `rel_wke`) and, unless disabled, a usage timeline
   * (first year, mean usage year, mentions per million per decade).
   */
  async usageExamples(
    word: string,
    options: { max?: number; pos?: string; includeTimeline?: boolean; language?: "en" | "es" } = {},
    signal?: AbortSignal,
  ): Promise<UsageExamplesResult> {
    const max = options.max ?? 5;
    const includeTimeline = options.includeTimeline ?? true;
    // Note: sending `v=ol_gte2` alongside `rel_wke` makes OneLook return no examples,
    // so usage-example requests intentionally omit the version parameter.
    const query = new URLSearchParams({
      // Multi-word queries use underscores in rel_wke (e.g. `ice_cream`).
      rel_wke: word.trim().replace(/\s+/g, "_"),
      // With qe=rel_wke the response includes the query echo as one result, so request one extra.
      max: String(includeTimeline ? max + 1 : max),
    });
    if (options.pos) query.set("pos", options.pos);
    // English usage examples must omit `v` (v=ol_gte2 suppresses rel_wke results),
    // while Spanish requires `v=es`.
    if (options.language === "es") query.set("v", "es");
    if (includeTimeline) {
      query.set("qe", "rel_wke");
      query.set("md", "x");
      query.set("nonorm", "1");
      query.set("relref", "wmd");
    }

    const url = `${this.baseUrl}/words?${query.toString()}`;
    const body = await this.fetchJson(url, "OneLook API returned an unexpected response shape.", signal);
    if (!Array.isArray(body)) {
      throw new OneLookError("OneLook API returned an unexpected response shape.");
    }

    let timeline: UsageTimeline | undefined;
    const examples: UsageExample[] = [];
    for (const item of body) {
      if (typeof item !== "object" || item === null || typeof item.word !== "string") continue;
      const entry = item as OneLookEntry;
      const isEcho = entry.tags?.includes("query") ?? false;
      if (isEcho) {
        const relTag = entry.tags?.find((tag) => tag.startsWith("rel:"));
        if (relTag && includeTimeline) {
          timeline = parseTimeline(relTag.slice("rel:".length));
        }
        continue;
      }
      const example = parseUsageExample(entry.word);
      if (example) examples.push(example);
    }

    return { examples: examples.slice(0, max), timeline };
  }

  private async fetchJson(
    url: string,
    shapeError: string,
    signal?: AbortSignal,
  ): Promise<unknown> {
    const cached = this.cache.get(url);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
    const body = await this.request(url, signal);
    if (typeof body !== "object" || body === null) {
      throw new OneLookError(shapeError);
    }
    this.store(url, body);
    return body;
  }

  private store(url: string, value: unknown): void {
    if (this.cache.size >= this.maxCacheEntries) {
      const oldestKey = this.cache.keys().next().value;
      if (oldestKey !== undefined) this.cache.delete(oldestKey);
    }
    this.cache.set(url, { expiresAt: Date.now() + this.cacheTtlMs, value });
  }

  private async request(url: string, externalSignal?: AbortSignal): Promise<unknown> {
    for (let attempt = 0; ; attempt++) {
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
        if (RETRYABLE_STATUSES.has(response.status) && attempt < this.maxRetries) {
          const retryAfterMs = parseRetryAfter(response.headers.get("retry-after"));
          const delayMs = retryAfterMs ?? this.retryDelayMs * (attempt + 1);
          await response.text().catch(() => "");
          await this.backoff(delayMs, externalSignal);
          continue;
        }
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

  private async backoff(ms: number, signal?: AbortSignal): Promise<void> {
    const delay = Math.min(Math.max(ms, 0), MAX_RETRY_AFTER_MS);
    try {
      await sleep(delay, undefined, { signal });
    } catch {
      throw new OneLookError("OneLook request was aborted.");
    }
  }
}

function parseRetryAfter(header: string | null): number | undefined {
  if (!header) return undefined;
  const seconds = Number(header);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, MAX_RETRY_AFTER_MS);
  }
  return undefined;
}

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&colon;/g, ":")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&nbsp;/g, " ");
}

function parseUsageExample(raw: string): UsageExample | undefined {
  const match = /^([a-zA-Z]):([^:]*):([^:]*):(.*)$/s.exec(raw);
  if (!match) return undefined;
  const [, kind, pos, source, sentence] = match;
  return {
    kind: kind.toLowerCase(),
    pos: pos ? pos.toLowerCase() : undefined,
    source: source ? decodeHtmlEntities(source) : undefined,
    sentence: decodeHtmlEntities(sentence)
      .replace(/<\/?b>/gi, "**")
      .trim(),
  };
}

function parseTimeline(json: string): UsageTimeline | undefined {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return undefined;
  }
  if (typeof parsed !== "object" || parsed === null) return undefined;
  const data = parsed as Record<string, unknown>;
  const probs =
    typeof data.probs === "object" && data.probs !== null
      ? (data.probs as Record<string, number>)
      : undefined;
  return {
    word: typeof data.word === "string" ? data.word : undefined,
    probs,
    meanYear: typeof data.mean_year === "number" ? data.mean_year : undefined,
    firstYear: typeof data.first_year === "number" ? data.first_year : undefined,
    firstYear5Books:
      typeof data.first_year_5books === "number" ? data.first_year_5books : undefined,
    raw: data,
  };
}
