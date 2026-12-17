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

  it("thesaurus uses rel_syn/rel_ant with pos and md=dpf", async () => {
    await withServer(
      (url) =>
        url.searchParams.has("rel_syn")
          ? [
              {
                word: "blissful",
                tags: ["adj", "f:0.845969"],
                defs: ["adj\tExtremely happy."],
              },
            ]
          : [{ word: "sad", tags: ["adj", "f:16.4"], defs: ["adj\tUnhappy."] }],
      async (mcp, calls) => {
        const synonyms = await mcp.callTool({
          name: "thesaurus",
          arguments: { word: "happy", part_of_speech: "adj" },
        });
        const antonyms = await mcp.callTool({
          name: "thesaurus",
          arguments: { word: "happy", relation: "antonyms", max_results: 5 },
        });

        assert.match(
          textOf(synonyms),
          /1\. \*\*blissful\*\* _\(adjective, 0\.8\/million\)_ — \(adjective\) Extremely happy\./,
        );
        assert.match(textOf(antonyms), /1\. \*\*sad\*\* _\(adjective, 16\.4\/million\)_/);
        assert.equal(calls[0].searchParams.get("rel_syn"), "happy");
        assert.equal(calls[0].searchParams.get("pos"), "adj");
        assert.equal(calls[0].searchParams.get("md"), "dpf");
        assert.equal(calls[1].searchParams.get("rel_ant"), "happy");
        assert.equal(calls[1].searchParams.has("rel_syn"), false);
        assert.equal(calls[1].searchParams.get("max"), "5");
      },
    );
  });

  it("thesaurus reports when no relation matches exist", async () => {
    await withServer(
      () => [],
      async (mcp) => {
        const result = await mcp.callTool({
          name: "thesaurus",
          arguments: { word: "zzzz", relation: "antonyms", part_of_speech: "v" },
        });
        assert.match(textOf(result), /No antonyms found for \*\*zzzz\*\* \(v\)\./);
      },
    );
  });

  it("usage_examples requests rel_wke with timeline params and formats results", async () => {
    const timeline = {
      word: "happy",
      probs: { pre_1800: 232.39, "1900": 184.12, "2000": 198.31 },
      mean_year: 1991.74,
      first_year: 1587,
      first_year_5books: 1711,
    };
    await withServer(
      () => [
        { word: "happy", score: 2147483647, tags: ["query", `rel:${JSON.stringify(timeline)}`] },
        { word: "q:ADJ:David Lynch:Very, very <b>happy</b>." },
      ],
      async (mcp, calls) => {
        const result = await mcp.callTool({
          name: "usage_examples",
          arguments: { word: "happy", part_of_speech: "adj", max_results: 3 },
        });
        const text = textOf(result);
        assert.match(text, /Usage timeline for happy/);
        assert.match(text, /First recorded: 1587/);
        assert.match(text, /Mean usage year: 1992/);
        assert.match(text, /1\. _\(adj — David Lynch\)_ Very, very \*\*happy\*\*\./);
        const url = calls[0];
        assert.equal(url.searchParams.get("rel_wke"), "happy");
        assert.equal(url.searchParams.get("pos"), "adj");
        assert.equal(url.searchParams.get("qe"), "rel_wke");
        assert.equal(url.searchParams.get("md"), "x");
        assert.equal(url.searchParams.get("nonorm"), "1");
        assert.equal(url.searchParams.get("relref"), "wmd");
        assert.equal(url.searchParams.get("max"), "4");
      },
    );
  });

  it("usage_examples can skip the timeline", async () => {
    await withServer(
      () => [{ word: "q:ADJ:Lewis Carroll:How <b>curious</b> everything is." }],
      async (mcp, calls) => {
        const result = await mcp.callTool({
          name: "usage_examples",
          arguments: { word: "curious", include_timeline: false, max_results: 2 },
        });
        const text = textOf(result);
        assert.doesNotMatch(text, /Usage timeline/);
        assert.match(text, /\*\*curious\*\*/);
        const url = calls[0];
        assert.equal(url.searchParams.has("qe"), false);
        assert.equal(url.searchParams.has("md"), false);
        assert.equal(url.searchParams.get("max"), "2");
      },
    );
  });

  it("sounds_like maps modes to sl constraints and formats results", async () => {
    await withServer(
      () => [
        { word: "phonetic", numSyllables: 3, tags: ["adj", "f:1.2"], defs: ["adj\tOf sound."] },
      ],
      async (mcp, calls) => {
        const sounds = await mcp.callTool({
          name: "sounds_like",
          arguments: {
            mode: "sounds_like",
            value: "fonetic",
            meaning: "sound",
            part_of_speech: "adj",
          },
        });
        await mcp.callTool({
          name: "sounds_like",
          arguments: { mode: "syllables", value: "3" },
        });
        await mcp.callTool({
          name: "sounds_like",
          arguments: { mode: "rhyme", value: "cat" },
        });
        await mcp.callTool({
          name: "sounds_like",
          arguments: { mode: "stress", value: "10" },
        });
        await mcp.callTool({
          name: "sounds_like",
          arguments: { mode: "vowel", value: "ball" },
        });

        assert.match(
          textOf(sounds),
          /1\. \*\*phonetic\*\* _\(adjective, 3 syllables, 1\.2\/million\)_ — \(adjective\) Of sound\./,
        );
        assert.equal(calls[0].searchParams.get("sl"), "fonetic");
        assert.equal(calls[0].searchParams.get("ml"), "sound");
        assert.equal(calls[0].searchParams.get("pos"), "adj");
        assert.equal(calls[0].searchParams.get("md"), "dpsf");
        assert.equal(calls[1].searchParams.get("sl"), "pp:???");
        assert.equal(calls[2].searchParams.get("sl"), "rhy:cat");
        assert.equal(calls[3].searchParams.get("sl"), "stress:10");
        assert.equal(calls[4].searchParams.get("sl"), "vowels:ball");
      },
    );
  });

  it("related_words maps relations to rel_* params and formats results", async () => {
    const mapping: Array<[string, string]> = [
      ["associated", "rel_trg"],
      ["nouns_modified_by_adjective", "rel_jja"],
      ["adjectives_for_noun", "rel_jjb"],
      ["more_specific", "rel_spc"],
      ["more_general", "rel_gen"],
      ["comprises", "rel_com"],
      ["part_of", "rel_par"],
    ];
    await withServer(
      () => [{ word: "life", tags: ["n", "f:120.5"], defs: ["n\tExistence."] }],
      async (mcp, calls) => {
        const results = [];
        for (const [relation] of mapping) {
          results.push(
            await mcp.callTool({
              name: "related_words",
              arguments: { word: "happy", relation },
            }),
          );
        }
        mapping.forEach(([, param], index) => {
          assert.equal(calls[index].searchParams.get(param), "happy");
          assert.equal(calls[index].searchParams.get("md"), "dpf");
        });
        assert.match(
          textOf(results[1]),
          /1\. \*\*life\*\* _\(noun, 120\.5\/million\)_ — \(noun\) Existence\./,
        );
      },
    );
  });

  it("related_words reports when a relation has no matches", async () => {
    await withServer(
      () => [],
      async (mcp) => {
        const result = await mcp.callTool({
          name: "related_words",
          arguments: { word: "zzzz", relation: "part_of" },
        });
        assert.match(textOf(result), /No wholes or groups it is part of found for \*\*zzzz\*\*\./);
      },
    );
  });

  it("word_suggestions calls /sug in prefix and fuzzy modes and formats glosses", async () => {
    await withServer(
      (url) =>
        url.searchParams.get("v") === "ol_gte2_suggest"
          ? [{ word: "happy", score: 9999998, defs: ["u\tFeeling pleasure."] }]
          : [{ word: "hapless", score: 57034, defs: ["u\tUnlucky."] }],
      async (mcp, calls) => {
        const prefix = await mcp.callTool({
          name: "word_suggestions",
          arguments: { text: "hap", max_results: 3 },
        });
        const fuzzy = await mcp.callTool({
          name: "word_suggestions",
          arguments: { text: "happpy", fuzzy: true },
        });
        assert.match(textOf(prefix), /1\. \*\*hapless\*\* — Unlucky\./);
        assert.match(textOf(fuzzy), /1\. \*\*happy\*\* — Feeling pleasure\./);
        assert.equal(calls[0].pathname, "/sug");
        assert.equal(calls[0].searchParams.get("v"), "ol_gte2");
        assert.equal(calls[0].searchParams.get("s"), "hap");
        assert.equal(calls[0].searchParams.get("max"), "3");
        assert.equal(calls[1].searchParams.get("v"), "ol_gte2_suggest");
        assert.equal(calls[1].searchParams.get("s"), "happpy");
      },
    );
  });

  it("word_stats requests corpus metadata and formats stats with pronunciation", async () => {
    await withServer(
      (url) =>
        url.searchParams.get("k") === "olt_spellcheck"
          ? [{ word: "happy", score: 21042 }]
          : [
              {
                word: "happy",
                numSyllables: 2,
                tags: [
                  "adj",
                  "pron:HH AE1 P IY0 ",
                  "year_avg:1959.306",
                  "f_lyr:45.799",
                  "f_legal:4.623",
                  "f_etym:11.000",
                  "f_hu:270159.000",
                ],
                pronInfo: { word: "happy", phones: ["HH", "AE", "P", "IY"] },
              },
            ],
      async (mcp, calls) => {
        const result = await mcp.callTool({ name: "word_stats", arguments: { word: "happy" } });
        const text = textOf(result);
        assert.match(text, /\*\*Word stats for happy\*\*/);
        assert.match(text, /- Mean usage year: 1959/);
        assert.match(text, /- Phonemes: HH AE P IY/);
        assert.equal(calls[0].searchParams.get("sp"), "happy");
        assert.equal(calls[0].searchParams.get("md"), "dpsrfqy");

        const missing = await mcp.callTool({ name: "word_stats", arguments: { word: "happpy" } });
        assert.match(
          textOf(missing),
          /No entry found for \*\*happpy\*\*\. Did you mean: \*\*happy\*\*\?/,
        );
      },
    );
  });

  it("response_format json returns stable structured data", async () => {
    await withServer(
      () => [
        { word: "happy", tags: ["adj"], defs: ["adj\tGlad."] },
        { word: "sappy", tags: ["adj"], defs: ["adj\tSappy."] },
      ],
      async (mcp) => {
        const result = await mcp.callTool({
          name: "define_word",
          arguments: { word: "happy", response_format: "json" },
        });
        assert.equal(result.isError, undefined);
        const parsed = JSON.parse(textOf(result));
        assert.equal(parsed.query, "happy");
        assert.equal(parsed.exact[0].word, "happy");
        assert.equal(parsed.related[0].word, "sappy");
        const related = await mcp.callTool({
          name: "related_words",
          arguments: { word: "happy", response_format: "json" },
        });
        const relatedParsed = JSON.parse(textOf(related));
        assert.equal(relatedParsed.relation, "associated");
        assert.equal(relatedParsed.results[0].word, "happy");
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
