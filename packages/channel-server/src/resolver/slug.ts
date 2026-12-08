/** Directories (relative to the project root) that may contain platformOS views. */
export const VIEW_ROOTS = ['app/views', 'marketplace_builder/views'] as const;
export const MODULE_VIEW_RE = /^modules\/([^/]+)\/(public|private)\/views\//;

export type PageLocation = {
  /** Path relative to the pages directory, e.g. `blog/index.html.liquid`. */
  relative: string;
  /** Module name when the page lives under `modules/<name>/…`. */
  module?: string;
};

/** Return where a file sits inside a pages directory, or null if it isn't a page. */
export function locatePage(file: string): PageLocation | null {
  if (!file.endsWith('.liquid')) return null;
  for (const root of VIEW_ROOTS) {
    const prefix = `${root}/pages/`;
    if (file.startsWith(prefix)) return { relative: file.slice(prefix.length) };
  }
  const m = MODULE_VIEW_RE.exec(file);
  if (m && file.slice(m[0].length).startsWith('pages/')) {
    const relative = file.slice(m[0].length + 'pages/'.length);
    return m[1] ? { relative, module: m[1] } : { relative };
  }
  return null;
}

const FORMAT_RE = /\.(html|json|xml|csv|txt|js|css|pdf|svg|rss|ics)$/i;

/** Split `about.html.liquid` into its base path and format. Format defaults to html. */
export function stripExtensions(relative: string): { base: string; format: string } {
  let base = relative.replace(/\.liquid$/, '');
  let format = 'html';
  const fm = FORMAT_RE.exec(base);
  if (fm?.[1]) {
    format = fm[1].toLowerCase();
    base = base.slice(0, -fm[0].length);
  }
  return { base, format };
}

/** Normalise a slug to `a/b/c` form; the root page is `/`. */
export function normalizeSlug(slug: string): string {
  const trimmed = slug.trim().replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? '/' : trimmed;
}

/** Derive the slug platformOS uses when front matter has none: `index` → `/`, `a/index` → `a`. */
export function deriveSlug(relative: string): { slug: string; format: string } {
  const { base, format } = stripExtensions(relative);
  const parts = base.split('/').filter(Boolean);
  if (parts[parts.length - 1] === 'index') parts.pop();
  return { slug: normalizeSlug(parts.join('/')), format };
}

/** Normalise a request pathname: drop query/hash, decode, collapse and trim slashes. */
export function normalizePathname(input: string): { path: string; format: string | null } {
  let pathname = input;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(input)) {
    try {
      pathname = new URL(input).pathname;
    } catch {
      pathname = input;
    }
  }
  pathname = pathname.split(/[?#]/)[0] ?? '';
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    decoded = pathname;
  }
  let path = decoded.replace(/\/{2,}/g, '/').replace(/^\/+|\/+$/g, '');
  let format: string | null = null;
  const fm = FORMAT_RE.exec(path);
  if (fm?.[1]) {
    format = fm[1].toLowerCase();
    path = path.slice(0, -fm[0].length);
  }
  return { path: path === '' ? '/' : path, format };
}
