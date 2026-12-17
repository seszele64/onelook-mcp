import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatWordStats, wordStatsOf } from "../format.js";
import {
  entrySchema,
  language,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  versionForLanguage,
  wordStatsSchema,
} from "./common.js";

export function registerStatsTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "word_stats",
    {
      title: "Word statistics",
      description:
        "Show corpus/usage statistics for a word from OneLook metadata: mean usage year (`year_avg`), " +
        "lyrics/legal/etymology frequencies, `f_hu`, plus pronunciation, phonemes, syllables, and parts of speech. " +
        "Useful for checking how a word is used across corpora without the full definitions output.",
      inputSchema: {
        word: z.string().min(1).describe("Word to fetch statistics for, e.g. `happy`."),
        language,
        response_format: responseFormat,
      },
      outputSchema: {
        word: z.string(),
        stats: wordStatsSchema.nullable(),
        entry: entrySchema.optional(),
        suggestions: z.array(z.string()).optional(),
      },
      annotations: READ_ONLY,
    },
    async ({ word, language: lang }, extra) => {
      const entries = await client.words(
        { sp: word, md: "dpsrfqy", max: 5, v: versionForLanguage(lang) },
        extra.signal,
      );
      const target = word.trim().toLowerCase();
      const exact = entries.find((entry) => entry.word.trim().toLowerCase() === target);
      if (!exact) {
        const suggestions = /^[A-Za-z]+$/.test(word)
          ? await client.spellcheck(word, 3, extra.signal, lang)
          : [];
        const hint =
          suggestions.length > 0
            ? ` Did you mean: ${suggestions.map((s) => `**${s}**`).join(", ")}?`
            : "";
        return {
          text: `No entry found for **${word}**.${hint}`,
          data: {
            word,
            stats: null,
            suggestions,
          },
        };
      }

      return {
        text: formatWordStats(exact, { word: exact.word }),
        data: {
          word: exact.word,
          stats: wordStatsOf(exact),
          entry: exact,
        },
      };
    },
  );
}
