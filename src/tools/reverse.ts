import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatMeaningResults } from "../format.js";
import {
  entrySchema,
  language,
  partOfSpeech,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  versionForLanguage,
} from "./common.js";

export function registerReverseTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "reverse_dictionary",
    {
      title: "Reverse dictionary",
      description:
        "Describe a concept, definition, or phrase and find words that mean it (OneLook reverse dictionary / thesaurus). " +
        "Useful when you know what something is but not the word for it. Synonyms are marked accordingly. " +
        "Optionally boost results toward a topic and choose English or Spanish.",
      inputSchema: {
        description: z
          .string()
          .min(1)
          .describe("Natural-language description of the meaning, e.g. `a feeling of great happiness`."),
        pattern: z
          .string()
          .optional()
          .describe(
            "Optional spelling pattern to restrict results; supports `*`, `?`/`_`, `#`, `@`, `,`, `//anagram//`, `-exclude`, `+letters` (e.g. `bl*`, `?????`).",
          ),
        topics: z
          .string()
          .optional()
          .describe("Optional topic boost, e.g. `Happiness`, `Food`, `Science`."),
        part_of_speech: partOfSpeech,
        language,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Maximum number of words to return (1-50)."),
        include_definitions: z
          .boolean()
          .default(true)
          .describe("Show a short definition for each result."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(1)
          .describe("Definitions to show per result when include_definitions is true (1-10)."),
        response_format: responseFormat,
      },
      outputSchema: {
        description: z.string(),
        pattern: z.string().optional(),
        topics: z.string().optional(),
        part_of_speech: z.string().optional(),
        language: z.string(),
        results: z.array(entrySchema),
      },
      annotations: READ_ONLY,
    },
    async (
      {
        description,
        pattern,
        topics,
        part_of_speech,
        language: lang,
        max_results,
        include_definitions,
        max_definitions,
      },
      extra,
    ) => {
      const entries = await client.words(
        {
          ml: description,
          sp: pattern,
          topics,
          pos: part_of_speech,
          md: "dp",
          max: max_results,
          v: versionForLanguage(lang),
        },
        extra.signal,
      );
      const text =
        entries.length === 0
          ? `No words found matching the description “${description}”.`
          : formatMeaningResults(entries, {
              includeDefinitions: include_definitions,
              maxDefinitions: max_definitions,
            });
      return {
        text,
        data: {
          description,
          pattern,
          topics,
          part_of_speech,
          language: lang,
          results: entries,
        },
      };
    },
  );
}
