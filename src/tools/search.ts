import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatDefinitions } from "../format.js";
import { PATTERN_HELP, partOfSpeech, READ_ONLY, registerSafeTool, responseFormat } from "./common.js";

export function registerSearchTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "search_words",
    {
      title: "Search words by pattern and meaning",
      description:
        "Find words matching a OneLook spelling pattern, optionally narrowed by meaning. " +
        PATTERN_HELP +
        " Combine with meaning like OneLook's `pattern:meaning` search (e.g. `bl*` + meaning `snow` finds blizzard, black ice, blanket…).",
      inputSchema: {
        pattern: z
          .string()
          .min(1)
          .describe("OneLook spelling pattern, e.g. `bl?ck`, `*ness`, `blue*`, `@bout`, `//soulbeat`."),
        meaning: z
          .string()
          .optional()
          .describe("Optional meaning/description that matches must be related to (reverse-dictionary filter)."),
        part_of_speech: partOfSpeech,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximum number of words to return (1-50)."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(2)
          .describe("Maximum number of definitions to show per word (1-50)."),
        response_format: responseFormat,
      },
      annotations: READ_ONLY,
    },
    async ({ pattern, meaning, part_of_speech, max_results, max_definitions }, extra) => {
      const entries = await client.words(
        { sp: pattern, ml: meaning, pos: part_of_speech, md: "dp", max: max_results },
        extra.signal,
      );
      const label = meaning ? `pattern **${pattern}** meaning “${meaning}”` : `pattern **${pattern}**`;
      const text =
        entries.length === 0
          ? `No words found for ${label}. Try a broader pattern or loosen the meaning.`
          : formatDefinitions(entries, { maxDefinitions: max_definitions });
      return {
        text,
        data: { pattern, meaning, part_of_speech, results: entries },
      };
    },
  );
}
