#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { OneLookClient, OneLookError } from "./client.js";
import { formatDefinitions, formatMeaningResults, formatRhymes } from "./format.js";

const SERVER_NAME = "onelook-mcp";
const SERVER_VERSION = "0.1.0";

export function createServer(client = new OneLookClient({ baseUrl: process.env.ONELOOK_API_BASE_URL })) {
  const server = new McpServer({
    name: SERVER_NAME,
    version: SERVER_VERSION,
  });

  const errorText = (error: unknown): string => {
    if (error instanceof OneLookError) return `OneLook error: ${error.message}`;
    return `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
  };

  server.registerTool(
    "define_word",
    {
      title: "Define word",
      description:
        "Look up a word's definitions, pronunciations, and syllable counts from OneLook (which aggregates many dictionaries). " +
        "Accepts an exact word, or a OneLook spelling pattern where `*` matches any run of letters and `?` or `_` matches exactly one letter " +
        "(e.g. `bl?ck`, `happy*`, `*ness`). Nearby/fuzzy matches are returned when there is no exact hit.",
      inputSchema: {
        word: z
          .string()
          .min(1)
          .describe("Word or spelling pattern to look up (supports `*` and `?`/`_` wildcards)."),
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Maximum number of matching words to return (1-50)."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(5)
          .describe("Maximum number of definitions to show per word (1-50)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ word, max_results, max_definitions }, extra) => {
      try {
        const entries = await client.words(
          { sp: word, md: "dsr", max: max_results },
          extra.signal,
        );
        const text =
          entries.length === 0
            ? `No matches found for **${word}**. Check the spelling or try a wildcard pattern.`
            : formatDefinitions(entries, { maxDefinitions: max_definitions });
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: errorText(error) }] };
      }
    },
  );

  server.registerTool(
    "search_words",
    {
      title: "Search words by pattern and meaning",
      description:
        "Find words matching a OneLook spelling pattern, optionally narrowed by meaning. " +
        "Pattern syntax: `*` matches any run of letters, `?` or `_` matches exactly one letter; use spaces for phrases " +
        "(e.g. `bl*` with meaning `snow` finds blizzard, black ice, blanket, …; `?????,*y*` style patterns are also supported).",
      inputSchema: {
        pattern: z
          .string()
          .min(1)
          .describe("OneLook spelling pattern, e.g. `bl?ck`, `*ness`, `blue*`, or `*` combined with a meaning."),
        meaning: z
          .string()
          .optional()
          .describe("Optional meaning/description that matches must be related to (reverse-dictionary filter)."),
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
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ pattern, meaning, max_results, max_definitions }, extra) => {
      try {
        const entries = await client.words(
          { sp: pattern, ml: meaning, md: "d", max: max_results },
          extra.signal,
        );
        const label = meaning ? `pattern **${pattern}** meaning “${meaning}”` : `pattern **${pattern}**`;
        const text =
          entries.length === 0
            ? `No words found for ${label}.`
            : formatDefinitions(entries, { maxDefinitions: max_definitions });
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: errorText(error) }] };
      }
    },
  );

  server.registerTool(
    "reverse_dictionary",
    {
      title: "Reverse dictionary",
      description:
        "Describe a concept, definition, or phrase and find words that mean it (OneLook reverse dictionary / thesaurus). " +
        "Useful when you know what something is but not the word for it. Synonyms are marked accordingly.",
      inputSchema: {
        description: z
          .string()
          .min(1)
          .describe("Natural-language description of the meaning, e.g. `a feeling of great happiness`."),
        pattern: z
          .string()
          .optional()
          .describe("Optional spelling pattern to restrict results, e.g. `bl*` or `?????`."),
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
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (
      { description, pattern, max_results, include_definitions, max_definitions },
      extra,
    ) => {
      try {
        const entries = await client.words(
          { ml: description, sp: pattern, md: "d", max: max_results },
          extra.signal,
        );
        const text =
          entries.length === 0
            ? `No words found matching the description “${description}”.`
            : formatMeaningResults(entries, {
                includeDefinitions: include_definitions,
                maxDefinitions: max_definitions,
              });
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: errorText(error) }] };
      }
    },
  );

  server.registerTool(
    "find_rhymes",
    {
      title: "Find rhymes",
      description:
        "Find words that rhyme with a given English word, with syllable counts (via OneLook's rhyme index).",
      inputSchema: {
        word: z.string().min(1).describe("Word to find rhymes for, e.g. `cat`."),
        max_results: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Maximum number of rhymes to return (1-100)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ word, max_results }, extra) => {
      try {
        const entries = await client.words(
          { arhy: "1", sl: word, md: "ds", max: max_results },
          extra.signal,
        );
        const text =
          entries.length === 0
            ? `No rhymes found for **${word}**.`
            : formatRhymes(entries);
        return { content: [{ type: "text", text }] };
      } catch (error) {
        return { isError: true, content: [{ type: "text", text: errorText(error) }] };
      }
    },
  );

  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_NAME} v${SERVER_VERSION} running on stdio`);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}
