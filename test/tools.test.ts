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
        assert.deepEqual(result.structuredContent, parsed);
        const related = await mcp.callTool({
          name: "related_words",
          arguments: { word: "happy", response_format: "json" },
        });
        const relatedParsed = JSON.parse(textOf(related));
        assert.equal(relatedParsed.relation, "associated");
        assert.equal(relatedParsed.results[0].word, "happy");
        assert.deepEqual(related.structuredContent, relatedParsed);
        const markdown = await mcp.callTool({
          name: "define_word",
          arguments: { word: "happy" },
        });
        assert.equal((markdown.structuredContent as { query?: string }).query, "happy");
      },
    );
  });

  it("forwards language, topics, and the new related-word relations", async () => {
    await withServer(
      (url) => {
        if (url.searchParams.get("rel_hom") || url.searchParams.get("rel_cns")) {
          return [
            {
              word: url.searchParams.get("rel_hom") ? "knight" : "hopper",
              tags: ["n", "f:8.8"],
              defs: ["n\tA word."],
            },
          ];
        }
        if (url.pathname === "/sug") return [{ word: "feliz", defs: ["u\tFeliz."] }];
        if (url.searchParams.get("rel_wke")) return [];
        return [{ word: "alegría", tags: ["n"], defs: ["n\tSensación de contento."] }];
      },
      async (mcp, calls) => {
        await mcp.callTool({
          name: "reverse_dictionary",
          arguments: { description: "felicidad", topics: "Happiness", language: "es" },
        });
        await mcp.callTool({
          name: "search_words",
          arguments: { pattern: "fel*", meaning: "felicidad", topics: "Happiness", language: "es" },
        });
        const homophones = await mcp.callTool({
          name: "related_words",
          arguments: { word: "night", relation: "homophones" },
        });
        await mcp.callTool({
          name: "related_words",
          arguments: { word: "happy", relation: "consonant_match" },
        });
        await mcp.callTool({
          name: "usage_examples",
          arguments: { word: "feliz", language: "es" },
        });
        await mcp.callTool({
          name: "word_suggestions",
          arguments: { text: "fel", language: "es" },
        });

        assert.equal(calls[0].searchParams.get("v"), "es");
        assert.equal(calls[0].searchParams.get("topics"), "Happiness");
        assert.equal(calls[1].searchParams.get("v"), "es");
        assert.equal(calls[1].searchParams.get("topics"), "Happiness");
        assert.equal(calls[2].searchParams.get("rel_hom"), "night");
        assert.match(textOf(homophones), /1\. \*\*knight\*\* _\(noun, 8\.8\/million\)_/);
        assert.equal(calls[3].searchParams.get("rel_cns"), "happy");
        assert.equal(calls[4].searchParams.get("v"), "es");
        assert.equal(calls[5].pathname, "/sug");
        assert.equal(calls[5].searchParams.get("v"), "es");
      },
    );
  });

  it("word_cluster resolves a word's cluster and lists members by cluster_id", async () => {
    const clusterTags = [
      "cluster:2726",
      'cluster_titles:{"2726":["Ups and downs","Ups and downs","Ups and downs","33"]}',
    ];
    await withServer(
      (url) => {
        if (url.searchParams.get("sp") === "serendipity") {
          return [
            {
              word: "serendipity",
              score: 319109,
              tags: clusterTags,
              defs: ["n\tA lucky chance."],
            },
          ];
        }
        if (url.searchParams.get("rel_cls") === "2726") {
          return [
            {
              word: "adventure",
              score: 1000000,
              tags: [...clusterTags, "n", "f:9.3"],
              defs: ["n\tAn undertaking."],
            },
          ];
        }
        return [];
      },
      async (mcp, calls) => {
        const byWord = await mcp.callTool({
          name: "word_cluster",
          arguments: { word: "serendipity", max_results: 3 },
        });
        assert.equal(calls[0].searchParams.get("sp"), "serendipity");
        assert.equal(calls[0].searchParams.get("md"), "dc");
        assert.equal(calls[1].searchParams.get("rel_cls"), "2726");
        assert.equal(calls[1].searchParams.get("rand"), "1");
        assert.equal(calls[1].searchParams.get("md"), "dpfc");
        assert.match(textOf(byWord), /\*\*Concept cluster 2726 — Ups and downs\*\*/);
        assert.match(textOf(byWord), /1\. \*\*adventure\*\* _\(noun, 9\.3\/million\)_/);
        const structured = byWord.structuredContent as {
          word?: string;
          cluster: { id: string; title?: string; subjectId?: number };
          results: Array<{ word: string }>;
        };
        assert.equal(structured.word, "serendipity");
        assert.equal(structured.cluster.id, "2726");
        assert.equal(structured.cluster.title, "Ups and downs");
        assert.equal(structured.cluster.subjectId, 33);
        assert.equal(structured.results[0].word, "adventure");

        const byId = await mcp.callTool({
          name: "word_cluster",
          arguments: { cluster_id: "2726", max_results: 1 },
        });
        assert.equal(calls[2].searchParams.get("rel_cls"), "2726");
        assert.equal((byId.structuredContent as { word?: string }).word, undefined);
        assert.equal(
          (byId.structuredContent as { cluster: { title?: string } }).cluster.title,
          "Ups and downs",
        );

        const missing = await mcp.callTool({
          name: "word_cluster",
          arguments: { word: "zzzz" },
        });
        assert.match(textOf(missing), /No concept cluster found for \*\*zzzz\*\*\./);
        assert.equal((missing.structuredContent as { cluster: unknown }).cluster, null);

        const invalid = await mcp.callTool({ name: "word_cluster", arguments: {} });
        assert.equal(invalid.isError, true);
        assert.match(textOf(invalid), /Provide either `word` or `cluster_id`/);
      },
    );
  });

  it("word_report composes definitions, thesaurus, usage, stats, rhymes, and related words", async () => {
    await withServer(
      (url) => {
        const params = url.searchParams;
        if (params.get("k") === "olt_spellcheck") return [{ word: "happy" }];
        if (params.get("sp") === "serendipity") {
          return [
            {
              word: "serendipity",
              numSyllables: 5,
              tags: [
                "n",
                "pron:S EH2 R AH0 N D IH1 P IH0 T IY0",
                "year_avg:1959.306",
                "f_lyr:1.2",
              ],
              defs: ["n\tLucky chance."],
              pronInfo: { phones: ["S", "EH"] },
            },
          ];
        }
        if (params.has("rel_syn")) {
          return [{ word: "fortune", tags: ["n", "f:20"], defs: ["n\tLuck."] }];
        }
        if (params.has("rel_ant")) {
          return [{ word: "misfortune", tags: ["n"], defs: ["n\tBad luck."] }];
        }
        if (params.has("rel_wke")) {
          return [{ word: "q:NOUN:Book:Lucky <b>serendipity</b>." }];
        }
        if (params.has("rel_rhy")) {
          return [{ word: "felicity", numSyllables: 4 }];
        }
        if (params.has("rel_trg")) {
          return [{ word: "chance", tags: ["n"], defs: ["n\tLuck."] }];
        }
        return [];
      },
      async (mcp, calls) => {
        const result = await mcp.callTool({
          name: "word_report",
          arguments: {
            word: "serendipity",
            include_rhymes: true,
            include_related: true,
            max_examples: 2,
            max_synonyms: 5,
            max_definitions: 2,
          },
        });
        const text = textOf(result);
        assert.match(text, /## Definition/);
        assert.match(text, /### serendipity/);
        assert.match(text, /## Synonyms/);
        assert.match(text, /\*\*fortune\*\*/);
        assert.match(text, /## Antonyms/);
        assert.match(text, /\*\*misfortune\*\*/);
        assert.match(text, /## Usage/);
        assert.match(text, /\*\*serendipity\*\*/);
        assert.match(text, /## Statistics/);
        assert.match(text, /Mean usage year: 1959/);
        assert.match(text, /## Rhymes/);
        assert.match(text, /- felicity \(4 syllables\)/);
        assert.match(text, /## Related words/);
        assert.match(text, /\*\*chance\*\*/);

        const structured = result.structuredContent as {
          word: string;
          entry: { word: string } | null;
          thesaurus?: { synonyms: Array<{ word: string }>; antonyms: Array<{ word: string }> };
          usage?: { examples: Array<{ sentence: string }> };
          stats?: { yearAverage?: number } | null;
          rhymes?: Array<{ word: string }>;
          related?: Array<{ word: string }>;
        };
        assert.equal(structured.word, "serendipity");
        assert.equal(structured.entry?.word, "serendipity");
        assert.equal(structured.thesaurus?.synonyms[0].word, "fortune");
        assert.equal(structured.thesaurus?.antonyms[0].word, "misfortune");
        assert.match(structured.usage?.examples[0].sentence ?? "", /\*\*serendipity\*\*/);
        assert.equal(structured.stats?.yearAverage, 1959.306);
        assert.equal(structured.rhymes?.[0].word, "felicity");
        assert.equal(structured.related?.[0].word, "chance");

        const spCall = calls.find((url) => url.searchParams.get("sp") === "serendipity");
        assert.equal(spCall?.searchParams.get("md"), "dpsrfqy");
        const synCall = calls.find((url) => url.searchParams.has("rel_syn"));
        assert.equal(synCall?.searchParams.get("max"), "5");

        const missing = await mcp.callTool({
          name: "word_report",
          arguments: { word: "happpy" },
        });
        assert.match(textOf(missing), /No exact match found for \*\*happpy\*\*/);
        assert.match(textOf(missing), /Did you mean: \*\*happy\*\*/);
        assert.deepEqual((missing.structuredContent as { suggestions: string[] }).suggestions, [
          "happy",
        ]);
      },
    );
  });

  it("exposes MCP prompts", async () => {
    await withServer(
      () => [],
      async (mcp) => {
        const prompts = await mcp.listPrompts();
        assert.deepEqual(
          prompts.prompts.map((prompt) => prompt.name).sort(),
          ["solve-crossword", "vocabulary-builder", "word-choice"],
        );
        const crossword = await mcp.getPrompt({
          name: "solve-crossword",
          arguments: { clue: "joyful feeling", pattern: "??????" },
        });
        const crosswordText =
          crossword.messages[0]?.content.type === "text"
            ? crossword.messages[0].content.text
            : "";
        assert.match(crosswordText, /joyful feeling/);
        assert.match(crosswordText, /search_words/);

        const vocab = await mcp.getPrompt({
          name: "vocabulary-builder",
          arguments: { word: "serendipity" },
        });
        const vocabText =
          vocab.messages[0]?.content.type === "text" ? vocab.messages[0].content.text : "";
        assert.match(vocabText, /word_report/);
        assert.match(vocabText, /serendipity/);

        const choice = await mcp.getPrompt({
          name: "word-choice",
          arguments: { words: "happy, glad, cheerful", context: "a birthday card" },
        });
        const choiceText =
          choice.messages[0]?.content.type === "text" ? choice.messages[0].content.text : "";
        assert.match(choiceText, /`happy`, `glad`, `cheerful`/);
        assert.match(choiceText, /a birthday card/);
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
