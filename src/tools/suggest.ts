import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatSuggestions } from "../format.js";
import { READ_ONLY, registerSafeTool, responseFormat } from "./common.js";

export function registerSuggestTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "word_suggestions",
    {
      title: "Word suggestions / autocomplete",
      description:
        "Get autocomplete or spelling suggestions from OneLook's `/sug` index. " +
        "Use `fuzzy: false` (default) for prefix completion (e.g. `hap` → hapless, happy, haphazard), " +
        "or `fuzzy: true` for “did you mean” suggestions on misspellings (e.g. `happpy` → happy). " +
        "Each suggestion includes a short gloss but not full definitions; call `define_word` for those. " +
        "Prefer this for quick spelling help or autocomplete; `define_word` also falls back to spellcheck suggestions " +
        "when a lookup has no matches, which is usually better when you also need definitions.",
      inputSchema: {
        text: z
          .string()
          .min(1)
          .describe("Prefix or possibly misspelled text, e.g. `hap`, `happy birthday`, or `happpy`."),
        fuzzy: z
          .boolean()
          .default(false)
          .describe(
            "If true, use fuzzy “did you mean” suggestions (`v=ol_gte2_suggest`) instead of prefix autocomplete.",
          ),
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Maximum number of suggestions to return (1-50)."),
        response_format: responseFormat,
      },
      annotations: READ_ONLY,
    },
    async ({ text, fuzzy, max_results }, extra) => {
      const suggestions = await client.suggest(
        text,
        { fuzzy, max: max_results },
        extra.signal,
      );
      return {
        text: formatSuggestions(suggestions, { text }),
        data: {
          text,
          fuzzy,
          suggestions,
        },
      };
    },
  );
}
