import { parse } from 'yaml';

export type FrontMatter = {
  data: Record<string, unknown>;
  /** Template body after the front matter block. */
  body: string;
  /** Number of lines occupied by the front matter block (to map body lines back to file lines). */
  bodyLineOffset: number;
};

const FM_RE = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

/** Parse a YAML front matter block. Malformed YAML yields empty data rather than throwing. */
export function parseFrontMatter(source: string): FrontMatter {
  const m = FM_RE.exec(source);
  if (!m) return { data: {}, body: source, bodyLineOffset: 0 };
  const block = m[0];
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = parse(m[1] ?? '');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      data = parsed as Record<string, unknown>;
    }
  } catch {
    data = {};
  }
  return {
    data,
    body: source.slice(block.length),
    bodyLineOffset: block.split('\n').length - (block.endsWith('\n') ? 1 : 0),
  };
}
