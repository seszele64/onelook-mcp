import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OneLookClient } from "../client.js";
import { registerClusterTool } from "./cluster.js";
import { registerDefineTool } from "./define.js";
import { registerRelatedTool } from "./related.js";
import { registerReportTool } from "./report.js";
import { registerReverseTool } from "./reverse.js";
import { registerRhymesTool } from "./rhymes.js";
import { registerSearchTool } from "./search.js";
import { registerSoundsLikeTool } from "./sounds.js";
import { registerStatsTool } from "./stats.js";
import { registerSuggestTool } from "./suggest.js";
import { registerThesaurusTool } from "./thesaurus.js";
import { registerUsageTool } from "./usage.js";

export function registerTools(server: McpServer, client: OneLookClient): void {
  registerDefineTool(server, client);
  registerSearchTool(server, client);
  registerReverseTool(server, client);
  registerRhymesTool(server, client);
  registerThesaurusTool(server, client);
  registerUsageTool(server, client);
  registerSoundsLikeTool(server, client);
  registerRelatedTool(server, client);
  registerSuggestTool(server, client);
  registerStatsTool(server, client);
  registerClusterTool(server, client);
  registerReportTool(server, client);
}
