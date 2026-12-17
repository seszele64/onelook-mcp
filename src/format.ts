import type { OneLookEntry, UsageExamplesResult } from "./client.js";

export const DEFAULT_MAX_DEFINITION_CHARS = 300;
export const DEFAULT_MAX_TOTAL_CHARS = 6000;

const POS_LABELS: Record<string, string> = {
  n: "noun",
  v: "verb",
  adj: "adjective",
  adv: "adverb",
  u: "related",
  prop: "proper noun",
  pron: "pronoun",
  prep: "preposition",
  conj: "conjunction",
  det: "determiner",
  interj: "interjection",
  intj: "interjection",
  num: "numeral",
  art: "article",
  abbr: "abbreviation",
};

export interface ParsedDefinition {
  pos: string;
  label: string;
  text: string;
}

export function parseDefinition(raw: string): ParsedDefinition {
  const tab = raw.indexOf("\t");
  const pos = tab === -1 ? "" : raw.slice(0, tab).trim();
  const text = (tab === -1 ? raw : raw.slice(tab + 1)).trim();
  return {
    pos,
    label: POS_LABELS[pos] ?? pos,
    text,
  };
}

export function pronunciationOf(entry: OneLookEntry): string | undefined {
  const tag = entry.tags?.find((t) => t.startsWith("pron:"));
  return tag ? tag.slice("pron:".length).trim() : undefined;
}

export function isSynonym(entry: OneLookEntry): boolean {
  return entry.tags?.includes("syn") ?? false;
}

export function frequencyOf(entry: OneLookEntry): number | undefined {
  const tag = entry.tags?.find((t) => t.startsWith("f:"));
  if (!tag) return undefined;
  const value = Number(tag.slice("f:".length));
  return Number.isFinite(value) ? value : undefined;
}

function partsOfSpeech(entry: OneLookEntry): string[] {
  const labels: string[] = [];
  for (const tag of entry.tags ?? []) {
    const label = POS_LABELS[tag];
    if (label && tag !== "u" && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

function metaLine(entry: OneLookEntry): string {
  const parts: string[] = [...partsOfSpeech(entry)];
  if (typeof entry.numSyllables === "number") {
    parts.push(`${entry.numSyllables} syllable${entry.numSyllables === 1 ? "" : "s"}`);
  }
  const pron = pronunciationOf(entry);
  if (pron) parts.push(`/${pron}/`);
  return parts.length ? ` _(${parts.join(", ")})_` : "";
}

function flattenText(text: string): string {
  return text.replace(/\s*\n\s*/g, " ");
}

export function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  if (maxChars <= 1) return "…";
  const limit = maxChars - 1;
  const cut = text.slice(0, limit);
  const lastSpace = cut.lastIndexOf(" ");
  const trimmed = lastSpace > limit * 0.6 ? cut.slice(0, lastSpace) : cut;
  return `${trimmed.trimEnd()}…`;
}

function formatDefinitionEntry(
  entry: OneLookEntry,
  options: { maxDefinitions: number; maxDefinitionChars: number },
): string {
  const lines: string[] = [`### ${entry.word}${metaLine(entry)}`];
  const defs = (entry.defs ?? [])
    .map(parseDefinition)
    .filter((def) => def.text.length > 0);
  const shown = defs.slice(0, options.maxDefinitions);

  if (shown.length === 0) {
    lines.push("_No definitions available._");
    return lines.join("\n");
  }

  let currentLabel: string | undefined;
  for (const def of shown) {
    if (def.label && def.label !== currentLabel) {
      currentLabel = def.label;
      lines.push("", `**${def.label}**`);
    } else if (!def.label && currentLabel !== undefined) {
      currentLabel = undefined;
      lines.push("");
    }
    lines.push(`- ${truncateText(flattenText(def.text), options.maxDefinitionChars)}`);
  }

  if (defs.length > shown.length) {
    lines.push("", `_…and ${defs.length - shown.length} more definition(s)._`);
  }
  return lines.join("\n");
}

/**
 * Format dictionary lookup entries as Markdown.
 * Each definition is capped at `maxDefinitionChars`; the whole output is capped at `maxTotalChars`.
 */
export function formatDefinitions(
  entries: OneLookEntry[],
  options: {
    maxDefinitions: number;
    maxDefinitionChars?: number;
    maxTotalChars?: number;
  },
): string {
  if (entries.length === 0) return "No matches found.";

  const maxDefinitionChars = options.maxDefinitionChars ?? DEFAULT_MAX_DEFINITION_CHARS;
  const maxTotalChars = options.maxTotalChars ?? DEFAULT_MAX_TOTAL_CHARS;
  const blocks: string[] = [];
  let used = 0;

  for (let index = 0; index < entries.length; index++) {
    const block = formatDefinitionEntry(entries[index], {
      maxDefinitions: options.maxDefinitions,
      maxDefinitionChars,
    });
    const separator = blocks.length > 0 ? 2 : 0;
    if (used + separator + block.length <= maxTotalChars) {
      blocks.push(block);
      used += separator + block.length;
      continue;
    }
    if (blocks.length === 0) {
      blocks.push(truncateText(block, maxTotalChars));
      const omitted = entries.length - 1;
      if (omitted > 0) {
        blocks.push(`_…and ${omitted} more match(es) omitted (output limit reached)._`);
      }
      return blocks.join("\n\n");
    }
    blocks.push(`_…and ${entries.length - index} more match(es) omitted (output limit reached)._`);
    break;
  }

  return blocks.join("\n\n");
}

/**
 * Format reverse-dictionary / meaning-search entries as a numbered Markdown list.
 */
export function formatMeaningResults(
  entries: OneLookEntry[],
  options: {
    includeDefinitions: boolean;
    maxDefinitions: number;
    maxDefinitionChars?: number;
  },
): string {
  if (entries.length === 0) return "No matching words found.";
  const maxDefinitionChars = options.maxDefinitionChars ?? DEFAULT_MAX_DEFINITION_CHARS;

  return entries
    .map((entry, index) => {
      const synonymMark = isSynonym(entry) ? " _(synonym)_" : "";
      let line = `${index + 1}. **${entry.word}**${synonymMark}`;
      if (options.includeDefinitions) {
        const defs = (entry.defs ?? [])
          .map(parseDefinition)
          .filter((def) => def.text.length > 0)
          .slice(0, options.maxDefinitions);
        if (defs.length > 0) {
          const rendered = defs
            .map((def) => {
              const text = truncateText(flattenText(def.text), maxDefinitionChars);
              return def.label ? `(${def.label}) ${text}` : text;
            })
            .join("; ");
          line += ` — ${rendered}`;
        }
      }
      return line;
    })
    .join("\n");
}

/**
 * Format thesaurus entries (synonyms/antonyms) as a numbered Markdown list with
 * parts of speech, per-million frequency (when `md` includes `f`), and optional definitions.
 */
export function formatThesaurus(
  entries: OneLookEntry[],
  options: {
    includeDefinitions: boolean;
    maxDefinitions: number;
    maxDefinitionChars?: number;
  },
): string {
  if (entries.length === 0) return "No matching words found.";
  const maxDefinitionChars = options.maxDefinitionChars ?? DEFAULT_MAX_DEFINITION_CHARS;

  return entries
    .map((entry, index) => {
      const meta: string[] = [...partsOfSpeech(entry)];
      const frequency = frequencyOf(entry);
      if (frequency !== undefined) meta.push(`${frequency.toFixed(1)}/million`);
      let line = `${index + 1}. **${entry.word}**`;
      if (meta.length > 0) line += ` _(${meta.join(", ")})_`;
      if (options.includeDefinitions) {
        const defs = (entry.defs ?? [])
          .map(parseDefinition)
          .filter((def) => def.text.length > 0)
          .slice(0, options.maxDefinitions);
        if (defs.length > 0) {
          const rendered = defs
            .map((def) => {
              const text = truncateText(flattenText(def.text), maxDefinitionChars);
              return def.label ? `(${def.label}) ${text}` : text;
            })
            .join("; ");
          line += ` — ${rendered}`;
        }
      }
      return line;
    })
    .join("\n");
}

const SAMPLE_DECADES = new Set(["pre_1800", "1800", "1850", "1900", "1950", "2000", "2010"]);

function formatTimelineProbs(probs: Record<string, number>): string {
  const entries = Object.entries(probs)
    .filter(([key, value]) => key !== "_TOTAL_" && Number.isFinite(value))
    // Integer-like keys are enumerated before "pre_1800"; keep chronological order.
    .sort(([a], [b]) => {
      if (a === "pre_1800") return -1;
      if (b === "pre_1800") return 1;
      return Number(a) - Number(b);
    });
  if (entries.length === 0) return "";
  const peak = entries.reduce((best, current) => (current[1] > best[1] ? current : best));
  const sampled =
    entries.length <= 8 ? entries : entries.filter(([key]) => SAMPLE_DECADES.has(key));
  const shown = sampled.some(([key]) => key === peak[0]) ? sampled : [...sampled, peak];
  const parts = shown.map(([key, value]) => `${key} ${value.toFixed(1)}`);
  const peakNote =
    sampled.some(([key]) => key === peak[0])
      ? ` (peak: ${peak[0]} ${peak[1].toFixed(1)})`
      : `; peak ${peak[0]} ${peak[1].toFixed(1)}`;
  return `${parts.join(", ")}${peakNote}`;
}

/**
 * Format usage examples and (when present) the usage timeline for a word.
 */
export function formatUsageExamples(
  result: UsageExamplesResult,
  options: { word: string },
): string {
  const sections: string[] = [];
  const timeline = result.timeline;

  if (timeline) {
    const lines: string[] = [`**Usage timeline for ${options.word}**`];
    if (timeline.firstYear !== undefined) {
      let first = `- First recorded: ${timeline.firstYear}`;
      if (timeline.firstYear5Books !== undefined) {
        first += ` (in 5+ books: ${timeline.firstYear5Books})`;
      }
      lines.push(first);
    }
    if (timeline.meanYear !== undefined) {
      lines.push(`- Mean usage year: ${Math.round(timeline.meanYear)}`);
    }
    if (timeline.probs) {
      const summary = formatTimelineProbs(timeline.probs);
      if (summary) lines.push(`- Mentions per million words by decade: ${summary}`);
    }
    if (lines.length > 1) sections.push(lines.join("\n"));
  }

  if (result.examples.length > 0) {
    const lines = ["**Usage examples**"];
    result.examples.forEach((example, index) => {
      const meta: string[] = [];
      if (example.pos) meta.push(example.pos);
      if (example.source) meta.push(example.source);
      const metaText = meta.length > 0 ? ` _(${meta.join(" — ")})_` : "";
      lines.push(`${index + 1}.${metaText} ${example.sentence}`);
    });
    sections.push(lines.join("\n"));
  } else {
    sections.push("_No usage examples found._");
  }

  if (!timeline && result.examples.length === 0) {
    return `No usage examples or timeline found for **${options.word}**.`;
  }
  return sections.join("\n\n");
}

export function formatRhymes(entries: OneLookEntry[]): string {
  if (entries.length === 0) return "No rhymes found.";
  return entries
    .map((entry) => {
      const syllables =
        typeof entry.numSyllables === "number"
          ? ` (${entry.numSyllables} syllable${entry.numSyllables === 1 ? "" : "s"})`
          : "";
      return `- ${entry.word}${syllables}`;
    })
    .join("\n");
}
