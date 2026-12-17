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

/**
 * Register an MCP tool whose handler returns Markdown text. Errors are converted
 * into a tool-level error result, and successful output is wrapped consistently.
 */
interface SafeToolConfig<Shape extends z.ZodRawShape> {
  title: string;
  description: string;
  inputSchema: Shape;
  annotations?: ToolAnnotations;
}

/**
 * Register an MCP tool whose handler returns Markdown text. Errors are converted
 * into a tool-level error result, and successful output is wrapped consistently.
 */
export function registerSafeTool<Shape extends z.ZodRawShape>(
  server: McpServer,
  name: string,
  config: SafeToolConfig<Shape>,
  handler: (args: z.infer<z.ZodObject<Shape>>, extra: ToolExtra) => Promise<string>,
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
    try {
      return textResult(await handler(args, extra));
    } catch (error) {
      return { isError: true, content: [{ type: "text" as const, text: errorText(error) }] };
    }
  });
}
