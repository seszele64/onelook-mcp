import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { OneLookClient } from "../src/client.js";
import { clusterInfoOf, wordStatsOf } from "../src/format.js";

const live = process.env.LIVE_TESTS === "1";
const client = new OneLookClient({ baseUrl: process.env.ONELOOK_API_BASE_URL });

describe("live OneLook API contract", { skip: !live }, () => {
  it("returns definitions, pronunciation, and parts of speech for a lookup", { timeout: 30_000 }, async () => {
    const entries = await client.words({ sp: "serendipity", md: "dsrp", max: 1 });
    assert.ok(entries.length > 0, "expected at least one entry");
    const entry = entries[0];
    assert.equal(entry.word.toLowerCase(), "serendipity");
    assert.ok((entry.defs?.length ?? 0) > 0, "expected definitions");
    assert.ok(entry.defs?.some((def) => def.includes("\t")), "expected `<pos>\\t<def>` format");
    assert.ok(entry.tags?.some((tag) => tag.startsWith("pron:")), "expected pronunciation tag");
    assert.ok(typeof entry.numSyllables === "number", "expected syllable count");
  });

  it("supports sound constraints and relation parameters", { timeout: 30_000 }, async () => {
    const [sounds, related, synonyms] = await Promise.all([
      client.words({ sl: "fonetic", md: "dpsf", max: 5 }),
      client.words({ rel_trg: "happy", md: "dpf", max: 5 }),
      client.words({ rel_syn: "happy", md: "dpf", max: 5 }),
    ]);
    assert.ok(sounds.some((entry) => entry.word.toLowerCase() === "phonetic"));
    assert.ok(related.length > 0, "expected associated words");
    assert.ok(synonyms.length > 0, "expected synonyms");
  });

  it("returns usage examples and timeline without the v parameter", { timeout: 30_000 }, async () => {
    const result = await client.usageExamples("serendipity", { max: 2 });
    assert.ok(result.examples.length > 0, "expected usage examples");
    assert.ok(result.timeline, "expected a timeline");
    assert.equal(typeof result.timeline.firstYear, "number");
    assert.ok(Object.keys(result.timeline.probs ?? {}).length > 0, "expected decade probs");
  });

  it("returns prefix and fuzzy suggestions from /sug", { timeout: 30_000 }, async () => {
    const [prefix, fuzzy] = await Promise.all([
      client.suggest("hap", { max: 4 }),
      client.suggest("happpy", { fuzzy: true, max: 4 }),
    ]);
    assert.ok(prefix.length > 0, "expected prefix suggestions");
    assert.ok(prefix.some((entry) => entry.word.toLowerCase().startsWith("hap")));
    assert.ok(
      fuzzy.some((entry) => entry.word.toLowerCase() === "happy"),
      "expected fuzzy suggestion happy",
    );
  });

  it("returns corpus stats tags and pronInfo metadata", { timeout: 30_000 }, async () => {
    const entries = await client.words({ sp: "happy", md: "dpsrfqy", max: 1 });
    assert.ok(entries.length > 0, "expected an entry");
    const entry = entries[0];
    assert.ok(entry.tags?.some((tag) => tag.startsWith("year_avg:")), "expected year_avg tag");
    assert.ok(entry.pronInfo?.phones?.length, "expected pronInfo.phones");
    const stats = wordStatsOf(entry);
    assert.equal(typeof stats.yearAverage, "number");
  });

  it("supports Spanish, topics, homophones, and consonant matches", { timeout: 30_000 }, async () => {
    const [spanish, topics, homophones, consonants] = await Promise.all([
      client.words({ sp: "feliz", md: "dsrp", max: 1, v: "es" }),
      client.words({ ml: "happy", topics: "Happiness", md: "dp", max: 3 }),
      client.words({ rel_hom: "night", md: "dp", max: 3 }),
      client.words({ rel_cns: "happy", md: "dp", max: 3 }),
    ]);
    assert.ok(spanish.some((entry) => entry.word.toLowerCase() === "feliz"));
    assert.ok(topics.length > 0, "expected topic-boosted results");
    assert.ok(homophones.some((entry) => entry.word.toLowerCase() === "knight"));
    assert.ok(consonants.length > 0, "expected consonant matches");
  });

  it("returns concept cluster metadata and member words", { timeout: 30_000 }, async () => {
    const lookup = await client.words({ sp: "serendipity", md: "dc", max: 1 });
    const info = lookup.map((entry) => clusterInfoOf(entry)).find(Boolean);
    assert.ok(info, "expected cluster metadata");
    const members = await client.words({ rel_cls: info.id, rand: "1", md: "dpfc", max: 5 });
    assert.ok(members.length > 0, "expected cluster members");
    const memberInfo = clusterInfoOf(members[0], info.id);
    assert.equal(memberInfo?.id, info.id);
    assert.ok(memberInfo?.title, "expected a cluster title");
  });
});
