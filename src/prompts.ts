import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";

function userMessage(text: string) {
  return {
    messages: [
      {
        role: "user" as const,
        content: { type: "text" as const, text },
      },
    ],
  };
}

export function registerPrompts(server: McpServer): void {
  server.registerPrompt(
    "solve-crossword",
    {
      title: "Solve a crossword clue",
      description:
        "Find candidate answers for a crossword clue using OneLook patterns, meanings, and sound constraints.",
      argsSchema: {
        clue: z.string().describe("The crossword clue text."),
        pattern: z
          .string()
          .optional()
          .describe("Optional known letter pattern, using ? or _ for unknown letters (e.g. `c?t`)."),
        language: z
          .enum(["en", "es"])
          .optional()
          .describe("Language: en (default) or es."),
      },
    },
    ({ clue, pattern, language }) => {
      const languageLine = language === "es" ? "Use language: \"es\" on tool calls. " : "";
      const patternLine = pattern
        ? `The answer matches the pattern \`${pattern}\`. Start with search_words(pattern="${pattern}", meaning="${clue}"${language === "es" ? ', language="es"' : ""}), then call reverse_dictionary(description="${clue}"${pattern ? `, pattern="${pattern}"` : ""}) if needed. `
        : `No letter pattern is known yet; start with reverse_dictionary(description="${clue}") and, if the clue suggests wordplay or a sound hint, try sounds_like. `;
      return userMessage(
        `Solve this crossword clue: "${clue}". ${languageLine}${patternLine}` +
          "Use define_word, word_cluster, and related_words to validate candidate meanings and related terms. " +
          "Return a short ranked list of candidate answers (with lengths and brief reasons), marking the most likely answer first.",
      );
    },
  );

  server.registerPrompt(
    "vocabulary-builder",
    {
      title: "Build vocabulary around a word",
      description:
        "Generate a structured vocabulary study note for a word: definition, examples, synonyms, usage trend, and related words.",
      argsSchema: {
        word: z.string().describe("The word to study."),
        language: z
          .enum(["en", "es"])
          .optional()
          .describe("Language: en (default) or es."),
        context: z
          .string()
          .optional()
          .describe("Optional context or level, e.g. `business English` or `TOEFL prep`."),
      },
    },
    ({ word, language, context }) => {
      const args = [
        `word="${word}"`,
        'include_rhymes=true',
        'include_related=true',
        language === "es" ? 'language="es"' : "",
      ]
        .filter(Boolean)
        .join(", ");
      return userMessage(
        `Create a vocabulary study note for the word "${word}"` +
          (context ? ` in the context of ${context}` : "") +
          `. Start by calling word_report(${args}), then use usage_examples or word_stats for extra detail if useful. ` +
          "Include: pronunciation and parts of speech, a clear definition in plain language, 2-3 natural example sentences, " +
          "synonyms and antonyms with nuance differences, usage/register notes, related words or roots, and one short practice sentence. " +
          "Keep it concise and accurate; do not invent facts not supported by the tool results.",
      );
    },
  );

  server.registerPrompt(
    "word-choice",
    {
      title: "Choose between similar words",
      description:
        "Compare near-synonyms and recommend the best word for a given context, backed by dictionary and usage data.",
      argsSchema: {
        words: z.string().describe("Comma-separated words to compare, e.g. `happy, glad, cheerful`."),
        context: z
          .string()
          .optional()
          .describe("Optional sentence or context where the word will be used."),
        language: z
          .enum(["en", "es"])
          .optional()
          .describe("Language: en (default) or es."),
      },
    },
    ({ words, context, language }) => {
      const list = words
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean);
      const wordList = list.map((value) => `\`${value}\``).join(", ");
      const languageArg = language === "es" ? ', language="es"' : "";
      return userMessage(
        `Compare these words: ${wordList}. ` +
          (context ? `The intended context is: "${context}". ` : "") +
          `For each word, call word_report(word="<word>"${languageArg}) (or thesaurus and usage_examples separately) to gather definitions, connotations, register, frequency, and example usage. ` +
          "Then explain the differences in meaning, tone, and typical collocations, and recommend the best choice" +
          (context ? " for this context" : "") +
          " with a brief justification. If a word is a poor fit, say so.",
      );
    },
  );
}
