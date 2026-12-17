import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatRhymes } from "../format.js";
import {
  entrySchema,
  language,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  versionForLanguage,
} from "./common.js";

export function registerRhymesTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "find_rhymes",
    {
      title: "Find rhymes",
      description:
        "Find words that rhyme with the given word, with syllable counts. " +
        "Returns perfect rhymes by default (e.g. cat → flat, brat, pat); set `near: true` for near rhymes " +
        "(e.g. happy → fancy, carry, nasty).",
      inputSchema: {
        word: z.string().min(1).describe("Word to find rhymes for, e.g. `cat`."),
        near: z
          .boolean()
          .default(false)
          .describe("If true, return near rhymes instead of perfect rhymes."),
        language,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Maximum number of rhymes to return (1-100)."),
        response_format: responseFormat,
      },
      outputSchema: {
        word: z.string(),
        near: z.boolean(),
        language: z.string(),
        results: z.array(entrySchema),
      },
      annotations: READ_ONLY,
    },
    async ({ word, near, language: lang, max_results }, extra) => {
      const entries = await client.words(
        near
          ? { rel_nry: word, md: "ds", max: max_results, v: versionForLanguage(lang) }
          : { rel_rhy: word, md: "ds", max: max_results, v: versionForLanguage(lang) },
        extra.signal,
      );
      const text =
        entries.length === 0
          ? near
            ? `No near rhymes found for **${word}**.`
            : `No rhymes found for **${word}**.`
          : formatRhymes(entries);
      return { text, data: { word, near, language: lang, results: entries } };
    },
  );
}
