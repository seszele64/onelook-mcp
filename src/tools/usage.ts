import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { formatUsageExamples } from "../format.js";
import { partOfSpeech, READ_ONLY, registerSafeTool, responseFormat } from "./common.js";

export function registerUsageTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "usage_examples",
    {
      title: "Usage examples",
      description:
        "Show example sentences using a word, plus a usage timeline (first recorded year, mean usage year, and mentions per million words by decade) " +
        "derived from OneLook's corpus data. Useful for checking natural usage, register, and whether a word is dated or current.",
      inputSchema: {
        word: z.string().min(1).describe("Word or phrase to find usage examples for, e.g. `happy`."),
        part_of_speech: partOfSpeech,
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(5)
          .describe("Maximum number of example sentences to return (1-50)."),
        include_timeline: z
          .boolean()
          .default(true)
          .describe("Include the usage timeline (first year, mean year, per-decade frequency)."),
        response_format: responseFormat,
      },
      annotations: READ_ONLY,
    },
    async ({ word, part_of_speech, max_results, include_timeline }, extra) => {
      const result = await client.usageExamples(
        word,
        { max: max_results, pos: part_of_speech, includeTimeline: include_timeline },
        extra.signal,
      );
      return {
        text: formatUsageExamples(result, { word }),
        data: {
          word,
          part_of_speech,
          examples: result.examples,
          timeline: result.timeline,
        },
      };
    },
  );
}
