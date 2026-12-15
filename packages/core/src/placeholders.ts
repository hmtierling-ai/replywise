/** `[`, 1–40 characters without brackets or line breaks, `]` (spec M9 §2). */
const PLACEHOLDER = /\[([^[\]\r\n]{1,40})\]/g;

export interface TextPart {
  text: string;
  placeholder: boolean;
  /** Offset of the part in the original text (stable React key). */
  start: number;
}

/** Splits text into plain and placeholder parts; joining every `text` gives the input back. */
export function splitPlaceholders(text: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(PLACEHOLDER)) {
    if ((match[1] ?? "").trim() === "") continue;
    const start = match.index;
    if (start > last)
      parts.push({ text: text.slice(last, start), placeholder: false, start: last });
    parts.push({ text: match[0], placeholder: true, start });
    last = start + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last), placeholder: false, start: last });
  return parts;
}

/** Placeholders left in a draft, unique, in order of first appearance (e.g. `["[date]"]`). */
export function findPlaceholders(text: string): string[] {
  return [
    ...new Set(
      splitPlaceholders(text)
        .filter((part) => part.placeholder)
        .map((part) => part.text),
    ),
  ];
}
