import { isGeneratedClassName, isStateClassName, type CapturedElement } from '@pinpoint/shared';

/** The parts of a captured element the ranker uses. All optional so `/resolve?url=` works alone. */
export type ElementHints = Partial<
  Pick<
    CapturedElement,
    'id' | 'classes' | 'dataAttributes' | 'text' | 'outerHTML' | 'ancestry' | 'tag'
  >
>;

export type Signal = {
  key: string;
  pattern: RegExp;
  weight: number;
  describe: (line: number) => string;
};

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const token = (s: string): RegExp => new RegExp(`(?<![\\w-])${escapeRe(s)}(?![\\w-])`);
/**
 * Class names as used in markup, not as CSS selectors or variants: `.text-lg{` in an
 * inlined stylesheet partial would otherwise match every utility class on the page,
 * and `sm:text-lg` / `.sm\:text-lg` is a different class from `text-lg`.
 */
const classToken = (s: string): RegExp => new RegExp(`(?<![\\w.:\\\\-])${escapeRe(s)}(?![\\w-])`);

function usefulClass(c: string): boolean {
  return c.length >= 3 && !isGeneratedClassName(c) && !isStateClassName(c);
}

function attrValues(html: string, attr: 'class' | 'id'): string[] {
  const re = new RegExp(`\\s${attr}\\s*=\\s*("([^"]*)"|'([^']*)')`, 'gi');
  const out: string[] = [];
  for (const m of html.matchAll(re)) {
    const v = m[2] ?? m[3] ?? '';
    out.push(...v.split(/\s+/).filter(Boolean));
  }
  return out;
}

/** Text phrases worth searching for in templates, longest/most distinctive first. */
export function textPhrases(text: string): string[] {
  const lines = text
    .split(/\n+/)
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => l.length >= 4);
  const phrases: string[] = [];
  for (const line of lines) {
    const words = line.split(' ');
    const phrase = words.length > 8 ? words.slice(0, 8).join(' ') : line;
    if (phrase.length > 80 || /^[\d\s.,:%$€£-]+$/.test(phrase)) continue;
    if (!phrases.includes(phrase)) phrases.push(phrase);
    if (phrases.length >= 3) break;
  }
  return phrases;
}

const WINDOW_WORDS = 3;
const MAX_WINDOWS = 4;

/** Overlapping 3-word runs of a phrase (≥5 words), skipping runs that are mostly short words. */
export function textWindows(phrase: string): string[] {
  const words = phrase.split(' ');
  if (words.length < 5) return [];
  const out: string[] = [];
  for (let i = 0; i + WINDOW_WORDS <= words.length && out.length < MAX_WINDOWS; i += 2) {
    const run = words.slice(i, i + WINDOW_WORDS);
    if (run.join('').replace(/[^a-z]/gi, '').length < 10) continue;
    out.push(run.join(' '));
  }
  return out;
}

/** Turn element hints into weighted search signals. */
export function extractSignals(el: ElementHints): Signal[] {
  const signals: Signal[] = [];
  const seen = new Set<string>();
  const add = (s: Signal): void => {
    if (seen.has(s.key)) return;
    seen.add(s.key);
    signals.push(s);
  };

  if (el.id && !isGeneratedClassName(el.id)) {
    const id = el.id;
    add({
      key: `id:${id}`,
      pattern: token(id),
      weight: 10,
      describe: (l) => `id \`${id}\` found on line ${l}`,
    });
  }

  const own = (el.classes ?? []).filter(usefulClass);
  for (const c of own.slice(0, 20)) {
    add({
      key: `class:${c}`,
      pattern: classToken(c),
      weight: 4,
      describe: (l) => `class \`${c}\` found on line ${l}`,
    });
  }

  for (const [name, value] of Object.entries(el.dataAttributes ?? {}).slice(0, 16)) {
    const attr = name.startsWith('data-') ? name : `data-${name}`;
    if (value && value.length <= 80 && !/^\d+$/.test(value)) {
      add({
        key: `data:${attr}=${value}`,
        pattern: new RegExp(`${escapeRe(attr)}\\s*=\\s*["']?${escapeRe(value)}`),
        weight: 6,
        describe: (l) => `\`${attr}="${value}"\` found on line ${l}`,
      });
    }
    add({
      key: `data:${attr}`,
      pattern: token(attr),
      weight: 2,
      describe: (l) => `\`${attr}\` found on line ${l}`,
    });
  }

  for (const phrase of textPhrases(el.text ?? '')) {
    const pattern = new RegExp(phrase.split(' ').map(escapeRe).join('\\s+'), 'i');
    add({
      key: `text:${phrase.toLowerCase()}`,
      pattern,
      weight: phrase.length >= 12 ? 5 : 3,
      describe: (l) => `text "${phrase}" found on line ${l}`,
    });
    // Rendered text interleaves literal copy with Liquid output ("Your access is
    // read-only. You can…" comes from "Your access is {{ label }}. You can…"), so the
    // whole phrase rarely appears verbatim. Shorter windows still find the literal runs.
    for (const window of textWindows(phrase)) {
      add({
        key: `text~:${window.toLowerCase()}`,
        pattern: new RegExp(window.split(' ').map(escapeRe).join('\\s+'), 'i'),
        weight: 2,
        describe: (l) => `text "${window}" found on line ${l}`,
      });
    }
  }

  const html = el.outerHTML ?? '';
  const ownSet = new Set(el.classes ?? []);
  const inner = [...new Set(attrValues(html, 'class'))].filter(
    (c) => !ownSet.has(c) && usefulClass(c),
  );
  for (const c of inner.slice(0, 30)) {
    add({
      key: `class:${c}`,
      pattern: classToken(c),
      weight: 1.5,
      describe: (l) => `inner class \`${c}\` found on line ${l}`,
    });
  }
  for (const id of attrValues(html, 'id')
    .filter((i) => i !== el.id && usefulClass(i))
    .slice(0, 10)) {
    add({
      key: `id:${id}`,
      pattern: token(id),
      weight: 3,
      describe: (l) => `inner id \`${id}\` found on line ${l}`,
    });
  }

  // Ancestry summaries look like `section#pricing.pricing-grid`.
  for (const summary of (el.ancestry ?? []).slice(0, 5)) {
    const m = /^[a-z0-9-]+((?:#[^.#\s]+)?)((?:\.[^.#\s]+)*)/i.exec(summary);
    if (!m) continue;
    const ancestorId = m[1]?.slice(1);
    if (ancestorId && usefulClass(ancestorId)) {
      add({
        key: `id:${ancestorId}`,
        pattern: token(ancestorId),
        weight: 2,
        describe: (l) => `ancestor id \`${ancestorId}\` found on line ${l}`,
      });
    }
    for (const c of (m[2] ?? '').split('.').filter(usefulClass).slice(0, 4)) {
      add({
        key: `class:${c}`,
        pattern: classToken(c),
        weight: 1,
        describe: (l) => `ancestor class \`${c}\` found on line ${l}`,
      });
    }
  }
  return signals;
}

export type FileHit = { key: string; weight: number; reason: string };

/** Find which signals occur in a file and on which (first) line. */
export function scanFile(source: string, signals: readonly Signal[]): FileHit[] {
  if (signals.length === 0) return [];
  const lines = source.split('\n');
  const hits: FileHit[] = [];
  for (const s of signals) {
    for (let i = 0; i < lines.length; i++) {
      if (s.pattern.test(lines[i] ?? '')) {
        hits.push({ key: s.key, weight: s.weight, reason: s.describe(i + 1) });
        break;
      }
    }
  }
  return hits;
}

/**
 * Score files by the signals they contain. Signals that occur in many files carry
 * less weight (inverse document frequency), so utility classes don't dominate.
 */
export function scoreFiles(
  sources: ReadonlyMap<string, string>,
  signals: readonly Signal[],
): Map<string, { score: number; reasons: string[] }> {
  const perFile = new Map<string, FileHit[]>();
  const df = new Map<string, number>();
  for (const [file, src] of sources) {
    const hits = scanFile(src, signals);
    perFile.set(file, hits);
    for (const h of hits) df.set(h.key, (df.get(h.key) ?? 0) + 1);
  }
  const out = new Map<string, { score: number; reasons: string[] }>();
  for (const [file, hits] of perFile) {
    const weighted = hits
      .map((h) => ({ ...h, w: h.weight / (1 + Math.log2(df.get(h.key) ?? 1)) }))
      .sort((a, b) => b.w - a.w);
    out.set(file, {
      score: weighted.reduce((sum, h) => sum + h.w, 0),
      reasons: weighted.slice(0, 4).map((h) => h.reason),
    });
  }
  return out;
}
