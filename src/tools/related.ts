import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient, WordSearchParams } from "../client.js";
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

const relationNames = [
  "associated",
  "homophones",
  "consonant_match",
  "nouns_modified_by_adjective",
  "adjectives_for_noun",
  "more_specific",
  "more_general",
  "comprises",
  "part_of",
] as const;

type RelationName = (typeof relationNames)[number];

const RELATIONS: Record<
  RelationName,
  { label: string; query: (word: string) => WordSearchParams }
> = {
  associated: {
    label: "associated words",
    query: (word) => ({ rel_trg: word }),
  },
  homophones: {
    label: "homophones",
    query: (word) => ({ rel_hom: word }),
  },
  consonant_match: {
    label: "consonant-match words",
    query: (word) => ({ rel_cns: word }),
  },
  nouns_modified_by_adjective: {
    label: "nouns modified by that adjective",
    query: (word) => ({ rel_jja: word }),
  },
  adjectives_for_noun: {
    label: "adjectives that modify that noun",
    query: (word) => ({ rel_jjb: word }),
  },
  more_specific: {
    label: "more specific terms",
    query: (word) => ({ rel_spc: word }),
  },
  more_general: {
    label: "more general terms",
    query: (word) => ({ rel_gen: word }),
  },
  comprises: {
    label: "components or things it comprises",
    query: (word) => ({ rel_com: word }),
  },
  part_of: {
    label: "wholes or groups it is part of",
    query: (word) => ({ rel_par: word }),
  },
};

export function registerRelatedTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "related_words",
    {
      title: "Related words",
      description:
        "Find words related to a given word by a chosen lexical relation: associated/trigger words (`rel_trg`), " +
        "homophones (`rel_hom`), consonant-matching words (`rel_cns`), " +
        "nouns commonly modified by an adjective (`rel_jja`), adjectives that modify a noun (`rel_jjb`), " +
        "more specific (`rel_spc`) or more general (`rel_gen`) terms, things it comprises (`rel_com`), " +
        "or wholes/groups it is part of (`rel_par`). Includes POS, frequency, and optional definitions.",
      inputSchema: {
        word: z.string().min(1).describe("Word to find related words for, e.g. `happy` or `bird`."),
        relation: z
          .enum(relationNames)
          .default("associated")
          .describe(
            "Relation to use: `associated` (trigger words), `homophones` (words that sound the same), " +
              "`consonant_match` (same consonants), `nouns_modified_by_adjective` (e.g. happy → life, ending), " +
              "`adjectives_for_noun` (e.g. ocean → blue, deep), `more_specific`, `more_general`, " +
              "`comprises`, or `part_of`.",
          ),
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
      const config = RELATIONS[relation];
      const entries = await client.words(
        {
          ...config.query(word),
          pos: part_of_speech,
          md: "dpf",
          max: max_results,
          v: versionForLanguage(lang),
        },
        extra.signal,
      );
      const text =
        entries.length === 0
          ? `No ${config.label} found for **${word}**.`
          : formatThesaurus(entries, {
              includeDefinitions: include_definitions,
              maxDefinitions: max_definitions,
            });
      return {
        text,
        data: {
          word,
          relation,
          part_of_speech,
          language: lang,
          results: entries,
        },
      };
    },
  );
}
