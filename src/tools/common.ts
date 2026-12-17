import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolAnnotations } from "@modelcontextprotocol/sdk/types.js";
import { z } from "zod";
import { OneLookError } from "../client.js";

export const PATTERN_HELP =
  "Pattern syntax: `*` matches any run of letters (including zero), `?` or `_` matches exactly one letter, " +
  "`#` matches any consonant, `@` matches any vowel (including y), `,` combines alternative patterns " +
  "(e.g. `?????,*y*`), `//letters//` unscrambles anagrams (e.g. `//soulbeat`, `re//teeprsn`), " +
  "`-letters` at the end excludes those letters (e.g. `sp???-ei`), `+letters` at the end restricts to those letters " +
  "(e.g. `*+ban`), and `**word**` matches phrases containing the word. Spaces match phrases (e.g. `ice *`).";

export const partOfSpeech = z
  .enum(["adj", "n", "v", "adv"])
  .optional()
  .describe(
    "Part-of-speech filter/preference: `adj` (adjective), `n` (noun), `v` (verb), or `adv` (adverb).",
  );

export const languageCode = z.enum(["en", "es"]);

export const language = languageCode
  .default("en")
  .describe("Language: `en` (English, default) or `es` (Spanish).");

export type Language = z.infer<typeof language>;

export function versionForLanguage(lang: Language): string | undefined {
  return lang === "es" ? "es" : undefined;
}

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

export const responseFormat = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("Output format: `markdown` (default, human-readable) or `json` (stable structured data).");

export type ResponseFormat = z.infer<typeof responseFormat>;

export interface ToolOutput {
  /** Human-readable Markdown used when response_format is `markdown`. */
  text: string;
  /** Stable structured payload returned in `structuredContent` and JSON mode. */
  data?: unknown;
}

export const entrySchema = z.object({
  word: z.string(),
  score: z.number().optional(),
  defs: z.array(z.string()).optional(),
  tags: z.array(z.string()).optional(),
  numSyllables: z.number().optional(),
  pronInfo: z
    .object({
      word: z.string().optional(),
      phones: z.array(z.string()).optional(),
      segments: z
        .array(
          z.object({
            start: z.number(),
            end: z.number(),
            phones: z.array(z.string()),
          }),
        )
        .optional(),
    })
    .optional(),
});

export const suggestionSchema = z.object({
  word: z.string(),
  score: z.number().optional(),
  defs: z.array(z.string()).optional(),
});

export const usageExampleSchema = z.object({
  kind: z.string(),
  pos: z.string().optional(),
  source: z.string().optional(),
  sentence: z.string(),
});

export const timelineSchema = z.object({
  word: z.string().optional(),
  probs: z.record(z.string(), z.number()).optional(),
  meanYear: z.number().optional(),
  firstYear: z.number().optional(),
  firstYear5Books: z.number().optional(),
  raw: z.record(z.string(), z.unknown()),
});

export const wordStatsSchema = z.object({
  yearAverage: z.number().optional(),
  fLyr: z.number().optional(),
  fLegal: z.number().optional(),
  fEtym: z.number().optional(),
  fHu: z.number().optional(),
  phones: z.array(z.string()).optional(),
  segments: z
    .array(
      z.object({
        start: z.number(),
        end: z.number(),
        phones: z.array(z.string()),
      }),
    )
    .optional(),
});

export const clusterInfoSchema = z.object({
  id: z.string(),
  title: z.string().optional(),
  shortTitle: z.string().optional(),
  subjectId: z.number().optional(),
});

export function errorText(error: unknown): string {
  if (error instanceof OneLookError) return `OneLook error: ${error.message}`;
  return `Unexpected error: ${error instanceof Error ? error.message : String(error)}`;
}

export function textResult(text: string) {
  return { content: [{ type: "text" as const, text }] };
}

export interface ToolExtra {
  signal: AbortSignal;
}

interface SafeToolConfig<Shape extends z.ZodRawShape> {
  title: string;
  description: string;
  inputSchema: Shape;
  outputSchema: z.ZodRawShape;
  annotations?: ToolAnnotations;
}

function compactTopLevel(data: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
}

/**
 * Register an MCP tool whose handler returns Markdown text plus optional structured
 * data. Every tool declares an outputSchema; successful results include both
 * `content` (Markdown or JSON text) and `structuredContent` (validated by the SDK).
 */
export function registerSafeTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  config: SafeToolConfig<Shape>,
  handler: (args: z.infer<z.ZodObject<Shape>>, extra: ToolExtra) => Promise<string | ToolOutput>,
): void {
  // The SDK's registerTool generic cannot be inferred through a wrapper's Shape type;
  // the input/output schemas are still validated by the SDK at runtime.
  const register = server.registerTool.bind(server) as unknown as (
    toolName: string,
    toolConfig: SafeToolConfig<Shape>,
    cb: (
      args: z.infer<z.ZodObject<Shape>>,
      extra: ToolExtra,
    ) => Promise<{
      content: Array<{ type: "text"; text: string }>;
      structuredContent?: Record<string, unknown>;
      isError?: boolean;
    }>,
  ) => unknown;
  register(name, config, async (args, extra) => {
    const format = (args as { response_format?: ResponseFormat }).response_format ?? "markdown";
    try {
      const result = await handler(args, extra);
      const output = typeof result === "string" ? { text: result } : result;
      const structuredContent =
        config.outputSchema &&
        output.data !== undefined &&
        typeof output.data === "object" &&
        output.data !== null
          ? compactTopLevel(output.data as Record<string, unknown>)
          : undefined;

      if (format === "json") {
        const payload = structuredContent ?? output.data ?? { text: output.text };
        const response = textResult(JSON.stringify(payload, null, 2));
        return structuredContent ? { ...response, structuredContent } : response;
      }
      const response = textResult(output.text);
      return structuredContent ? { ...response, structuredContent } : response;
    } catch (error) {
      const message = errorText(error);
      const text =
        format === "json" ? JSON.stringify({ error: message }, null, 2) : message;
      return { isError: true, content: [{ type: "text" as const, text }] };
    }
  });
}
