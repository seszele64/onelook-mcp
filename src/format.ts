import type { OneLookEntry, OneLookSuggestion, UsageExamplesResult } from "./client.js";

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
    showSyllables?: boolean;
  },
): string {
  if (entries.length === 0) return "No matching words found.";
  const maxDefinitionChars = options.maxDefinitionChars ?? DEFAULT_MAX_DEFINITION_CHARS;

  return entries
    .map((entry, index) => {
      const meta: string[] = [...partsOfSpeech(entry)];
      if (options.showSyllables && typeof entry.numSyllables === "number") {
        meta.push(`${entry.numSyllables} syllable${entry.numSyllables === 1 ? "" : "s"}`);
      }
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

/**
 * Format `/sug` autocomplete/fuzzy suggestions as a numbered list with their short gloss.
 */
export function formatSuggestions(
  suggestions: OneLookSuggestion[],
  options: { text: string; maxDefinitionChars?: number },
): string {
  if (suggestions.length === 0) return `No suggestions found for **${options.text}**.`;
  const maxDefinitionChars = options.maxDefinitionChars ?? DEFAULT_MAX_DEFINITION_CHARS;

  return suggestions
    .map((suggestion, index) => {
      const rawDef = suggestion.defs?.[0];
      let line = `${index + 1}. **${suggestion.word}**`;
      if (rawDef) {
        const def = parseDefinition(rawDef);
        if (def.text) {
          line += ` — ${truncateText(flattenText(def.text), maxDefinitionChars)}`;
        }
      }
      return line;
    })
    .join("\n");
}

export interface WordStats {
  yearAverage?: number;
  fLyr?: number;
  fLegal?: number;
  fEtym?: number;
  fHu?: number;
  phones?: string[];
  segments?: Array<{ start: number; end: number; phones: string[] }>;
}

function numericTag(tags: string[] | undefined, prefix: string): number | undefined {
  const tag = tags?.find((candidate) => candidate.startsWith(`${prefix}:`));
  if (!tag) return undefined;
  const value = Number(tag.slice(prefix.length + 1));
  return Number.isFinite(value) ? value : undefined;
}

/**
 * Extract usage/corpus metadata (`md=y`) and pronunciation details (`md=q`)
 * from a OneLook entry.
 */
export function wordStatsOf(entry: OneLookEntry): WordStats {
  const stats: WordStats = {
    yearAverage: numericTag(entry.tags, "year_avg"),
    fLyr: numericTag(entry.tags, "f_lyr"),
    fLegal: numericTag(entry.tags, "f_legal"),
    fEtym: numericTag(entry.tags, "f_etym"),
    fHu: numericTag(entry.tags, "f_hu"),
  };
  if (entry.pronInfo?.phones?.length) stats.phones = entry.pronInfo.phones;
  if (entry.pronInfo?.segments?.length) stats.segments = entry.pronInfo.segments;
  return stats;
}

function formatStatNumber(value: number, digits = 1): string {
  return value.toFixed(digits);
}

/**
 * Format corpus/usage statistics and pronunciation details for a word entry.
 */
export function formatWordStats(entry: OneLookEntry, options: { word: string }): string {
  const stats = wordStatsOf(entry);
  const lines: string[] = [`**Word stats for ${options.word}**`];
  const pos = partsOfSpeech(entry);
  if (pos.length > 0) lines.push(`- Parts of speech: ${pos.join(", ")}`);
  const pron = pronunciationOf(entry);
  if (pron) lines.push(`- Pronunciation: /${pron}/`);
  if (typeof entry.numSyllables === "number") {
    lines.push(`- Syllables: ${entry.numSyllables}`);
  }
  if (stats.phones?.length) lines.push(`- Phonemes: ${stats.phones.join(" ")}`);

  const frequencies: string[] = [];
  if (stats.fLyr !== undefined) frequencies.push(`lyrics ${formatStatNumber(stats.fLyr)}/million`);
  if (stats.fLegal !== undefined) frequencies.push(`legal ${formatStatNumber(stats.fLegal)}/million`);
  if (stats.fEtym !== undefined) frequencies.push(`etymology ${formatStatNumber(stats.fEtym)}/million`);
  if (stats.fHu !== undefined) frequencies.push(`f_hu ${formatStatNumber(stats.fHu, 0)}`);

  if (stats.yearAverage !== undefined) {
    lines.push(`- Mean usage year: ${Math.round(stats.yearAverage)}`);
  }
  if (frequencies.length > 0) {
    lines.push(`- Corpus frequencies: ${frequencies.join(", ")}`);
  }

  if (lines.length === 1) {
    return `No usage stats available for **${options.word}**.`;
  }
  return lines.join("\n");
}

export interface ClusterInfo {
  id: string;
  title?: string;
  shortTitle?: string;
  subjectId?: number;
}

function jsonTag(tags: string[] | undefined, prefix: string): unknown {
  const tag = tags?.find((candidate) => candidate.startsWith(`${prefix}:`));
  if (!tag) return undefined;
  try {
    return JSON.parse(tag.slice(prefix.length + 1));
  } catch {
    return undefined;
  }
}

/**
 * Parse concept-cluster metadata (`md=c` tags) from a OneLook entry.
 */
export function clusterInfoOf(
  entry: OneLookEntry,
  fallbackId?: string,
): ClusterInfo | undefined {
  const clusterTag = entry.tags?.find((tag) => tag.startsWith("cluster:"));
  const id = clusterTag ? clusterTag.slice("cluster:".length) : fallbackId;
  if (!id) return undefined;

  const info: ClusterInfo = { id };
  const titles = jsonTag(entry.tags, "cluster_titles");
  if (titles && typeof titles === "object" && !Array.isArray(titles)) {
    const tuple = (titles as Record<string, unknown>)[id];
    if (Array.isArray(tuple)) {
      if (typeof tuple[0] === "string" && tuple[0]) info.title = tuple[0];
      if (typeof tuple[2] === "string" && tuple[2]) info.shortTitle = tuple[2];
      const subjectId = Number(tuple[3]);
      if (Number.isFinite(subjectId) && subjectId >= 0) info.subjectId = subjectId;
    }
  }
  return info;
}

/**
 * Format a concept cluster header plus its member words.
 */
export function formatCluster(
  info: ClusterInfo | undefined,
  entries: OneLookEntry[],
  options: {
    includeDefinitions: boolean;
    maxDefinitions: number;
    maxDefinitionChars?: number;
  },
): string {
  const lines: string[] = [];
  if (info) {
    lines.push(`**Concept cluster ${info.id}${info.title ? ` — ${info.title}` : ""}**`);
    if (info.shortTitle && info.shortTitle !== info.title) {
      lines.push(`- Short name: ${info.shortTitle}`);
    }
    if (info.subjectId !== undefined) lines.push(`- Subject id: ${info.subjectId}`);
  } else {
    lines.push("**Concept cluster**");
  }
  const body =
    entries.length === 0
      ? "No words found in this cluster."
      : formatThesaurus(entries, options);
  return `${lines.join("\n")}\n\n${body}`;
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
