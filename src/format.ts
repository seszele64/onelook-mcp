import type { OneLookEntry } from "./client.js";

const POS_LABELS: Record<string, string> = {
  n: "noun",
  v: "verb",
  adj: "adjective",
  adv: "adverb",
  u: "related",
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

function metaLine(entry: OneLookEntry): string {
  const parts: string[] = [];
  if (typeof entry.numSyllables === "number") {
    parts.push(`${entry.numSyllables} syllable${entry.numSyllables === 1 ? "" : "s"}`);
  }
  const pron = pronunciationOf(entry);
  if (pron) parts.push(`/${pron}/`);
  return parts.length ? ` _(${parts.join(", ")})_` : "";
}

function indentMultiline(text: string): string {
  return text.replace(/\s*\n\s*/g, " ");
}

/**
 * Format dictionary lookup entries as Markdown.
 */
export function formatDefinitions(
  entries: OneLookEntry[],
  options: { maxDefinitions: number },
): string {
  if (entries.length === 0) return "No matches found.";

  return entries
    .map((entry) => {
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
        lines.push(`- ${indentMultiline(def.text)}`);
      }

      if (defs.length > shown.length) {
        lines.push("", `_…and ${defs.length - shown.length} more definition(s)._`);
      }
      return lines.join("\n");
    })
    .join("\n\n");
}

/**
 * Format reverse-dictionary / meaning-search entries as a numbered Markdown list.
 */
export function formatMeaningResults(
  entries: OneLookEntry[],
  options: { includeDefinitions: boolean; maxDefinitions: number },
): string {
  if (entries.length === 0) return "No matching words found.";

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
            .map((def) => (def.label ? `(${def.label}) ${indentMultiline(def.text)}` : indentMultiline(def.text)))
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
