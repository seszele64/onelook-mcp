import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { OneLookClient } from "../src/client.js";
import { startHttpServer } from "../src/http.js";

function mockApiClient() {
  const fetchImpl = (async (input: string | URL | Request) => {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw);
    const body =
      url.searchParams.get("k") === "olt_spellcheck"
        ? []
        : [{ word: "happy", tags: ["adj"], defs: ["adj\tGlad."] }];
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as typeof fetch;
  return new OneLookClient({ fetchImpl });
}

describe("Streamable HTTP transport", () => {
  it("serves health checks and MCP over /mcp", async () => {
    const running = await startHttpServer({
      port: 0,
      host: "127.0.0.1",
      client: mockApiClient(),
    });
    try {
      const health = await fetch(`http://127.0.0.1:${running.port}/health`);
      assert.equal(health.status, 200);
      const healthBody = (await health.json()) as { status: string; name: string; version: string };
      assert.equal(healthBody.status, "ok");
      assert.equal(healthBody.name, "onelook-mcp");
      assert.equal(healthBody.version, "0.3.0");

      const transport = new StreamableHTTPClientTransport(new URL(running.url));
      const mcp = new Client({ name: "http-test", version: "1.0.0" });
      await mcp.connect(transport);
      try {
        const tools = await mcp.listTools();
        assert.ok(tools.tools.some((tool) => tool.name === "word_report"));
        assert.ok(tools.tools.some((tool) => tool.name === "word_cluster"));
        assert.ok(tools.tools.every((tool) => tool.outputSchema !== undefined));

        const result = await mcp.callTool({ name: "define_word", arguments: { word: "happy" } });
        assert.equal(result.isError, undefined);
        assert.equal(
          (result.structuredContent as { exact: Array<{ word: string }> }).exact[0].word,
          "happy",
        );
        const content = result.content as Array<{ text?: string }>;
        assert.match(content[0]?.text ?? "", /### happy/);

        const prompts = await mcp.listPrompts();
        assert.ok(prompts.prompts.some((prompt) => prompt.name === "vocabulary-builder"));
      } finally {
        await mcp.close();
      }
    } finally {
      await running.close();
    }
  });

  it("rejects non-POST /mcp requests and malformed JSON", async () => {
    const running = await startHttpServer({
      port: 0,
      host: "127.0.0.1",
      client: mockApiClient(),
    });
    try {
      const get = await fetch(running.url, {
        method: "GET",
        headers: { Accept: "application/json, text/event-stream" },
      });
      assert.equal(get.status, 405);
      const getBody = (await get.json()) as { error: { code: number } };
      assert.equal(getBody.error.code, -32000);

      const bad = await fetch(running.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
        },
        body: "{not json",
      });
      assert.equal(bad.status, 400);
      const badBody = (await bad.json()) as { error: { code: number } };
      assert.equal(badBody.error.code, -32700);
    } finally {
      await running.close();
    }
  });
});
