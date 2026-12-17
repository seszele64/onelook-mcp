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

const soundModes = [
  "sounds_like",
  "rhyme",
  "stress",
  "vowel",
  "syllables",
] as const;

type SoundMode = (typeof soundModes)[number];

function soundConstraint(mode: SoundMode, value: string): string {
  const trimmed = value.trim();
  switch (mode) {
    case "sounds_like":
      return trimmed;
    case "rhyme":
      return `rhy:${trimmed}`;
    case "stress":
      return `stress:${trimmed}`;
    case "vowel":
      return `vowels:${trimmed}`;
    case "syllables": {
      if (/^\d+$/.test(trimmed)) {
        const count = Math.min(Math.max(Number(trimmed), 1), 20);
        return `pp:${"?".repeat(count)}`;
      }
      return `pp:${trimmed}`;
    }
  }
}

export function registerSoundsLikeTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "sounds_like",
    {
      title: "Sounds-like and phonetic search",
      description:
        "Find words by sound rather than spelling: phonetic sound-alikes (`sl=fonetic` → phonetic, phenetic, fanatic…), " +
        "near rhymes (`sl=rhy:cat`), stress patterns (`sl=stress:10`), vowel sounds (`sl=vowels:ball`), " +
        "or syllable counts (`sl=pp:???`). Can be combined with `meaning`, `topics`, and `part_of_speech` filters.",
      inputSchema: {
        mode: z
          .enum(soundModes)
          .default("sounds_like")
          .describe(
            "Constraint type: `sounds_like` (phonetic match), `rhyme` (near rhymes via `rhy:<word>`), " +
              "`stress` (pattern of `0`/`1`, e.g. `10`), `vowel` (vowel sound, e.g. `ball`), " +
              "or `syllables` (a count like `3`, or a pattern with one `?` per syllable like `???`).",
          ),
        value: z
          .string()
          .min(1)
          .describe(
            "Value for the chosen mode, e.g. `fonetic` for sounds_like, `cat` for rhyme, `10` for stress, " +
              "`ball` for vowel, or `3`/`???` for syllables.",
          ),
        meaning: z
          .string()
          .optional()
          .describe("Optional meaning/description to combine with the sound constraint."),
        topics: z
          .string()
          .optional()
          .describe("Optional topic boost used with meaning (e.g. `Happiness`)."),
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
        mode: z.string(),
        value: z.string(),
        sl: z.string(),
        meaning: z.string().optional(),
        topics: z.string().optional(),
        part_of_speech: z.string().optional(),
        language: z.string(),
        results: z.array(entrySchema),
      },
      annotations: READ_ONLY,
    },
    async (
      {
        mode,
        value,
        meaning,
        topics,
        part_of_speech,
        language: lang,
        max_results,
        include_definitions,
        max_definitions,
      },
      extra,
    ) => {
      const sl = soundConstraint(mode, value);
      const entries = await client.words(
        {
          sl,
          ml: meaning,
          topics,
          pos: part_of_speech,
          md: "dpsf",
          max: max_results,
          v: versionForLanguage(lang),
        },
        extra.signal,
      );
      const suffix = meaning ? ` with meaning “${meaning}”` : "";
      const text =
        entries.length === 0
          ? `No words found for ${mode} constraint **${value}**${suffix}.`
          : formatThesaurus(entries, {
              includeDefinitions: include_definitions,
              maxDefinitions: max_definitions,
              showSyllables: true,
            });
      return {
        text,
        data: {
          mode,
          value,
          sl,
          meaning,
          topics,
          part_of_speech,
          language: lang,
          results: entries,
        },
      };
    },
  );
}
