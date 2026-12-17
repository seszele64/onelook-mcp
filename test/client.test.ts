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

  it("forwards sound constraints and related-word relation parameters", async () => {
    const { fetchImpl, calls } = mockFetch(() => jsonResponse([]));
    const client = new OneLookClient({ fetchImpl });

    await client.words({ sl: "fonetic" });
    await client.words({ rel_trg: "happy" });
    await client.words({ rel_jja: "happy" });
    await client.words({ rel_jjb: "ocean" });
    await client.words({ rel_spc: "bird" });
    await client.words({ rel_gen: "bird" });
    await client.words({ rel_com: "car" });
    await client.words({ rel_par: "car" });

    const urls = calls.map((url) => new URL(url));
    assert.equal(urls[0].searchParams.get("sl"), "fonetic");
    assert.equal(urls[1].searchParams.get("rel_trg"), "happy");
    assert.equal(urls[2].searchParams.get("rel_jja"), "happy");
    assert.equal(urls[3].searchParams.get("rel_jjb"), "ocean");
    assert.equal(urls[4].searchParams.get("rel_spc"), "bird");
    assert.equal(urls[5].searchParams.get("rel_gen"), "bird");
    assert.equal(urls[6].searchParams.get("rel_com"), "car");
    assert.equal(urls[7].searchParams.get("rel_par"), "car");
  });

  it("forwards language, topics, homophone, consonant, and cluster parameters", async () => {
    const { fetchImpl, calls } = mockFetch(() => jsonResponse([]));
    const client = new OneLookClient({ fetchImpl });

    await client.words({ sp: "feliz", v: "es", topics: "Happiness" });
    await client.words({ rel_hom: "night", md: "dpf" });
    await client.words({ rel_cns: "happy", md: "dpf" });
    await client.words({ rel_cls: "2726", rand: "1", md: "dpfc", max: 5 });

    const urls = calls.map((url) => new URL(url));
    assert.equal(urls[0].searchParams.get("v"), "es");
    assert.equal(urls[0].searchParams.get("topics"), "Happiness");
    assert.equal(urls[1].searchParams.get("rel_hom"), "night");
    assert.equal(urls[2].searchParams.get("rel_cns"), "happy");
    assert.equal(urls[3].searchParams.get("rel_cls"), "2726");
    assert.equal(urls[3].searchParams.get("rand"), "1");
    assert.equal(urls[3].searchParams.get("md"), "dpfc");
    assert.equal(urls[3].searchParams.get("max"), "5");
  });

  it("supports Spanish usage examples and suggestions", async () => {
    const { fetchImpl, calls } = mockFetch((url) =>
      url.includes("/sug") ? jsonResponse([{ word: "feliz" }]) : jsonResponse([]),
    );
    const client = new OneLookClient({ fetchImpl });

    await client.usageExamples("feliz", { max: 2, language: "es" });
    await client.suggest("fel", { max: 3, language: "es" });
    await client.suggest("feliz", { fuzzy: true, max: 3, language: "es" });

    const urls = calls.map((url) => new URL(url));
    assert.equal(urls[0].pathname, "/words");
    assert.equal(urls[0].searchParams.get("v"), "es");
    assert.equal(urls[0].searchParams.get("rel_wke"), "feliz");
    assert.equal(urls[1].pathname, "/sug");
    assert.equal(urls[1].searchParams.get("v"), "es");
    assert.equal(urls[2].searchParams.get("v"), "es_suggest");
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

  it("retries transient HTTP statuses once and succeeds", async () => {
    let count = 0;
    const { fetchImpl, calls } = mockFetch(() => {
      count += 1;
      if (count === 1) return new Response("busy", { status: 429 });
      return jsonResponse([{ word: "ok" }]);
    });
    const client = new OneLookClient({ fetchImpl, retryDelayMs: 0 });

    const result = await client.words({ sp: "x" });

    assert.deepEqual(result.map((e) => e.word), ["ok"]);
    assert.equal(calls.length, 2);
  });

  it("retries 502 and 503 but not 500 or 400", async () => {
    for (const status of [502, 503]) {
      let count = 0;
      const { fetchImpl, calls } = mockFetch(() => {
        count += 1;
        return count === 1
          ? new Response("transient", { status })
          : jsonResponse([{ word: "ok" }]);
      });
      const client = new OneLookClient({ fetchImpl, retryDelayMs: 0 });
      const result = await client.words({ sp: "x" });
      assert.equal(result[0].word, "ok");
      assert.equal(calls.length, 2);
    }

    for (const status of [500, 400]) {
      const { fetchImpl, calls } = mockFetch(() => new Response("bad", { status }));
      const client = new OneLookClient({ fetchImpl, retryDelayMs: 0 });
      await assert.rejects(
        () => client.words({ sp: "x" }),
        (error: unknown) => error instanceof OneLookError && error.status === status,
      );
      assert.equal(calls.length, 1);
    }
  });

  it("stops after maxRetries and surfaces the last status", async () => {
    const { fetchImpl, calls } = mockFetch(() => new Response("down", { status: 503 }));
    const client = new OneLookClient({ fetchImpl, retryDelayMs: 0, maxRetries: 2 });

    await assert.rejects(
      () => client.words({ sp: "x" }),
      (error: unknown) => error instanceof OneLookError && error.status === 503,
    );
    assert.equal(calls.length, 3);
  });

  it("requests autocomplete and fuzzy suggestions from /sug", async () => {
    const { fetchImpl, calls } = mockFetch((url) => {
      if (url.includes("ol_gte2_suggest")) {
        return jsonResponse([{ word: "happy", score: 9999998, defs: ["u\tGlad."] }]);
      }
      return jsonResponse([{ word: "hapless", score: 57034, defs: ["u\tUnlucky."] }]);
    });
    const client = new OneLookClient({ fetchImpl });

    const prefix = await client.suggest("hap", { max: 4 });
    const fuzzy = await client.suggest("happpy", { fuzzy: true, max: 2 });
    // Second identical call should be served from cache.
    await client.suggest("hap", { max: 4 });

    assert.deepEqual(prefix.map((s) => s.word), ["hapless"]);
    assert.deepEqual(fuzzy.map((s) => s.word), ["happy"]);
    assert.equal(calls.length, 2);
    const prefixUrl = new URL(calls[0]);
    assert.equal(prefixUrl.pathname, "/sug");
    assert.equal(prefixUrl.searchParams.get("v"), "ol_gte2");
    assert.equal(prefixUrl.searchParams.get("s"), "hap");
    assert.equal(prefixUrl.searchParams.get("max"), "4");
    const fuzzyUrl = new URL(calls[1]);
    assert.equal(fuzzyUrl.searchParams.get("v"), "ol_gte2_suggest");
    assert.equal(fuzzyUrl.searchParams.get("s"), "happpy");
  });

  it("parses usage examples and timeline from rel_wke responses", async () => {
    const timeline = {
      word: "happy",
      probs: { pre_1800: 232.39, "1900": 184.12, "2000": 198.31, _TOTAL_: 200.09 },
      mean_year: 1991.74,
      first_year: 1587,
      first_year_5books: 1711,
    };
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse([
        { word: "happy", score: 2147483647, tags: ["query", `rel:${JSON.stringify(timeline)}`] },
        { word: "q:ADJ:David Lynch:Your friends will be very, very <b>happy</b>&colon; yes!" },
        { word: "q:PROPN:ReBoot:Happy, Happy, <b>HAPPY</b>!" },
      ]),
    );
    const client = new OneLookClient({ fetchImpl });

    const result = await client.usageExamples("happy", { max: 1, pos: "adj" });

    assert.equal(result.examples.length, 1);
    assert.deepEqual(result.examples[0], {
      kind: "q",
      pos: "adj",
      source: "David Lynch",
      sentence: "Your friends will be very, very **happy**: yes!",
    });
    assert.equal(result.timeline?.firstYear, 1587);
    assert.equal(result.timeline?.firstYear5Books, 1711);
    assert.equal(result.timeline?.meanYear, 1991.74);
    assert.equal(result.timeline?.probs?.["1900"], 184.12);
    const url = new URL(calls[0]);
    assert.equal(url.searchParams.has("v"), false);
    assert.equal(url.searchParams.get("rel_wke"), "happy");
    assert.equal(url.searchParams.get("pos"), "adj");
    assert.equal(url.searchParams.get("qe"), "rel_wke");
    assert.equal(url.searchParams.get("md"), "x");
    assert.equal(url.searchParams.get("nonorm"), "1");
    assert.equal(url.searchParams.get("relref"), "wmd");
    assert.equal(url.searchParams.get("max"), "2");
  });

  it("omits timeline parameters when includeTimeline is false", async () => {
    const { fetchImpl, calls } = mockFetch(() =>
      jsonResponse([
        { word: "d:bigram:ice cream maker:There are <b>ice cream</b> machines." },
      ]),
    );
    const client = new OneLookClient({ fetchImpl });

    const result = await client.usageExamples("ice cream", { max: 3, includeTimeline: false });

    assert.equal(result.timeline, undefined);
    assert.equal(result.examples.length, 1);
    assert.equal(result.examples[0].kind, "d");
    const url = new URL(calls[0]);
    assert.equal(url.searchParams.get("rel_wke"), "ice_cream");
    assert.equal(url.searchParams.has("qe"), false);
    assert.equal(url.searchParams.has("md"), false);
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
