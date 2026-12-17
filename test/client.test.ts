import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OneLookClient, OneLookError } from "../src/client.js";

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return handler(url, init);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("OneLookClient", () => {
  it("builds OneLook API URLs with only the provided parameters", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse([{ word: "happy", defs: ["adj\tGlad."] }]),
    );
    const client = new OneLookClient({ fetchImpl, baseUrl: "https://example.test/api/" });

    const result = await client.words({ sp: "happy", md: "dsr", max: 3 });

    assert.equal(result.length, 1);
    assert.equal(result[0].word, "happy");
    const url = new URL(calls[0]);
    assert.equal(url.origin + url.pathname, "https://example.test/api/words");
    assert.equal(url.searchParams.get("v"), "ol_gte2");
    assert.equal(url.searchParams.get("sp"), "happy");
    assert.equal(url.searchParams.get("md"), "dsr");
    assert.equal(url.searchParams.get("max"), "3");
    assert.equal(url.searchParams.has("ml"), false);
  });

  it("encodes meaning queries and supports pattern + meaning together", async () => {
    const { fetchImpl, calls } = mockFetch(() => jsonResponse([]));
    const client = new OneLookClient({ fetchImpl });

    await client.words({ sp: "bl*", ml: "snow & ice", max: 5 });

    const url = new URL(calls[0]);
    assert.equal(url.searchParams.get("sp"), "bl*");
    assert.equal(url.searchParams.get("ml"), "snow & ice");
  });

  it("caches identical requests and avoids a second fetch", async () => {
    let count = 0;
    const { fetchImpl } = mockFetch(() => {
      count += 1;
      return jsonResponse([{ word: "cat" }]);
    });
    const client = new OneLookClient({ fetchImpl });

    await client.words({ sp: "cat" });
    await client.words({ sp: "cat" });

    assert.equal(count, 1);
  });

  it("filters malformed entries", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse([{ word: "ok" }, null, { nope: true }, "string"]),
    );
    const client = new OneLookClient({ fetchImpl });
    const result = await client.words({ sp: "x" });
    assert.deepEqual(result.map((e) => e.word), ["ok"]);
  });

  it("filters query-echo entries tagged query", async () => {
    const { fetchImpl } = mockFetch(() =>
      jsonResponse([
        { word: "happy", score: 2147483647, tags: ["query"] },
        { word: "glad", tags: ["adj"] },
      ]),
    );
    const client = new OneLookClient({ fetchImpl });
    const result = await client.words({ ml: "happy", qe: "ml" });
    assert.deepEqual(result.map((e) => e.word), ["glad"]);
  });

  it("sends part-of-speech and relation parameters", async () => {
    const { fetchImpl, calls } = mockFetch(() => jsonResponse([]));
    const client = new OneLookClient({ fetchImpl });

    await client.words({ sp: "happy", pos: "adj", md: "dsrp", max: 3 });
    await client.words({ rel_rhy: "cat", md: "ds", max: 5 });
    await client.words({ rel_nry: "happy", md: "ds", max: 5 });

    const [posUrl, rhyUrl, nryUrl] = calls.map((url) => new URL(url));
    assert.equal(posUrl.searchParams.get("pos"), "adj");
    assert.equal(posUrl.searchParams.get("sp"), "happy");
    assert.equal(rhyUrl.searchParams.get("rel_rhy"), "cat");
    assert.equal(rhyUrl.searchParams.has("pos"), false);
    assert.equal(nryUrl.searchParams.get("rel_nry"), "happy");
  });

  it("requests spelling suggestions and excludes the input itself", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse([
        { word: "happpy" },
        { word: "happy" },
        { word: "Happy" },
        { word: "hippy" },
      ]),
    );
    const client = new OneLookClient({ fetchImpl });

    const suggestions = await client.spellcheck("happpy", 3);

    assert.deepEqual(suggestions, ["happy", "hippy"]);
    const url = new URL(calls[0]);
    assert.equal(url.searchParams.get("k"), "olt_spellcheck");
    assert.equal(url.searchParams.get("sp"), "happpy");
    assert.equal(url.searchParams.get("max"), "3");
  });

  it("throws OneLookError with status on HTTP errors", async () => {
    const { fetchImpl } = mockFetch(() => new Response("rate limited", { status: 429 }));
    const client = new OneLookClient({ fetchImpl });

    await assert.rejects(
      () => client.words({ sp: "x" }),
      (error: unknown) =>
        error instanceof OneLookError && error.status === 429 && /HTTP 429/.test(error.message),
    );
  });

  it("throws OneLookError on invalid JSON", async () => {
    const { fetchImpl } = mockFetch(() => new Response("<html>nope</html>", { status: 200 }));
    const client = new OneLookClient({ fetchImpl });

    await assert.rejects(
      () => client.words({ sp: "x" }),
      (error: unknown) => error instanceof OneLookError && /invalid JSON/.test(error.message),
    );
  });
});
