#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { OneLookClient, OneLookError } from "./client.js";
import { formatDefinitions, formatMeaningResults, formatRhymes } from "./format.js";

const SERVER_NAME = "onelook-mcp";
const SERVER_VERSION = "0.1.0";

const PATTERN_HELP =
  "Pattern syntax: `*` matches any run of letters (including zero), `?` or `_` matches exactly one letter, " +
  "`#` matches any consonant, `@` matches any vowel (including y), `,` combines alternative patterns " +
  "(e.g. `?????,*y*`), `//letters//` unscrambles anagrams (e.g. `//soulbeat`, `re//teeprsn`), " +
  "`-letters` at the end excludes those letters (e.g. `sp???-ei`), `+letters` at the end restricts to those letters " +
  "(e.g. `*+ban`), and `**word**` matches phrases containing the word. Spaces match phrases (e.g. `ice *`).";

const partOfSpeech = z
  .enum(["adj", "n", "v", "adv"])
  .optional()
  .describe(
    "Part-of-speech filter/preference: `adj` (adjective), `n` (noun), `v` (verb), or `adv` (adverb).",
  );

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
        "Look up a word's definitions, pronunciations, syllable counts, and parts of speech from OneLook " +
        "(which aggregates many dictionaries). " +
        PATTERN_HELP +
        " When the exact word is not found, spelling suggestions are offered; near matches are listed under “Related words”.",
      inputSchema: {
        word: z
          .string()
          .min(1)
          .describe("Word or OneLook spelling pattern to look up (supports `*`, `?`/`_`, `#`, `@`, `,`, `//`, `-`, `+`)."),
        part_of_speech: partOfSpeech,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(5)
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
    async ({ word, part_of_speech, max_results, max_definitions }, extra) => {
      try {
        const entries = await client.words(
          { sp: word, pos: part_of_speech, md: "dsrp", max: max_results },
          extra.signal,
        );
        if (entries.length === 0) {
          let text = `No matches found for **${word}**.`;
          if (/^[A-Za-z]+$/.test(word)) {
            const suggestions = await client.spellcheck(word, 3, extra.signal);
            text +=
              suggestions.length > 0
                ? ` Did you mean: ${suggestions.map((s) => `**${s}**`).join(", ")}?`
                : " Check the spelling or try a wildcard pattern.";
          } else {
            text += " Check the pattern syntax or try a broader pattern.";
          }
          return { content: [{ type: "text", text }] };
        }

        const target = word.trim().toLowerCase();
        const exact = entries.filter((entry) => entry.word.trim().toLowerCase() === target);
        const related = entries.filter((entry) => entry.word.trim().toLowerCase() !== target);

        let text: string;
        if (exact.length > 0) {
          const exactText = formatDefinitions(exact, {
            maxDefinitions: max_definitions,
            maxTotalChars: 3500,
          });
          text =
            related.length > 0
              ? `${exactText}\n\n## Related words\n\n${formatDefinitions(related, {
                  maxDefinitions: max_definitions,
                  maxTotalChars: 2500,
                })}`
              : exactText;
        } else {
          text = formatDefinitions(entries, { maxDefinitions: max_definitions });
        }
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
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ pattern, meaning, part_of_speech, max_results, max_definitions }, extra) => {
      try {
        const entries = await client.words(
          { sp: pattern, ml: meaning, pos: part_of_speech, md: "dp", max: max_results },
          extra.signal,
        );
        const label = meaning ? `pattern **${pattern}** meaning “${meaning}”` : `pattern **${pattern}**`;
        const text =
          entries.length === 0
            ? `No words found for ${label}. Try a broader pattern or loosen the meaning.`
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
          .describe(
            "Optional spelling pattern to restrict results; supports `*`, `?`/`_`, `#`, `@`, `,`, `//anagram//`, `-exclude`, `+letters` (e.g. `bl*`, `?????`).",
          ),
        part_of_speech: partOfSpeech,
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
      { description, pattern, part_of_speech, max_results, include_definitions, max_definitions },
      extra,
    ) => {
      try {
        const entries = await client.words(
          { ml: description, sp: pattern, pos: part_of_speech, md: "dp", max: max_results },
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
        "Find English words that rhyme with the given word, with syllable counts. " +
        "Returns perfect rhymes by default (e.g. cat → flat, brat, pat); set `near: true` for near rhymes " +
        "(e.g. happy → fancy, carry, nasty).",
      inputSchema: {
        word: z.string().min(1).describe("Word to find rhymes for, e.g. `cat`."),
        near: z
          .boolean()
          .default(false)
          .describe("If true, return near rhymes instead of perfect rhymes."),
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
    async ({ word, near, max_results }, extra) => {
      try {
        const entries = await client.words(
          near
            ? { rel_nry: word, md: "ds", max: max_results }
            : { rel_rhy: word, md: "ds", max: max_results },
          extra.signal,
        );
        const text =
          entries.length === 0
            ? near
              ? `No near rhymes found for **${word}**.`
              : `No rhymes found for **${word}**.`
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
