import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatDefinitions } from "../format.js";
import {
  entrySchema,
  language,
  PATTERN_HELP,
  partOfSpeech,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  versionForLanguage,
} from "./common.js";

export function registerDefineTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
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
        language,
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
        response_format: responseFormat,
      },
      outputSchema: {
        query: z.string(),
        language: z.string(),
        exact: z.array(entrySchema),
        related: z.array(entrySchema),
        suggestions: z.array(z.string()),
      },
      annotations: READ_ONLY,
    },
    async ({ word, part_of_speech, language: lang, max_results, max_definitions }, extra) => {
      const entries = await client.words(
        {
          sp: word,
          pos: part_of_speech,
          md: "dsrp",
          max: max_results,
          v: versionForLanguage(lang),
        },
        extra.signal,
      );
      if (entries.length === 0) {
        let text = `No matches found for **${word}**.`;
        let suggestions: string[] = [];
        if (/^[A-Za-z]+$/.test(word)) {
          suggestions = await client.spellcheck(word, 3, extra.signal, lang);
          text +=
            suggestions.length > 0
              ? ` Did you mean: ${suggestions.map((s) => `**${s}**`).join(", ")}?`
              : " Check the spelling or try a wildcard pattern.";
        } else {
          text += " Check the pattern syntax or try a broader pattern.";
        }
        return {
          text,
          data: { query: word, language: lang, exact: [], related: [], suggestions },
        };
      }

      const target = word.trim().toLowerCase();
      const exact = entries.filter((entry) => entry.word.trim().toLowerCase() === target);
      const related = entries.filter((entry) => entry.word.trim().toLowerCase() !== target);

      if (exact.length > 0) {
        const exactText = formatDefinitions(exact, {
          maxDefinitions: max_definitions,
          maxTotalChars: 3500,
        });
        const text =
          related.length > 0
            ? `${exactText}\n\n## Related words\n\n${formatDefinitions(related, {
                maxDefinitions: max_definitions,
                maxTotalChars: 2500,
              })}`
            : exactText;
        return { text, data: { query: word, language: lang, exact, related, suggestions: [] } };
      }
      return {
        text: formatDefinitions(entries, { maxDefinitions: max_definitions }),
        data: { query: word, language: lang, exact: [], related: entries, suggestions: [] },
      };
    },
  );
}
