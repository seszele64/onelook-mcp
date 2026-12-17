import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { OneLookClient } from "../client.js";
import { registerDefineTool } from "./define.js";
import { registerReverseTool } from "./reverse.js";
import { registerRhymesTool } from "./rhymes.js";
import { registerSearchTool } from "./search.js";
import { registerThesaurusTool } from "./thesaurus.js";
import { registerUsageTool } from "./usage.js";

export function registerTools(server: McpServer, client: OneLookClient): void {
  registerDefineTool(server, client);
  registerSearchTool(server, client);
  registerReverseTool(server, client);
  registerRhymesTool(server, client);
  registerThesaurusTool(server, client);
  registerUsageTool(server, client);
}
