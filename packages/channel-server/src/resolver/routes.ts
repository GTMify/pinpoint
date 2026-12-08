import { normalizePathname } from './slug.js';

export type MatchKind = 'exact' | 'dynamic' | 'wildcard' | 'prefix';

export type RouteMatch = {
  kind: MatchKind;
  params: Record<string, string>;
  /** Higher is more specific; used to break ties inside a tier. */
  specificity: number;
};

type Segment =
  | { type: 'static'; value: string }
  | { type: 'param'; name: string }
  | { type: 'wildcard'; name: string };

/** Expand optional groups: `blog(/:page)` → [`blog`, `blog/:page`]. */
export function expandOptional(slug: string): string[] {
  const m = /\(([^()]*)\)/.exec(slug);
  if (!m) return [slug];
  const before = slug.slice(0, m.index);
  const after = slug.slice(m.index + m[0].length);
  return [...expandOptional(before + after), ...expandOptional(before + (m[1] ?? '') + after)];
}

function compile(slug: string): Segment[] {
  if (slug === '/' || slug === '') return [];
  return slug
    .split('/')
    .filter(Boolean)
    .map((part): Segment => {
      if (part.startsWith(':')) return { type: 'param', name: part.slice(1) || 'param' };
      if (part.startsWith('*')) return { type: 'wildcard', name: part.slice(1) || 'splat' };
      return { type: 'static', value: part.toLowerCase() };
    });
}

function matchSegments(
  segments: Segment[],
  parts: string[],
  allowPrefix: boolean,
): RouteMatch | null {
  const params: Record<string, string> = {};
  let statics = 0;
  let dynamic = false;
  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (!seg) break;
    if (seg.type === 'wildcard') {
      const rest = parts.slice(i);
      params[seg.name] = rest.join('/');
      return { kind: 'wildcard', params, specificity: statics * 10 + i };
    }
    const part = parts[i];
    if (part === undefined) return null;
    if (seg.type === 'static') {
      if (seg.value !== part.toLowerCase()) return null;
      statics++;
    } else {
      params[seg.name] = part;
      dynamic = true;
    }
  }
  if (segments.length !== parts.length) {
    // Prefix matches (slug_exact_match: false) need at least one segment of their own,
    // so the home page never swallows every path.
    if (!allowPrefix || segments.length === 0 || parts.length < segments.length) return null;
    return { kind: 'prefix', params, specificity: statics * 10 + segments.length };
  }
  return {
    kind: dynamic ? 'dynamic' : 'exact',
    params,
    specificity: statics * 10 + segments.length,
  };
}

/**
 * Match a page slug (possibly with `:param`, `*splat` and `(optional)` parts) against a
 * pathname. With `allowPrefix`, a slug also matches deeper paths, at the lowest tier.
 */
export function matchSlug(
  slug: string,
  pathname: string,
  { allowPrefix = false }: { allowPrefix?: boolean } = {},
): RouteMatch | null {
  const { path } = normalizePathname(pathname);
  const parts = path === '/' ? [] : path.split('/');
  let best: RouteMatch | null = null;
  for (const variant of expandOptional(slug)) {
    const m = matchSegments(compile(variant), parts, allowPrefix);
    if (m && (!best || rank(m) > rank(best))) best = m;
  }
  return best;
}

const TIER: Record<MatchKind, number> = { exact: 3, dynamic: 2, wildcard: 1, prefix: 0 };

export function rank(m: RouteMatch): number {
  return TIER[m.kind] * 10_000 + m.specificity;
}
