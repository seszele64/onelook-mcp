#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { pathToFileURL } from "node:url";
import { OneLookClient } from "./client.js";
import { registerTools } from "./tools/index.js";

const SERVER_NAME = "onelook-mcp";
const SERVER_VERSION = "0.2.0";

const SERVER_INSTRUCTIONS =
  "OneLook dictionary tools. Use define_word for definitions and word lookups (including spelling patterns), " +
  "search_words to combine a spelling pattern with a meaning, reverse_dictionary when you know the meaning but not the word, " +
  "thesaurus for synonyms and antonyms, find_rhymes for perfect/near rhymes, usage_examples for example sentences and usage trends, " +
  "sounds_like for phonetic/rhyme/stress/vowel/syllable constraints, related_words for associated/lexical relations, " +
  "word_suggestions for autocomplete and fuzzy spelling suggestions, and word_stats for corpus statistics and pronunciation details. " +
  "Every tool accepts response_format: \"markdown\" (default) or \"json\".";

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
