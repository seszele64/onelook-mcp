import type { OneLookEntry } from "./client.js";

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
