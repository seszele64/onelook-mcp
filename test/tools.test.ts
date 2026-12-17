import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { OneLookClient } from "../src/client.js";
import { createServer } from "../src/index.js";

function makeClient(handler: (url: URL) => unknown) {
  const calls: URL[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw);
    calls.push(url);
    return new Response(JSON.stringify(handler(url)), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return { client: new OneLookClient({ fetchImpl }), calls };
}

async function withServer<T>(
  handler: (url: URL) => unknown,
  run: (mcp: Client, calls: URL[]) => Promise<T>,
): Promise<T> {
  const { client: api, calls } = makeClient(handler);
  const server = createServer(api);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const mcp = new Client({ name: "test", version: "1.0.0" });
  await mcp.connect(clientTransport);
  try {
    return await run(mcp, calls);
  } finally {
    await mcp.close();
    await server.close();
  }
}

function textOf(result: Awaited<ReturnType<Client["callTool"]>>): string {
  const content = result.content as Array<{ type: string; text?: string }>;
  return content.map((item) => item.text ?? "").join("");
}

describe("MCP tools", () => {
  it("define_word falls back to spellcheck suggestions when nothing matches", async () => {
    await withServer(
      (url) => {
        if (url.searchParams.get("k") === "olt_spellcheck") {
          return [{ word: "happy", score: 21042 }];
        }
        return [];
      },
      async (mcp, calls) => {
        const result = await mcp.callTool({ name: "define_word", arguments: { word: "happpy" } });
        assert.equal(result.isError, undefined);
        assert.match(textOf(result), /No matches found for \*\*happpy\*\*/);
        assert.match(textOf(result), /Did you mean: \*\*happy\*\*\?/);
        assert.equal(calls.length, 2);
        assert.equal(calls[1].searchParams.get("k"), "olt_spellcheck");
      },
    );
  });

  it("define_word shows exact matches first and groups related words separately", async () => {
    await withServer(
      () => [
        { word: "happy", tags: ["adj"], defs: ["adj\tGlad."] },
        { word: "sappy", tags: ["adj"], defs: ["adj\tSappy."] },
      ],
      async (mcp, calls) => {
        const result = await mcp.callTool({ name: "define_word", arguments: { word: "happy" } });
        const text = textOf(result);
        assert.match(text, /^### happy/);
        assert.match(text, /## Related words/);
        const happyIndex = text.indexOf("### happy");
        const relatedIndex = text.indexOf("## Related words");
        const sappyIndex = text.indexOf("### sappy");
        assert.ok(happyIndex < relatedIndex && relatedIndex < sappyIndex);
        assert.equal(calls[0].searchParams.get("md"), "dsrp");
      },
    );
  });

  it("define_word forwards part_of_speech to the API", async () => {
    await withServer(
      () => [{ word: "happy", tags: ["adj"], defs: ["adj\tGlad."] }],
      async (mcp, calls) => {
        await mcp.callTool({
          name: "define_word",
          arguments: { word: "happy", part_of_speech: "adj" },
        });
        assert.equal(calls[0].searchParams.get("pos"), "adj");
      },
    );
  });

  it("find_rhymes uses rel_rhy by default and rel_nry when near is true", async () => {
    await withServer(
      () => [{ word: "flat", numSyllables: 1 }],
      async (mcp, calls) => {
        const perfect = await mcp.callTool({ name: "find_rhymes", arguments: { word: "cat" } });
        const near = await mcp.callTool({
          name: "find_rhymes",
          arguments: { word: "happy", near: true },
        });
        assert.match(textOf(perfect), /- flat \(1 syllable\)/);
        assert.match(textOf(near), /- flat \(1 syllable\)/);
        assert.equal(calls[0].searchParams.get("rel_rhy"), "cat");
        assert.equal(calls[0].searchParams.has("rel_nry"), false);
        assert.equal(calls[1].searchParams.get("rel_nry"), "happy");
        assert.equal(calls[1].searchParams.get("md"), "ds");
      },
    );
  });

  it("search_words and reverse_dictionary pass pos and meaning filters", async () => {
    await withServer(
      (url) =>
        url.searchParams.has("sp")
          ? [{ word: "happy", tags: ["adj"], defs: ["adj\tGlad."] }]
          : [{ word: "rejoicing", tags: ["syn", "v"], defs: ["n\tJoy."] }],
      async (mcp, calls) => {
        const search = await mcp.callTool({
          name: "search_words",
          arguments: { pattern: "h*", meaning: "glad", part_of_speech: "adj" },
        });
        const reverse = await mcp.callTool({
          name: "reverse_dictionary",
          arguments: { description: "great joy", part_of_speech: "v" },
        });
        assert.match(textOf(search), /### happy/);
        assert.match(textOf(reverse), /1\. \*\*rejoicing\*\* _\(synonym\)/);
        assert.equal(calls[0].searchParams.get("sp"), "h*");
        assert.equal(calls[0].searchParams.get("ml"), "glad");
        assert.equal(calls[0].searchParams.get("pos"), "adj");
        assert.equal(calls[1].searchParams.get("ml"), "great joy");
        assert.equal(calls[1].searchParams.get("pos"), "v");
      },
    );
  });
});
