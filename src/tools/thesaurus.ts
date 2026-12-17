import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatThesaurus } from "../format.js";
import {
  entrySchema,
  language,
  partOfSpeech,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  versionForLanguage,
} from "./common.js";

export function registerThesaurusTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "thesaurus",
    {
      title: "Thesaurus",
      description:
        "Find synonyms or antonyms for a word, with parts of speech, usage frequency, and optional definitions. " +
        "Uses OneLook's relation data (`rel_syn` / `rel_ant`), which is more precise than a general meaning search.",
      inputSchema: {
        word: z.string().min(1).describe("Word to look up, e.g. `happy`."),
        relation: z
          .enum(["synonyms", "antonyms"])
          .default("synonyms")
          .describe("Whether to return synonyms (default) or antonyms."),
        part_of_speech: partOfSpeech,
        language,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(15)
          .describe("Maximum number of words to return (1-50)."),
        include_definitions: z
          .boolean()
          .default(true)
          .describe("Show a short definition for each result."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(5)
          .default(1)
          .describe("Definitions to show per result when include_definitions is true (1-5)."),
        response_format: responseFormat,
      },
      outputSchema: {
        word: z.string(),
        relation: z.string(),
        part_of_speech: z.string().optional(),
        language: z.string(),
        results: z.array(entrySchema),
      },
      annotations: READ_ONLY,
    },
    async (
      {
        word,
        relation,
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
          ...(relation === "antonyms" ? { rel_ant: word } : { rel_syn: word }),
          pos: part_of_speech,
          md: "dpf",
          max: max_results,
          v: versionForLanguage(lang),
        },
        extra.signal,
      );
      let text: string;
      if (entries.length === 0) {
        const kind = relation === "antonyms" ? "antonyms" : "synonyms";
        text = `No ${kind} found for **${word}**${
          part_of_speech ? ` (${part_of_speech})` : ""
        }.`;
      } else {
        text = formatThesaurus(entries, {
          includeDefinitions: include_definitions,
          maxDefinitions: max_definitions,
        });
      }
      return {
        text,
        data: { word, relation, part_of_speech, language: lang, results: entries },
      };
    },
  );
}
