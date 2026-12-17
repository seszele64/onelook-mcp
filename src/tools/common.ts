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

export const READ_ONLY: ToolAnnotations = { readOnlyHint: true, openWorldHint: true };

export const responseFormat = z
  .enum(["markdown", "json"])
  .default("markdown")
  .describe("Output format: `markdown` (default, human-readable) or `json` (stable structured data).");

export type ResponseFormat = z.infer<typeof responseFormat>;

export interface ToolOutput {
  /** Human-readable Markdown used when response_format is `markdown`. */
  text: string;
  /** Stable structured payload returned when response_format is `json`. */
  data?: unknown;
}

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
  annotations?: ToolAnnotations;
}

/**
 * Register an MCP tool whose handler returns Markdown text plus optional structured
 * data. `response_format: "json"` selects the structured payload; errors become
 * tool-level error results (`{ error }` in JSON mode).
 */
export function registerSafeTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  config: SafeToolConfig<Shape>,
  handler: (args: z.infer<z.ZodObject<Shape>>, extra: ToolExtra) => Promise<string | ToolOutput>,
): void {
  // The SDK's registerTool generic cannot be inferred through a wrapper's Shape type;
  // the input schema is still validated by the SDK at runtime.
  const register = server.registerTool.bind(server) as unknown as (
    toolName: string,
    toolConfig: SafeToolConfig<Shape>,
    cb: (
      args: z.infer<z.ZodObject<Shape>>,
      extra: ToolExtra,
    ) => Promise<{ content: Array<{ type: "text"; text: string }>; isError?: boolean }>,
  ) => unknown;
  register(name, config, async (args, extra) => {
    const format = (args as { response_format?: ResponseFormat }).response_format ?? "markdown";
    try {
      const result = await handler(args, extra);
      if (format === "json") {
        const payload =
          typeof result === "string" ? { text: result } : (result.data ?? { text: result.text });
        return textResult(JSON.stringify(payload, null, 2));
      }
      return textResult(typeof result === "string" ? result : result.text);
    } catch (error) {
      const message = errorText(error);
      const text =
        format === "json" ? JSON.stringify({ error: message }, null, 2) : message;
      return { isError: true, content: [{ type: "text" as const, text }] };
    }
  });
}
