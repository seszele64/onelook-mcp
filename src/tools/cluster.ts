import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { OneLookClient } from "../client.js";
import { clusterInfoOf, formatCluster, type ClusterInfo } from "../format.js";
import {
  clusterInfoSchema,
  entrySchema,
  READ_ONLY,
  registerSafeTool,
  responseFormat,
} from "./common.js";

export function registerClusterTool(server: McpServer, client: OneLookClient): void {
  registerSafeTool(
    server,
    "word_cluster",
    {
      title: "Word concept cluster",
      description:
        "Explore OneLook's concept clusters: groups of words that share a conceptual subject. " +
        "Provide a `word` to find its cluster (`md=c`), or a `cluster_id` from a previous result. " +
        "Returns the cluster title and member words with definitions, frequency, and scores (`rel_cls`).",
      inputSchema: {
        word: z
          .string()
          .min(1)
          .optional()
          .describe("Word to find the concept cluster for, e.g. `serendipity`."),
        cluster_id: z
          .string()
          .min(1)
          .optional()
          .describe("Concept cluster id (e.g. `2726`) to list members for."),
        max_results: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(20)
          .describe("Maximum number of cluster members to return (1-50)."),
        include_definitions: z
          .boolean()
          .default(true)
          .describe("Show a short definition for each member word."),
        max_definitions: z
          .number()
          .int()
          .min(1)
          .max(5)
          .default(1)
          .describe("Definitions to show per member when include_definitions is true (1-5)."),
        response_format: responseFormat,
      },
      outputSchema: {
        word: z.string().optional(),
        cluster: clusterInfoSchema.nullable(),
        results: z.array(entrySchema),
      },
      annotations: READ_ONLY,
    },
    async (
      { word, cluster_id, max_results, include_definitions, max_definitions },
      extra,
    ) => {
      if (!word && !cluster_id) {
        throw new Error("Provide either `word` or `cluster_id`.");
      }
      if (word && cluster_id) {
        throw new Error("Provide either `word` or `cluster_id`, not both.");
      }

      let clusterId = cluster_id;
      let lookupInfo: ClusterInfo | undefined;

      if (!clusterId) {
        const lookup = await client.words({ sp: word, md: "dc", max: 1 }, extra.signal);
        const info = lookup.map((entry) => clusterInfoOf(entry)).find(Boolean);
        if (!info) {
          return {
            text: `No concept cluster found for **${word}**.`,
            data: { word, cluster: null, results: [] },
          };
        }
        clusterId = info.id;
        lookupInfo = info;
      }

      const members = await client.words(
        { rel_cls: clusterId, rand: "1", md: "dpfc", max: max_results },
        extra.signal,
      );
      const info = clusterInfoOf(members[0], clusterId) ?? lookupInfo ?? { id: clusterId };
      return {
        text: formatCluster(info, members, {
          includeDefinitions: include_definitions,
          maxDefinitions: max_definitions,
        }),
        data: { word, cluster: info, results: members },
      };
    },
  );
}
