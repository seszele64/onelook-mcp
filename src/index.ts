#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { OneLookClient } from "./client.js";
import { registerTools } from "./tools/index.js";

const SERVER_NAME = "onelook-mcp";
const SERVER_VERSION = "0.1.0";

const SERVER_INSTRUCTIONS =
  "OneLook dictionary tools. Use define_word for definitions and word lookups (including spelling patterns), " +
  "search_words to combine a spelling pattern with a meaning, reverse_dictionary when you know the meaning but not the word, " +
  "thesaurus for synonyms and antonyms, find_rhymes for perfect/near rhymes, and usage_examples for example sentences and usage trends.";

export function createServer(client = new OneLookClient({ baseUrl: process.env.ONELOOK_API_BASE_URL })) {
  const server = new McpServer(
    {
      name: SERVER_NAME,
      version: SERVER_VERSION,
    },
    { instructions: SERVER_INSTRUCTIONS },
  );

  registerTools(server, client);
  return server;
}

async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`${SERVER_NAME} v${SERVER_VERSION} running on stdio`);
}

const isDirectRun =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isDirectRun) {
  main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
  });
}
