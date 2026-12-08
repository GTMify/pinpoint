import { DEFAULT_CONFIG, type ProjectConfig } from './config.js';
import { VIEW_ROOTS } from './slug.js';

export type RefTag = 'render' | 'include' | 'theme_render_rc' | 'include_form';
export type Reference = { tag: RefTag; name: string; line: number };

// Matches `{% render 'a/b' %}`, `{%- include "x", foo: bar -%}` and the bare forms used
// inside `{% liquid %}` blocks (`render 'x'`), plus `include_form 'user/login'`, whose
// markup lives in form_configurations/. Only literal names can be followed.
const REF_RE = /(?<![\w.])(theme_render_rc|render|include_form|include)\s+(['"])([^'"\n]+)\2/g;

/** Extract literal partial references with their 1-based line numbers. */
export function extractReferences(source: string): Reference[] {
  const refs: Reference[] = [];
  const lineStarts = [0];
  for (let i = 0; i < source.length; i++) if (source[i] === '\n') lineStarts.push(i + 1);
  const lineOf = (index: number): number => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if ((lineStarts[mid] ?? 0) <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
  for (const m of source.matchAll(REF_RE)) {
    const tag = m[1] as RefTag;
    const name = (m[3] ?? '').trim();
    if (!name || name.includes('{{')) continue;
    refs.push({ tag, name, line: lineOf(m.index) });
  }
  return refs;
}

function withExtensions(base: string): string[] {
  if (base.endsWith('.liquid')) return [base];
  return [`${base}.liquid`, `${base}.html.liquid`];
}

function moduleDirs(moduleName: string, kind: 'partials' | 'layouts'): string[] {
  return [
    `modules/${moduleName}/public/views/${kind}`,
    `modules/${moduleName}/private/views/${kind}`,
  ];
}

/** Candidate file paths for a partial name, most likely first. */
export function partialPathCandidates(
  name: string,
  tag: RefTag,
  pageModule?: string,
  config: ProjectConfig = DEFAULT_CONFIG,
): string[] {
  const clean = name.replace(/^\/+/, '');
  const out: string[] = [];
  const mod = /^modules\/([^/]+)\/(.+)$/.exec(clean);
  if (tag === 'include_form') {
    if (mod?.[1] && mod[2]) {
      for (const scope of ['public', 'private'])
        out.push(`modules/${mod[1]}/${scope}/form_configurations/${mod[2]}.liquid`);
    } else {
      for (const root of ['app', 'marketplace_builder'])
        out.push(`${root}/form_configurations/${clean}.liquid`);
    }
    return out;
  }
  if (tag === 'theme_render_rc') {
    for (const dir of config.themeSearchPaths) {
      const base = dir.replace(/^\/+|\/+$/g, '');
      for (const root of VIEW_ROOTS)
        out.push(...withExtensions(`${root}/partials/${base}/${clean}`));
    }
  }
  if (mod?.[1] && mod[2]) {
    for (const dir of moduleDirs(mod[1], 'partials'))
      out.push(...withExtensions(`${dir}/${mod[2]}`));
  } else {
    for (const root of VIEW_ROOTS) out.push(...withExtensions(`${root}/partials/${clean}`));
    if (pageModule) {
      for (const dir of moduleDirs(pageModule, 'partials'))
        out.push(...withExtensions(`${dir}/${clean}`));
    }
  }
  if (tag === 'theme_render_rc') out.push(`*/${clean}`); // marker: search every partials dir
  return out;
}

/** Resolve a reference to files that exist in the project. */
export function resolvePartial(
  name: string,
  tag: RefTag,
  files: ReadonlySet<string>,
  pageModule?: string,
  config: ProjectConfig = DEFAULT_CONFIG,
): string[] {
  const found: string[] = [];
  for (const candidate of partialPathCandidates(name, tag, pageModule, config)) {
    if (candidate.startsWith('*/')) {
      // No configured search path had it: approximate by accepting any partials
      // directory whose tail matches the name.
      const tails = withExtensions(candidate.slice(2));
      for (const f of files) {
        if (!f.includes('/views/partials/')) continue;
        const inPartials = f.slice(f.indexOf('/views/partials/') + '/views/partials/'.length);
        if (tails.some((t) => inPartials === t || inPartials.endsWith(`/${t}`))) found.push(f);
      }
    } else if (files.has(candidate)) {
      found.push(candidate);
    }
    // Stop at the first hit; theme_render_rc keeps going only while nothing was found.
    if (found.length > 0) break;
  }
  return [...new Set(found)];
}

/**
 * Work out which layout a page uses. An explicit `layout:` wins (empty/false means none).
 * Otherwise `default_layout: false` opts out, and everything else gets the project's
 * default layout (config.yml `default_layout`, `application` unless configured).
 */
export function layoutName(
  frontMatter: Record<string, unknown>,
  defaultLayout = DEFAULT_CONFIG.defaultLayout,
): string | null {
  const key =
    'layout' in frontMatter ? 'layout' : 'layout_name' in frontMatter ? 'layout_name' : null;
  if (key === null) return frontMatter.default_layout === false ? null : defaultLayout;
  const value = frontMatter[key];
  if (value === false || value === null || value === undefined) return null;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

export function resolveLayout(
  name: string,
  files: ReadonlySet<string>,
  pageModule?: string,
): string | null {
  const clean = name.replace(/^\/+/, '');
  const candidates: string[] = [];
  const mod = /^modules\/([^/]+)\/(.+)$/.exec(clean);
  if (mod?.[1] && mod[2]) {
    for (const dir of moduleDirs(mod[1], 'layouts'))
      candidates.push(...withExtensions(`${dir}/${mod[2]}`));
  } else {
    for (const root of VIEW_ROOTS) candidates.push(...withExtensions(`${root}/layouts/${clean}`));
    if (pageModule) {
      for (const dir of moduleDirs(pageModule, 'layouts'))
        candidates.push(...withExtensions(`${dir}/${clean}`));
    }
  }
  return candidates.find((c) => files.has(c)) ?? null;
}

export type TreeNode = {
  file: string;
  kind: 'page' | 'partial' | 'layout';
  depth: number;
  /** How we got here, e.g. `render 'cards/plan' (app/views/pages/pricing.liquid:12)`. */
  via?: string;
};

/**
 * Collect the page, its layout and every partial reachable through literal
 * render/include/theme_render_rc tags. Cycles and diamonds are visited once.
 */
export function collectRenderTree(
  page: { file: string; layout: string | null; module?: string },
  files: ReadonlyMap<string, string>,
  maxDepth = 12,
  config: ProjectConfig = DEFAULT_CONFIG,
): TreeNode[] {
  const fileSet = new Set(files.keys());
  const nodes: TreeNode[] = [];
  const seen = new Set<string>();
  const queue: TreeNode[] = [{ file: page.file, kind: 'page', depth: 0 }];
  if (page.layout) {
    const layoutFile = resolveLayout(page.layout, fileSet, page.module);
    if (layoutFile)
      queue.push({ file: layoutFile, kind: 'layout', depth: 0, via: `layout '${page.layout}'` });
  }
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node || seen.has(node.file)) continue;
    seen.add(node.file);
    nodes.push(node);
    if (node.depth >= maxDepth) continue;
    const source = files.get(node.file);
    if (source === undefined) continue;
    for (const ref of extractReferences(source)) {
      for (const target of resolvePartial(ref.name, ref.tag, fileSet, page.module, config)) {
        if (seen.has(target)) continue;
        queue.push({
          file: target,
          kind: 'partial',
          depth: node.depth + 1,
          via: `${ref.tag} '${ref.name}' (${node.file}:${ref.line})`,
        });
      }
    }
  }
  return nodes;
}
