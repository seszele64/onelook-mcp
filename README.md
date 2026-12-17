# onelook-mcp

An [MCP](https://modelcontextprotocol.io) server for [OneLook](https://www.onelook.com), exposing its multi-dictionary definitions, wildcard/spelling-pattern search, reverse dictionary, thesaurus, rhyme and phonetic indexes, related-word relations, autocomplete, and corpus statistics as tools for LLM agents.

OneLook has no official public API; this server calls the JSON endpoints that onelook.com uses itself, via the direct host `https://api.onelook.com` (also mirrored at `https://www.onelook.com/api`). No API key is needed. Requests are cached in memory for 10 minutes to stay polite.

Field notes on the endpoints and parameters (patterns, relations, usage data, clusters, autocomplete, Spanish) are in [`docs/onelook-api.md`](docs/onelook-api.md).

## Tools

| Tool | What it does |
|---|---|
| `define_word` | Definitions, parts of speech, pronunciation (ARPAbet), and syllable count for a word or spelling pattern. Exact matches are shown first, with non-exact matches under “Related words”. When nothing matches, offers spelling suggestions (did you mean…). Optional `part_of_speech` filter (`adj`, `n`, `v`, `adv`). |
| `search_words` | Find words matching a spelling pattern, optionally filtered by meaning and/or part of speech (e.g. pattern `bl*` + meaning `snow` → blizzard, black ice, blanket…). |
| `reverse_dictionary` | Describe a meaning/phrase and get words that mean it. Synonyms are marked `(synonym)`. Optional spelling-pattern filter and `part_of_speech`. |
| `thesaurus` | Synonyms (`rel_syn`) or antonyms (`rel_ant`) with parts of speech, per-million frequency, optional definitions, and optional `part_of_speech` filter. |
| `find_rhymes` | Perfect rhymes (`rel_rhy`) with syllable counts; set `near: true` for near rhymes (`rel_nry`). |
| `usage_examples` | Example sentences using a word (`rel_wke`) plus a usage timeline: first recorded year, mean usage year, and mentions per million words by decade. Supports optional `part_of_speech`; set `include_timeline: false` to skip the timeline request. |
| `sounds_like` | Search by sound via `sl`: phonetic sound-alikes (`mode: "sounds_like"`, e.g. `fonetic`), near rhymes (`mode: "rhyme"`, `sl=rhy:<word>`), stress patterns (`mode: "stress"`, e.g. `10`), vowel sounds (`mode: "vowel"`, e.g. `ball`), and syllable counts (`mode: "syllables"`, e.g. `3` or `???`). Optional `meaning` and `part_of_speech`; shows syllables, frequency, and definitions. |
| `related_words` | Lexical relations with POS, frequency, and optional definitions: `associated` (`rel_trg`), `nouns_modified_by_adjective` (`rel_jja`), `adjectives_for_noun` (`rel_jjb`), `more_specific` (`rel_spc`), `more_general` (`rel_gen`), `comprises` (`rel_com`), and `part_of` (`rel_par`). |
| `word_suggestions` | Autocomplete (`v=ol_gte2`) or fuzzy “did you mean” suggestions (`fuzzy: true`, `v=ol_gte2_suggest`) from `/sug`, with short glosses. Use for quick spelling help or prefix completion; otherwise `define_word`’s built-in spellcheck fallback is better when definitions are also needed. |
| `word_stats` | Corpus/usage metadata from `md=y` (`year_avg`, `f_lyr`, `f_legal`, `f_etym`, `f_hu`), parts of speech, syllables, pronunciation, and phoneme details from `md=q`/`pronInfo`. |

Every tool accepts an optional `response_format: "json"` (default `"markdown"`) for stable structured output suitable for programmatic consumers; errors are returned as `{ "error": "..." }` tool errors in JSON mode.

All spelling-pattern inputs support OneLook's full pattern syntax: `*` (any run of letters), `?` / `_` (one letter), `#` (consonant), `@` (vowel, including `y`), `,` (alternatives, e.g. `?????,*y*`), `//letters//` (anagram, e.g. `//soulbeat`), `-letters` (exclude), `+letters` (restrict, e.g. `*+ban`), and spaces for phrases.

Output is capped to stay friendly to model context windows: `max_results` defaults to 5 for `define_word`, definitions are truncated at 300 characters each, and total output is bounded with an explicit note when matches are omitted.

Example calls and output:

```text
define_word { "word": "serendipity" }
→ ### serendipity _(noun, 5 syllables, /S EH0 R AH0 N D IH1 P IH0 T IY0/)_
  **noun**
  - The phenomenon of making an unplanned, fortunate discovery...

define_word { "word": "happpy" }
→ No matches found for **happpy**. Did you mean: **happy**?

reverse_dictionary { "description": "a feeling of great happiness" }
→ 1. **rejoicing** _(synonym)_ — (noun) An act of showing joy.
  2. **euphoria** — (noun) An excited state of joy; a feeling of intense happiness.

find_rhymes { "word": "cat" }
→ - flat (1 syllable)
  - brat (1 syllable)

find_rhymes { "word": "happy", "near": true }
→ - fancy (2 syllables)
  - carry (2 syllables)

thesaurus { "word": "happy", "relation": "antonyms", "part_of_speech": "adj" }
→ 1. **sad** _(adjective, verb, noun, 16.4/million)_ — (adjective) (heading) Emotionally negative.
  2. **distressed** _(adjective, verb, 3.3/million)_ — (adjective) Anxious or uneasy.

usage_examples { "word": "serendipity", "max_results": 2 }
→ **Usage timeline for serendipity**
  - First recorded: 1833
  - Mean usage year: 1999
  - Mentions per million words by decade: 1850 0.0, 1900 0.0, 1950 0.1, 2000 0.6, 2010 0.7 (peak: 2010 0.7)

  **Usage examples**
  1. _(noun — Nassim Nicholas Taleb)_ ...you gain exposure to the envelope of **serendipity**.

sounds_like { "mode": "sounds_like", "value": "fonetic", "max_results": 3 }
→ 1. **phonetic** _(adjective, noun, 3 syllables, 2.6/million)_ — (adjective) Relating to the sounds of spoken language.
  2. **phenetic** _(adjective, 3 syllables, 0.1/million)_ — (adjective) (systematics) Of, or relating to, phenetics.
  3. **fanatic** _(noun, adjective, 3 syllables, 1.0/million)_ — (adjective) Fanatical.

related_words { "word": "happy", "relation": "nouns_modified_by_adjective", "max_results": 3 }
→ 1. **life** _(noun, verb, 476.5/million)_ — (noun) (uncountable) The state of organisms preceding their death...
  2. **ending** _(verb, noun, 14.7/million)_ — (noun) A termination or conclusion.
  3. **days** _(noun, adverb, verb, 175.6/million)_ — (noun) A particular time or period...

word_suggestions { "text": "hap", "max_results": 3 }
→ 1. **hapless** — Unfortunate and without luck [unfortunate, unlucky, luckless, ill-fated, ill-starred]
  2. **happy** — Feeling pleasure or _contentment [joyful, cheerful, content, delighted, pleased]
  3. **haphazard** — Random and lacking careful planning [random, aimless, arbitrary, careless, chaotic]

word_stats { "word": "happy" }
→ **Word stats for happy**
  - Parts of speech: adjective, verb, noun
  - Pronunciation: /HH AE1 P IY0/
  - Syllables: 2
  - Phonemes: HH AE P IY
  - Mean usage year: 1959
  - Corpus frequencies: lyrics 45.8/million, legal 4.6/million, etymology 11.0/million, f_hu 270159

define_word { "word": "happy", "response_format": "json" }
→ { "query": "happy", "exact": [...], "related": [...] }
```

## Install & build

Requires Node.js 20+.

```bash
npm install
npm run build
```

Run directly (stdio transport):

```bash
node dist/index.js
```

The build checks that `dist/index.js` starts with `#!/usr/bin/env node` and marks it executable, so the `onelook-mcp` bin works after `npm link` or install. Package metadata (`files`, `bin`, `publishConfig`, `repository`, `prepublishOnly`) is set up for `npm publish`; once published you can run it with:

```bash
npx -y onelook-mcp
```

Optional environment variable: `ONELOOK_API_BASE_URL` (defaults to `https://api.onelook.com`).

## MCP client configuration examples

All examples assume stdio transport. Use an absolute path to `dist/index.js` for a local checkout, or `npx -y onelook-mcp` after publishing.

### OpenCode

Add to `~/.config/opencode/opencode.jsonc`. This setup nests servers under `mcp.servers`:

```jsonc
{
  "mcp": {
    "servers": {
      "onelook": {
        "type": "local",
        "command": ["node", "/root/programming/onelook-mcp/dist/index.js"],
        "disabled": false
      }
    }
  }
}
```

On stock OpenCode the key is just `mcp.onelook` (no `servers` wrapper).

### Claude Desktop

```json
{
  "mcpServers": {
    "onelook": {
      "command": "node",
      "args": ["/root/programming/onelook-mcp/dist/index.js"]
    }
  }
}
```

### Claude Code

```bash
claude mcp add onelook -- node /root/programming/onelook-mcp/dist/index.js
# after publishing:
claude mcp add onelook -- npx -y onelook-mcp
```

### Cursor / Windsurf / VS Code

```json
{
  "mcpServers": {
    "onelook": {
      "command": "npx",
      "args": ["-y", "onelook-mcp"]
    }
  }
}
```

## Development

```bash
npm run dev        # run from TypeScript sources via tsx
npm test           # unit/tool tests (node:test + tsx); live tests are skipped
npm run test:live  # opt-in contract tests against the real OneLook API (LIVE_TESTS=1)
npm run build      # compile to dist/ and verify the executable bin
```

Layout:

- `src/client.ts` — OneLook API client (query building, query-echo filtering, spellcheck, `/sug` suggestions, usage examples/timeline, retry on transient HTTP statuses, timeout, caching, typed errors)
- `src/format.ts` — parsing/formatting of API results into Markdown for LLMs (definitions, meanings, thesaurus/relations, sounds-like, suggestions, usage timeline, word stats; per-definition and total length caps)
- `src/tools/` — one module per tool, sharing common schemas/helpers (`response_format`, errors, registration) in `common.ts`
- `src/index.ts` — MCP server bootstrap and tool registration
- `scripts/ensure-bin.mjs` — post-build shebang check and executable bit for `dist/index.js`
- `test/` — unit tests with a mocked `fetch`, end-to-end tool tests over an in-memory MCP transport, and opt-in `test/live.test.ts` contract tests
- `.github/workflows/ci.yml` — CI (build, tests, and `npm pack --dry-run` on Node 20/22/24)
- `docs/onelook-api.md` — reverse-engineered API reference and expansion notes

## Notes

- The OneLook web pages themselves sit behind a bot challenge; only the JSON API is used here, and it works without authentication.
- Results are ranked by OneLook; `define_word` separates exact hits from related/near matches.
- Requests retry once (with short backoff, honoring `Retry-After` up to 5s) on transient `429`/`502`/`503` responses; other HTTP errors fail fast.
- Usage-example requests omit OneLook's `v` parameter because combining `v=ol_gte2` with `rel_wke` suppresses example results upstream.
- Run `LIVE_TESTS=1 npm test` (or `npm run test:live`) to check the real API shape, including the `rel_wke`/`v` quirk and `/sug`/stats endpoints. These tests are skipped in normal CI runs.
- This project is unofficial and not affiliated with OneLook or Datamuse.
