import type { ResolveCandidate, ResolveResult } from '@pinpoint/shared';
import { readProjectConfig, type ProjectConfig } from './config.js';
import { parseFrontMatter } from './frontmatter.js';
import { collectRenderTree, layoutName, type TreeNode } from './partials.js';
import { extractSignals, scoreFiles, type ElementHints } from './rank.js';
import { matchSlug, rank, type RouteMatch } from './routes.js';
import { deriveSlug, locatePage, normalizePathname, normalizeSlug } from './slug.js';

export type PageEntry = {
  file: string;
  slug: string;
  /** How the slug was obtained. */
  slugSource: 'front-matter' | 'path';
  format: string;
  method: string;
  layout: string | null;
  module?: string;
};

/**
 * Relative path → file contents: every Liquid view, every form configuration, and
 * config.yml (`app/` or `marketplace_builder/`) when the project has one.
 */
export type ProjectFiles = ReadonlyMap<string, string>;

/** Build the slug index from page files (front matter `slug:` wins over the path). */
export function buildPageIndex(files: ProjectFiles): PageEntry[] {
  const { defaultLayout } = readProjectConfig(files);
  const pages: PageEntry[] = [];
  for (const [file, source] of files) {
    const loc = locatePage(file);
    if (!loc) continue;
    const { data } = parseFrontMatter(source);
    const derived = deriveSlug(loc.relative);
    const fmSlug = typeof data.slug === 'string' ? data.slug : undefined;
    const fmFormat = typeof data.format === 'string' ? data.format.toLowerCase() : undefined;
    const method = typeof data.method === 'string' ? data.method.toLowerCase() : 'get';
    const entry: PageEntry = {
      file,
      slug: fmSlug !== undefined ? normalizeSlug(fmSlug) : derived.slug,
      slugSource: fmSlug !== undefined ? 'front-matter' : 'path',
      format: fmFormat ?? derived.format,
      method,
      layout: layoutName(data, defaultLayout),
    };
    if (loc.module) entry.module = loc.module;
    pages.push(entry);
  }
  return pages.sort((a, b) => a.file.localeCompare(b.file));
}

export type PageMatch = { page: PageEntry; match: RouteMatch };

/**
 * Pick the page that serves a pathname: exact > dynamic > wildcard > prefix, GET pages
 * first. Prefix matches only apply to explicit slugs when `slug_exact_match` is off.
 */
export function matchPage(
  pages: readonly PageEntry[],
  pathname: string,
  config: Pick<ProjectConfig, 'slugExactMatch'> = { slugExactMatch: false },
): PageMatch | null {
  const { format } = normalizePathname(pathname);
  const wanted = format ?? 'html';
  let best: { m: PageMatch; score: number } | null = null;
  for (const page of pages) {
    if (page.format !== wanted) continue;
    const match = matchSlug(page.slug, pathname, {
      allowPrefix: !config.slugExactMatch && page.slugSource === 'front-matter',
    });
    if (!match) continue;
    let score = rank(match) * 10;
    if (page.method === 'get') score += 5;
    if (!page.module) score += 1; // app/ overrides modules
    if (!best || score > best.score) best = { m: { page, match }, score };
  }
  return best?.m ?? null;
}

function isTemplateFile(file: string): boolean {
  return (
    /(\/views\/(partials|layouts)|(^|\/)form_configurations)\//.test(file) &&
    file.endsWith('.liquid')
  );
}

const BASE: Record<TreeNode['kind'], number> = { page: 0.3, partial: 0.2, layout: 0.1 };
const WEAK_TREE_SCORE = 4;
const GLOBAL_PENALTY = 0.6;

export type ResolveInput = { url: string; element?: ElementHints; limit?: number };

/**
 * Pure resolver: given the project's Liquid files, find the page that serves a URL
 * and rank the files most likely to contain the captured element.
 */
export function resolvePlatformOSPage(
  files: ProjectFiles,
  pages: readonly PageEntry[],
  input: ResolveInput,
): ResolveResult {
  const limit = input.limit ?? 5;
  let pathname = input.url;
  try {
    pathname = new URL(input.url).pathname;
  } catch {
    // already a pathname
  }
  const normalized = normalizePathname(pathname).path;
  const pathLabel = normalized === '/' ? '/' : `/${normalized}`;
  const config = readProjectConfig(files);
  const matched = matchPage(pages, pathname, config);
  const signals = input.element ? extractSignals(input.element) : [];

  const candidates: ResolveCandidate[] = [];
  const inTree = new Set<string>();
  let bestTreeSignal = 0;

  if (matched) {
    const tree = collectRenderTree(matched.page, files, undefined, config);
    const sources = new Map<string, string>();
    for (const node of tree) {
      inTree.add(node.file);
      const src = files.get(node.file);
      if (src !== undefined) sources.set(node.file, src);
    }
    const scores = scoreFiles(sources, signals);
    for (const node of tree) {
      const s = scores.get(node.file) ?? { score: 0, reasons: [] };
      bestTreeSignal = Math.max(bestTreeSignal, s.score);
      const structural =
        node.kind === 'page'
          ? `serves ${pathLabel} (${matched.match.kind} match on slug \`${matched.page.slug}\`${
              matched.page.slugSource === 'front-matter' ? ' from front matter' : ''
            })`
          : node.kind === 'layout'
            ? `layout of the page (${node.via ?? 'default'})`
            : `rendered via ${node.via ?? 'unknown'}`;
      candidates.push({
        file: node.file,
        kind: node.kind,
        score: s.score + BASE[node.kind] - node.depth * 0.01,
        reasons: [...s.reasons, structural],
      });
    }
  }

  // If nothing in the render tree matches the element well (dynamic partial names,
  // or no page matched at all), widen the search to every partial and layout.
  if (signals.length > 0 && bestTreeSignal < WEAK_TREE_SCORE) {
    const others = new Map<string, string>();
    for (const [file, src] of files) {
      if (!inTree.has(file) && isTemplateFile(file)) others.set(file, src);
    }
    const factor = matched ? GLOBAL_PENALTY : 1;
    for (const [file, s] of scoreFiles(others, signals)) {
      if (s.score <= 0) continue;
      candidates.push({
        file,
        kind: file.includes('/views/layouts/') ? 'layout' : 'partial',
        score: s.score * factor,
        reasons: [...s.reasons, 'outside the page render tree (may be rendered dynamically)'],
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
  return {
    pathname: pathLabel,
    page: matched
      ? {
          file: matched.page.file,
          slug: matched.page.slug,
          match: matched.match.kind,
          params: matched.match.params,
        }
      : null,
    candidates: candidates
      .slice(0, limit)
      .map((c) => ({ ...c, score: Math.round(c.score * 100) / 100 })),
  };
}
