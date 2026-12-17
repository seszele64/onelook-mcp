import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import {
  formatDefinitions,
  formatRhymes,
  formatThesaurus,
  formatUsageExamples,
  formatWordStats,
  wordStatsOf,
} from "../format.js";
import {
  entrySchema,
  language,
  languageCode,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
  timelineSchema,
  usageExampleSchema,
  versionForLanguage,
  wordStatsSchema,
} from "./common.js";

export function registerReportTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "word_report",
    {
      title: "Word report",
      description:
        "Build a composite report for one word in a single call: definitions, synonyms and antonyms, " +
        "usage examples with timeline, corpus statistics, and optional rhymes and associated words. " +
        "Use this when you want a broad overview of a word before writing, explaining, or comparing options.",
      inputSchema: {
        word: z.string().min(1).describe("Word or phrase to report on, e.g. `serendipity`."),
        language,
        include_thesaurus: z
          .boolean()
          .default(true)
          .describe("Include synonyms and antonyms sections."),
        include_usage: z
          .boolean()
          .default(true)
          .describe("Include usage examples and timeline."),
        include_stats: z
          .boolean()
          .default(true)
          .describe("Include corpus/usage statistics and pronunciation details."),
        include_rhymes: z
          .boolean()
          .default(false)
          .describe("Include perfect rhymes for the word."),
        include_related: z
          .boolean()
          .default(false)
          .describe("Include associated/trigger words."),
        max_synonyms: z
          .number()
          .int()
          .min(1)
          .max(30)
          .default(8)
          .describe("Maximum synonyms and antonyms to include (1-30)."),
        max_examples: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(3)
          .describe("Maximum usage examples to include (1-10)."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(10)
          .default(3)
          .describe("Maximum definitions to show (1-10)."),
        response_format: responseFormat,
      },
      outputSchema: {
        word: z.string(),
        language: languageCode,
        entry: entrySchema.nullable(),
        otherMatches: z.array(entrySchema),
        suggestions: z.array(z.string()),
        thesaurus: z
          .object({
            synonyms: z.array(entrySchema),
            antonyms: z.array(entrySchema),
          })
          .optional(),
        usage: z
          .object({
            examples: z.array(usageExampleSchema),
            timeline: timelineSchema.optional(),
          })
          .optional(),
        stats: wordStatsSchema.nullable().optional(),
        rhymes: z.array(entrySchema).optional(),
        related: z.array(entrySchema).optional(),
      },
      annotations: READ_ONLY,
    },
    async (
      {
        word,
        language: lang,
        include_thesaurus,
        include_usage,
        include_stats,
        include_rhymes,
        include_related,
        max_synonyms,
        max_examples,
        max_definitions,
      },
      extra,
    ) => {
      const v = versionForLanguage(lang);
      const [entries, synonyms, antonyms, usageResult, rhymeEntries, relatedEntries] =
        await Promise.all([
          client.words({ sp: word, md: "dpsrfqy", max: 5, v }, extra.signal),
          include_thesaurus
            ? client.words({ rel_syn: word, md: "dpf", max: max_synonyms, v }, extra.signal)
            : Promise.resolve(undefined),
          include_thesaurus
            ? client.words({ rel_ant: word, md: "dpf", max: max_synonyms, v }, extra.signal)
            : Promise.resolve(undefined),
          include_usage
            ? client.usageExamples(
                word,
                { max: max_examples, includeTimeline: true, language: lang },
                extra.signal,
              )
            : Promise.resolve(undefined),
          include_rhymes
            ? client.words({ rel_rhy: word, md: "ds", max: 15, v }, extra.signal)
            : Promise.resolve(undefined),
          include_related
            ? client.words({ rel_trg: word, md: "dpf", max: 15, v }, extra.signal)
            : Promise.resolve(undefined),
        ]);

      const target = word.trim().toLowerCase();
      const exact = entries.find((entry) => entry.word.trim().toLowerCase() === target) ?? null;
      const otherMatches = exact ? entries.filter((entry) => entry !== exact) : entries;
      let suggestions: string[] = [];
      if (!exact && /^[A-Za-z]+$/.test(word)) {
        suggestions = await client.spellcheck(word, 3, extra.signal, lang);
      }

      const sections: string[] = [];
      if (exact) {
        sections.push(
          `## Definition\n\n${formatDefinitions([exact], {
            maxDefinitions: max_definitions,
            maxTotalChars: 2500,
          })}`,
        );
      } else {
        let definitionText = `No exact match found for **${word}**.`;
        if (suggestions.length > 0) {
          definitionText += ` Did you mean: ${suggestions.map((s) => `**${s}**`).join(", ")}?`;
        }
        if (entries.length > 0) {
          definitionText += `\n\n### Closest matches\n\n${formatDefinitions(entries, {
            maxDefinitions: max_definitions,
            maxTotalChars: 2500,
          })}`;
        }
        sections.push(`## Definition\n\n${definitionText}`);
      }

      if (include_thesaurus) {
        const synText =
          (synonyms?.length ?? 0) > 0
            ? formatThesaurus(synonyms ?? [], {
                includeDefinitions: true,
                maxDefinitions: 1,
              })
            : "_No synonyms found._";
        sections.push(`## Synonyms\n\n${synText}`);
        const antText =
          (antonyms?.length ?? 0) > 0
            ? formatThesaurus(antonyms ?? [], {
                includeDefinitions: true,
                maxDefinitions: 1,
              })
            : "_No antonyms found._";
        sections.push(`## Antonyms\n\n${antText}`);
      }

      if (include_usage && usageResult) {
        sections.push(`## Usage\n\n${formatUsageExamples(usageResult, { word })}`);
      }

      if (include_stats) {
        const statsText = exact
          ? formatWordStats(exact, { word: exact.word })
          : `No usage stats available for **${word}**.`;
        sections.push(`## Statistics\n\n${statsText}`);
      }

      if (include_rhymes) {
        sections.push(`## Rhymes\n\n${formatRhymes(rhymeEntries ?? [])}`);
      }

      if (include_related) {
        const related = relatedEntries ?? [];
        const relatedText =
          related.length > 0
            ? formatThesaurus(related, { includeDefinitions: true, maxDefinitions: 1 })
            : "_No related words found._";
        sections.push(`## Related words\n\n${relatedText}`);
      }

      return {
        text: sections.join("\n\n"),
        data: {
          word,
          language: lang,
          entry: exact,
          otherMatches,
          suggestions,
          thesaurus: include_thesaurus
            ? { synonyms: synonyms ?? [], antonyms: antonyms ?? [] }
            : undefined,
          usage:
            include_usage && usageResult
              ? {
                  examples: usageResult.examples,
                  ...(usageResult.timeline ? { timeline: usageResult.timeline } : {}),
                }
              : undefined,
          stats: include_stats ? (exact ? wordStatsOf(exact) : null) : undefined,
          rhymes: include_rhymes ? (rhymeEntries ?? []) : undefined,
          related: include_related ? (relatedEntries ?? []) : undefined,
        },
      };
    },
  );
}
