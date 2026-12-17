# onelook-mcp

An [MCP](https://modelcontextprotocol.io) server for [OneLook](https://www.onelook.com), exposing its multi-dictionary definitions, wildcard/spelling-pattern search, reverse dictionary, and rhyme index as tools for LLM agents.

OneLook has no official public API; this server calls the JSON endpoints that onelook.com uses itself, via the direct host `https://api.onelook.com` (also mirrored at `https://www.onelook.com/api`). No API key is needed. Requests are cached in memory for 10 minutes to stay polite.

Field notes on the endpoints and parameters (patterns, relations, usage data, clusters, autocomplete, Spanish) are in [`docs/onelook-api.md`](docs/onelook-api.md).

## Tools

| Tool | What it does |
|---|---|
| `define_word` | Definitions, pronunciation (ARPAbet), and syllable count for a word or spelling pattern. `*` = any run of letters, `?` / `_` = exactly one letter. Falls back to fuzzy/nearby matches. |
| `search_words` | Find words matching a spelling pattern, optionally filtered by meaning (e.g. pattern `bl*` + meaning `snow` → blizzard, black ice, blanket…). |
| `reverse_dictionary` | Describe a meaning/phrase and get words that mean it. Synonyms are marked `(synonym)`. Optional spelling-pattern filter. |
| `find_rhymes` | Perfect rhymes with syllable counts. |

Example calls and output:

```text
define_word { "word": "serendipity" }
→ ### serendipity _(5 syllables, /S EH0 R AH0 N D IH1 P IH0 T IY0/)_
  **noun**
  - The phenomenon of making an unplanned, fortunate discovery...

reverse_dictionary { "description": "a feeling of great happiness" }
→ 1. **rejoicing** _(synonym)_ — (noun) An act of showing joy.
  2. **euphoria** — (noun) An excited state of joy; a feeling of intense happiness.

find_rhymes { "word": "cat" }
→ - that (1 syllable)
  - at (1 syllable)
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

Optional environment variable: `ONELOOK_API_BASE_URL` (defaults to `https://api.onelook.com`).

## Use with OpenCode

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

## Use with Claude Desktop / other MCP clients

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

## Development

```bash
npm run dev    # run from TypeScript sources via tsx
npm test       # unit tests (node:test + tsx)
npm run build  # compile to dist/
```

Layout:

- `src/client.ts` — OneLook API client (query building, timeout, caching, typed errors)
- `src/format.ts` — parsing/formatting of API results into Markdown for LLMs
- `src/index.ts` — MCP server and tool definitions
- `test/` — unit tests with a mocked `fetch`
- `docs/onelook-api.md` — reverse-engineered API reference and expansion notes

## Notes

- The OneLook web pages themselves sit behind a bot challenge; only the JSON API is used here, and it works without authentication.
- `define_word` and `search_words` return results ranked by OneLook; near-matches may appear alongside exact hits.
- This project is unofficial and not affiliated with OneLook or Datamuse.
