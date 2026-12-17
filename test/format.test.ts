import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatDefinitions,
  formatMeaningResults,
  formatRhymes,
  parseDefinition,
  pronunciationOf,
} from "../src/format.js";
import type { OneLookEntry } from "../src/client.js";

const happy: OneLookEntry = {
  word: "happy",
  score: 165077,
  numSyllables: 2,
  tags: ["adj", "v", "pron:HH AE1 P IY0 "],
  defs: [
    "adj\tHaving a feeling arising from a sense of well-being. ",
    "adj\tFortunate, lucky. ",
    "v\t(informal) To become happy. ",
  ],
};

describe("parseDefinition", () => {
  it("splits part of speech and text", () => {
    assert.deepEqual(parseDefinition("n\tA challenge, trial. "), {
      pos: "n",
      label: "noun",
      text: "A challenge, trial.",
    });
  });

  it("handles definitions without a tab", () => {
    assert.deepEqual(parseDefinition("Plain text"), {
      pos: "",
      label: "",
      text: "Plain text",
    });
  });
});

describe("formatDefinitions", () => {
  it("groups definitions by part of speech and shows metadata", () => {
    const out = formatDefinitions([happy], { maxDefinitions: 5 });
    assert.match(
      out,
      /^### happy _\(adjective, verb, 2 syllables, \/HH AE1 P IY0\/\)_/,
    );
    assert.match(out, /\*\*adjective\*\*\n- Having a feeling/);
    assert.match(out, /\*\*verb\*\*\n- \(informal\) To become happy\./);
  });

  it("caps definitions and notes how many were hidden", () => {
    const out = formatDefinitions([happy], { maxDefinitions: 2 });
    assert.doesNotMatch(out, /To become happy/);
    assert.match(out, /…and 1 more definition/);
  });

  it("truncates overly long definitions", () => {
    const long = "word ".repeat(200).trim();
    const out = formatDefinitions(
      [{ word: "verbose", defs: [`n\t${long}`] }],
      { maxDefinitions: 1, maxDefinitionChars: 60 },
    );
    const defLine = out.split("\n").find((line) => line.startsWith("- "));
    assert.ok(defLine);
    assert.ok(defLine.length <= 62, `definition line too long: ${defLine.length}`);
    assert.ok(defLine.endsWith("…"));
  });

  it("enforces a total output budget and notes omissions", () => {
    const entries: OneLookEntry[] = Array.from({ length: 10 }, (_, index) => ({
      word: `word${index}`,
      defs: [`n\t${"definition text ".repeat(20).trim()}`],
    }));
    const out = formatDefinitions(entries, {
      maxDefinitions: 1,
      maxDefinitionChars: 300,
      maxTotalChars: 500,
    });
    assert.ok(out.length <= 700, `output too long: ${out.length}`);
    assert.match(out, /more match\(es\) omitted \(output limit reached\)/);
  });

  it("handles empty results and missing definitions", () => {
    assert.equal(formatDefinitions([], { maxDefinitions: 5 }), "No matches found.");
    const out = formatDefinitions([{ word: "zzzz" }], { maxDefinitions: 5 });
    assert.match(out, /_No definitions available\._/);
  });
});

describe("formatMeaningResults", () => {
  const entries: OneLookEntry[] = [
    {
      word: "rejoicing",
      tags: ["syn", "v"],
      defs: ["n\tAn act of showing joy. ", "v\tPresent participle of rejoice. "],
    },
    {
      word: "euphoria",
      tags: ["n"],
      defs: ["n\tAn excited state of joy. "],
    },
  ];

  it("numbers results, marks synonyms, and includes definitions", () => {
    const out = formatMeaningResults(entries, { includeDefinitions: true, maxDefinitions: 1 });
    assert.equal(
      out,
      "1. **rejoicing** _(synonym)_ — (noun) An act of showing joy.\n" +
        "2. **euphoria** — (noun) An excited state of joy.",
    );
  });

  it("can omit definitions", () => {
    const out = formatMeaningResults(entries, { includeDefinitions: false, maxDefinitions: 1 });
    assert.equal(out, "1. **rejoicing** _(synonym)_\n2. **euphoria**");
  });
});

describe("formatRhymes", () => {
  it("lists words with syllable counts", () => {
    const out = formatRhymes([
      { word: "cat", numSyllables: 1 },
      { word: "combat", numSyllables: 2 },
    ]);
    assert.equal(out, "- cat (1 syllable)\n- combat (2 syllables)");
  });

  it("handles empty results", () => {
    assert.equal(formatRhymes([]), "No rhymes found.");
  });
});

describe("pronunciationOf", () => {
  it("extracts pronunciation tags", () => {
    assert.equal(pronunciationOf(happy), "HH AE1 P IY0");
    assert.equal(pronunciationOf({ word: "x" }), undefined);
  });
});
