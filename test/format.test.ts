import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clusterInfoOf,
  formatCluster,
  formatDefinitions,
  formatMeaningResults,
  formatRhymes,
  formatSuggestions,
  formatThesaurus,
  formatUsageExamples,
  formatWordStats,
  frequencyOf,
  parseDefinition,
  pronunciationOf,
  wordStatsOf,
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

describe("frequencyOf", () => {
  it("extracts frequency tags", () => {
    assert.equal(frequencyOf({ word: "happy", tags: ["adj", "f:48.232321"] }), 48.232321);
    assert.equal(frequencyOf({ word: "happy", tags: ["adj"] }), undefined);
  });
});

describe("formatThesaurus", () => {
  it("shows POS, frequency, and definitions", () => {
    const out = formatThesaurus(
      [
        {
          word: "blessed",
          tags: ["adj", "v", "f:11.081943"],
          defs: ["adj\tHaving divine aid.", "v\tMade holy."],
        },
        { word: "blissful", tags: ["adj", "f:0.845969"], defs: ["adj\tExtremely happy."] },
      ],
      { includeDefinitions: true, maxDefinitions: 1 },
    );
    assert.equal(
      out,
      "1. **blessed** _(adjective, verb, 11.1/million)_ — (adjective) Having divine aid.\n" +
        "2. **blissful** _(adjective, 0.8/million)_ — (adjective) Extremely happy.",
    );
  });

  it("can omit definitions and shows only the word when no meta exists", () => {
    const out = formatThesaurus([{ word: "glad" }], {
      includeDefinitions: false,
      maxDefinitions: 1,
    });
    assert.equal(out, "1. **glad**");
    assert.equal(
      formatThesaurus([], { includeDefinitions: true, maxDefinitions: 1 }),
      "No matching words found.",
    );
  });
});

describe("formatUsageExamples", () => {
  it("formats timeline and examples", () => {
    const out = formatUsageExamples(
      {
        timeline: {
          firstYear: 1587,
          firstYear5Books: 1711,
          meanYear: 1991.74,
          probs: { pre_1800: 232.39, "1900": 184.12, "2000": 198.31 },
          raw: {},
        },
        examples: [
          { kind: "q", pos: "adj", source: "David Lynch", sentence: "Very **happy** today." },
          { kind: "q", sentence: "No source here." },
        ],
      },
      { word: "happy" },
    );
    assert.match(out, /\*\*Usage timeline for happy\*\*/);
    assert.match(out, /First recorded: 1587 \(in 5\+ books: 1711\)/);
    assert.match(out, /Mean usage year: 1992/);
    assert.match(out, /peak: pre_1800 232\.4/);
    assert.match(out, /1\. _\(adj — David Lynch\)_ Very \*\*happy\*\* today\./);
    assert.match(out, /2\. No source here\./);
  });

  it("handles missing timeline and examples", () => {
    const noTimeline = formatUsageExamples(
      { examples: [{ kind: "q", sentence: "Hello." }] },
      { word: "hi" },
    );
    assert.doesNotMatch(noTimeline, /Usage timeline/);
    assert.match(noTimeline, /Hello\./);

    const none = formatUsageExamples({ examples: [] }, { word: "zzzz" });
    assert.equal(none, "No usage examples or timeline found for **zzzz**.");
  });
});

describe("formatSuggestions", () => {
  it("lists suggestions with short glosses", () => {
    const out = formatSuggestions(
      [
        { word: "happy", score: 1, defs: ["u\tFeeling pleasure or _contentment."] },
        { word: "hapless", score: 2, defs: ["u\tUnlucky."] },
        { word: "haphazard", score: 3 },
      ],
      { text: "hap" },
    );
    assert.equal(
      out,
      "1. **happy** — Feeling pleasure or _contentment.\n" +
        "2. **hapless** — Unlucky.\n" +
        "3. **haphazard**",
    );
  });

  it("handles empty suggestions", () => {
    assert.equal(formatSuggestions([], { text: "zzzz" }), "No suggestions found for **zzzz**.");
  });
});

describe("wordStatsOf and formatWordStats", () => {
  const statsEntry: OneLookEntry = {
    word: "happy",
    numSyllables: 2,
    tags: [
      "adj",
      "v",
      "pron:HH AE1 P IY0 ",
      "year_avg:1959.306",
      "f_lyr:45.799",
      "f_legal:4.623",
      "f_etym:11.000",
      "f_hu:270159.000",
    ],
    pronInfo: {
      word: "happy",
      phones: ["HH", "AE", "P", "IY"],
      segments: [{ start: 0, end: 1, phones: ["HH", "AE"] }],
    },
  };

  it("extracts usage tags and pronunciation details", () => {
    const stats = wordStatsOf(statsEntry);
    assert.equal(stats.yearAverage, 1959.306);
    assert.equal(stats.fLyr, 45.799);
    assert.equal(stats.fLegal, 4.623);
    assert.equal(stats.fEtym, 11);
    assert.equal(stats.fHu, 270159);
    assert.deepEqual(stats.phones, ["HH", "AE", "P", "IY"]);
    assert.equal(stats.segments?.length, 1);
  });

  it("formats stats as readable Markdown", () => {
    const out = formatWordStats(statsEntry, { word: "happy" });
    assert.match(out, /\*\*Word stats for happy\*\*/);
    assert.match(out, /- Parts of speech: adjective, verb/);
    assert.match(out, /- Pronunciation: \/HH AE1 P IY0\//);
    assert.match(out, /- Syllables: 2/);
    assert.match(out, /- Phonemes: HH AE P IY/);
    assert.match(out, /- Mean usage year: 1959/);
    assert.match(
      out,
      /- Corpus frequencies: lyrics 45\.8\/million, legal 4\.6\/million, etymology 11\.0\/million, f_hu 270159/,
    );
  });

  it("reports when no stats are available", () => {
    assert.equal(
      formatWordStats({ word: "zzzz" }, { word: "zzzz" }),
      "No usage stats available for **zzzz**.",
    );
  });
});

describe("clusterInfoOf and formatCluster", () => {
  const entry: OneLookEntry = {
    word: "serendipity",
    tags: [
      "cluster:2726",
      'cluster_titles:{"2726":["Ups and downs","Ups and downs","Ups and downs","33"]}',
    ],
  };

  it("parses cluster metadata from tags", () => {
    assert.deepEqual(clusterInfoOf(entry), {
      id: "2726",
      title: "Ups and downs",
      shortTitle: "Ups and downs",
      subjectId: 33,
    });
  });

  it("uses a fallback id and ignores malformed metadata", () => {
    assert.deepEqual(clusterInfoOf({ word: "x", tags: ["cluster_titles:not-json"] }, "42"), {
      id: "42",
    });
    assert.equal(clusterInfoOf({ word: "x" }), undefined);
  });

  it("formats a cluster header and its members", () => {
    const info = { id: "2726", title: "Ups and downs", shortTitle: "Ups and downs", subjectId: 33 };
    const out = formatCluster(
      info,
      [
        {
          word: "adventure",
          tags: ["n", "f:9.3"],
          defs: ["n\tAn undertaking."],
        },
      ],
      { includeDefinitions: true, maxDefinitions: 1 },
    );
    assert.match(out, /\*\*Concept cluster 2726 — Ups and downs\*\*/);
    assert.match(out, /- Subject id: 33/);
    assert.match(out, /1\. \*\*adventure\*\* _\(noun, 9\.3\/million\)_ — \(noun\) An undertaking\./);
    assert.match(
      formatCluster(undefined, [], { includeDefinitions: true, maxDefinitions: 1 }),
      /No words found in this cluster\./,
    );
  });
});

describe("pronunciationOf", () => {
  it("extracts pronunciation tags", () => {
    assert.equal(pronunciationOf(happy), "HH AE1 P IY0");
    assert.equal(pronunciationOf({ word: "x" }), undefined);
  });
});
