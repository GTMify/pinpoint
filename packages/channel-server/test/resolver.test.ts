import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readProjectConfig } from '../src/resolver/config.js';
import { parseFrontMatter } from '../src/resolver/frontmatter.js';
import {
  buildPageIndex,
  matchPage,
  PlatformOSResolver,
  resolvePlatformOSPage,
  type ProjectFiles,
} from '../src/resolver/index.js';
import { collectRenderTree, extractReferences, layoutName } from '../src/resolver/partials.js';
import { extractSignals, textPhrases } from '../src/resolver/rank.js';
import { expandOptional, matchSlug } from '../src/resolver/routes.js';
import { deriveSlug, normalizePathname } from '../src/resolver/slug.js';

const FIXTURE = path.join(import.meta.dirname, 'fixtures/pos-project');

async function loadFixture(): Promise<Map<string, string>> {
  const files = new Map<string, string>();
  for (const entry of await readdir(FIXTURE, { recursive: true })) {
    if (!entry.endsWith('.liquid')) continue;
    files.set(entry.split(path.sep).join('/'), await readFile(path.join(FIXTURE, entry), 'utf8'));
  }
  return files;
}

let files: ProjectFiles;
beforeAll(async () => {
  files = await loadFixture();
});

describe('slug derivation', () => {
  it.each([
    ['index.liquid', '/', 'html'],
    ['about.html.liquid', 'about', 'html'],
    ['blog/index.liquid', 'blog', 'html'],
    ['api/products.json.liquid', 'api/products', 'json'],
    ['a/b/c.liquid', 'a/b/c', 'html'],
  ])('%s → %s', (rel, slug, format) => {
    expect(deriveSlug(rel)).toEqual({ slug, format });
  });

  it('normalises pathnames: query, trailing slash, format, encoding', () => {
    expect(normalizePathname('/pricing/?plan=pro#x')).toEqual({ path: 'pricing', format: null });
    expect(normalizePathname('/')).toEqual({ path: '/', format: null });
    expect(normalizePathname('//api//products.json')).toEqual({
      path: 'api/products',
      format: 'json',
    });
    expect(normalizePathname('/caf%C3%A9')).toEqual({ path: 'café', format: null });
  });
});

describe('front matter', () => {
  it('parses YAML and reports the body line offset', () => {
    const fm = parseFrontMatter('---\nslug: x\nlayout: y\n---\n<p>hi</p>\n');
    expect(fm.data).toEqual({ slug: 'x', layout: 'y' });
    expect(fm.body).toBe('<p>hi</p>\n');
    expect(fm.bodyLineOffset).toBe(4);
  });

  it('tolerates no front matter and malformed YAML', () => {
    expect(parseFrontMatter('<p>x</p>').data).toEqual({});
    expect(parseFrontMatter('---\n: : :\n  - [\n---\nbody').data).toEqual({});
  });

  it('reads layout / layout_name with platformOS defaults', () => {
    expect(layoutName({})).toBe('application');
    expect(layoutName({ layout: '' })).toBeNull();
    expect(layoutName({ layout: false })).toBeNull();
    expect(layoutName({ layout_name: 'landing' })).toBe('landing');
  });
});

describe('route matching', () => {
  it('expands optional groups', () => {
    expect(expandOptional('blog(/:page)')).toEqual(['blog', 'blog/:page']);
  });

  it('matches static, dynamic and wildcard slugs', () => {
    expect(matchSlug('pricing', '/pricing/')?.kind).toBe('exact');
    expect(matchSlug('/', '/')?.kind).toBe('exact');
    expect(matchSlug('blog/:slug', '/blog/hello-world')).toMatchObject({
      kind: 'dynamic',
      params: { slug: 'hello-world' },
    });
    expect(matchSlug('docs/*path', '/docs/a/b/c')).toMatchObject({
      kind: 'wildcard',
      params: { path: 'a/b/c' },
    });
    expect(matchSlug('blog/:slug', '/blog')).toBeNull();
    expect(matchSlug('pricing', '/pricing/extra')).toBeNull();
  });
});

describe('page index', () => {
  it('uses front matter slugs over paths and records method/layout/module', () => {
    const pages = buildPageIndex(files);
    const bySlug = (slug: string) => pages.filter((p) => p.slug === slug);
    expect(bySlug('promo')[0]).toMatchObject({
      file: 'app/views/pages/campaign-2024.liquid',
      slugSource: 'front-matter',
    });
    expect(
      bySlug('contact')
        .map((p) => p.method)
        .sort(),
    ).toEqual(['get', 'post']);
    expect(bySlug('sign-in')[0]).toMatchObject({ module: 'user', layout: 'modules/user/auth' });
    expect(bySlug('features')[0]?.layout).toBeNull();
  });

  it.each([
    ['/', 'app/views/pages/index.liquid', 'exact'],
    ['/about', 'app/views/pages/about.html.liquid', 'exact'],
    ['/pricing?plan=pro', 'app/views/pages/pricing.liquid', 'exact'],
    ['/blog/', 'app/views/pages/blog/index.liquid', 'exact'],
    ['/blog/my-first-post', 'app/views/pages/blog/show.liquid', 'dynamic'],
    ['/docs/getting-started/install', 'app/views/pages/docs.liquid', 'wildcard'],
    ['/promo', 'app/views/pages/campaign-2024.liquid', 'exact'],
    ['/api/products.json', 'app/views/pages/api/products.json.liquid', 'exact'],
    ['/contact', 'app/views/pages/contact.liquid', 'exact'],
    ['/sign-in', 'modules/user/public/views/pages/sign-in.liquid', 'exact'],
  ])('%s → %s (%s)', (pathname, file, kind) => {
    const m = matchPage(buildPageIndex(files), pathname);
    expect(m?.page.file).toBe(file);
    expect(m?.match.kind).toBe(kind);
  });

  it('returns null for unknown routes', () => {
    expect(matchPage(buildPageIndex(files), '/nope/nope')).toBeNull();
  });
});

describe('partials', () => {
  it('extracts render/include/theme_render_rc including {% liquid %} blocks', () => {
    const refs = extractReferences(files.get('app/views/pages/features.liquid') ?? '');
    expect(refs).toEqual([
      { tag: 'render', name: 'features/list', line: 6 },
      { tag: 'theme_render_rc', name: 'components/card', line: 8 },
    ]);
  });

  it('ignores dynamic names', () => {
    expect(extractReferences("{% render partial_name %}{% render '{{ x }}' %}")).toEqual([]);
  });

  it('follows nested partials with cycle protection and includes the layout', () => {
    const tree = collectRenderTree(
      { file: 'app/views/pages/pricing.liquid', layout: 'landing' },
      files,
    );
    expect(tree.map((n) => n.file)).toEqual([
      'app/views/pages/pricing.liquid',
      'app/views/layouts/landing.liquid',
      'app/views/partials/pricing/grid.liquid',
      'app/views/partials/shared/header.liquid',
      'app/views/partials/pricing/card.liquid',
    ]);
  });

  it('handles render ↔ render cycles', () => {
    const tree = collectRenderTree(
      { file: 'app/views/pages/index.liquid', layout: 'application' },
      files,
    );
    const names = tree.map((n) => n.file);
    expect(names.filter((n) => n.endsWith('button.liquid'))).toHaveLength(1);
    expect(names).toContain('app/views/partials/shared/icon.liquid');
    expect(names).toContain('app/views/partials/shared/footer.liquid');
  });

  it('resolves module partials, module layouts and theme_render_rc', () => {
    const signIn = collectRenderTree(
      {
        file: 'modules/user/public/views/pages/sign-in.liquid',
        layout: 'modules/user/auth',
        module: 'user',
      },
      files,
    ).map((n) => n.file);
    expect(signIn).toContain('modules/user/public/views/partials/sign_in_form.liquid');
    expect(signIn).toContain('modules/user/public/views/layouts/auth.liquid');

    const features = collectRenderTree(
      { file: 'app/views/pages/features.liquid', layout: null },
      files,
    ).map((n) => n.file);
    expect(features).toContain('modules/theme/public/views/partials/components/card.liquid');
    expect(features).toContain('app/views/partials/features/list.liquid');
  });
});

describe('ranking', () => {
  it('builds text phrases', () => {
    expect(textPhrases('  Start free trial \n\n $29 \n')).toEqual(['Start free trial']);
  });

  it('ignores generated classes', () => {
    const keys = extractSignals({ classes: ['css-1x2y3z', 'pricing-card__cta'] }).map((s) => s.key);
    expect(keys).toEqual(['class:pricing-card__cta']);
  });

  it('puts the partial containing the element first, with line reasons', () => {
    const result = resolvePlatformOSPage(files, buildPageIndex(files), {
      url: 'https://acme.test/pricing?plan=pro',
      element: {
        tag: 'a',
        classes: ['pricing-card__cta', 'btn', 'btn--primary'],
        dataAttributes: { 'data-track': 'pricing-cta' },
        text: 'Start free trial',
        outerHTML:
          '<a class="pricing-card__cta btn btn--primary" data-track="pricing-cta">Start free trial</a>',
        ancestry: [
          'article.pricing-card',
          'div.pricing-grid__inner',
          'section#pricing.pricing-grid',
        ],
      },
    });
    expect(result.page).toMatchObject({ file: 'app/views/pages/pricing.liquid', match: 'exact' });
    expect(result.candidates[0]?.file).toBe('app/views/partials/pricing/card.liquid');
    expect(result.candidates[0]?.reasons).toContain('class `pricing-card__cta` found on line 9');
    expect(result.candidates[0]?.reasons).toContain('`data-track="pricing-cta"` found on line 9');
    expect(result.candidates.length).toBeLessThanOrEqual(5);
    expect(result.candidates.map((c) => c.file)).toContain('app/views/pages/pricing.liquid');
  });

  it('finds layout partials (header) for header elements', () => {
    const result = resolvePlatformOSPage(files, buildPageIndex(files), {
      url: '/about',
      element: { tag: 'nav', classes: ['site-nav'], dataAttributes: { 'data-nav': 'primary' } },
    });
    expect(result.candidates[0]?.file).toBe('app/views/partials/shared/header.liquid');
  });

  it('works without element hints (page first)', () => {
    const result = resolvePlatformOSPage(files, buildPageIndex(files), { url: '/blog/x' });
    expect(result.candidates[0]).toMatchObject({
      file: 'app/views/pages/blog/show.liquid',
      kind: 'page',
    });
  });

  it('falls back to a project-wide search when no page matches', () => {
    const result = resolvePlatformOSPage(files, buildPageIndex(files), {
      url: '/unknown',
      element: { tag: 'form', id: 'sign-in-form', classes: ['sign-in-form'] },
    });
    expect(result.page).toBeNull();
    expect(result.candidates[0]?.file).toBe(
      'modules/user/public/views/partials/sign_in_form.liquid',
    );
  });
});

describe('PlatformOSResolver (fs + watcher)', () => {
  let dir: string;
  let resolver: PlatformOSResolver;
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'pinpoint-pos-'));
    await cp(FIXTURE, dir, { recursive: true });
    resolver = new PlatformOSResolver(dir);
    resolver.watch();
  });
  afterAll(async () => {
    resolver.close();
    await rm(dir, { recursive: true, force: true });
  });

  it('indexes the project from disk', async () => {
    expect(await resolver.stats()).toEqual({ files: 24, pages: 12 });
    const r = await resolver.resolve({ url: 'http://localhost:3000/blog/x' });
    expect(r.page?.file).toBe('app/views/pages/blog/show.liquid');
  });

  it('invalidates the cache when a page changes', async () => {
    await writeFile(
      path.join(dir, 'app/views/pages/new-page.liquid'),
      '---\nslug: brand-new\n---\nhi',
    );
    await expect
      .poll(async () => (await resolver.resolve({ url: '/brand-new' })).page?.file, {
        timeout: 3000,
      })
      .toBe('app/views/pages/new-page.liquid');
  });

  it('updates a single edited file in place, and drops deleted ones', async () => {
    const file = path.join(dir, 'app/views/pages/new-page.liquid');
    await writeFile(file, '---\nslug: renamed-page\n---\nhi');
    await expect
      .poll(async () => (await resolver.resolve({ url: '/renamed-page' })).page?.file, {
        timeout: 3000,
      })
      .toBe('app/views/pages/new-page.liquid');
    await rm(file);
    await expect
      .poll(async () => (await resolver.resolve({ url: '/renamed-page' })).page, { timeout: 3000 })
      .toBeNull();
    expect((await resolver.stats()).files).toBe(24);
  });

  it('picks up config.yml changes', async () => {
    await writeFile(path.join(dir, 'app/config.yml'), 'slug_exact_match: true\n');
    await expect
      .poll(async () => (await resolver.resolve({ url: '/blog/x/extra' })).page, { timeout: 3000 })
      .toBeNull();
  });
});

// Shaped like a real marketplace_builder project (GTMify): config.yml with
// slug_exact_match: false, layout: '' pages, default_layout flags and include_form.
describe('marketplace_builder projects and config.yml', () => {
  const mb = (rel: string): string => `marketplace_builder/${rel}`;
  const project: ProjectFiles = new Map([
    [
      mb('config.yml'),
      'default_layout: shell\nslug_exact_match: false\ntheme_search_paths:\n- theme/brand\n',
    ],
    [mb('views/layouts/shell.liquid'), '<nav class="app-sidebar"></nav>{{ content_for_layout }}'],
    [
      mb('views/layouts/onboarding.liquid'),
      '<main class="onboarding-shell">{{ content_for_layout }}</main>',
    ],
    [
      mb('views/pages/settings.liquid'),
      "---\nslug: settings\ndefault_layout: true\n---\n{% render 'settings/billing_card' %}",
    ],
    [
      mb('views/pages/invitation-engine.liquid'),
      '---\ndefault_layout: true\n---\n<h1>Invitation Engine</h1>',
    ],
    [mb('views/pages/rsvp.liquid'), "---\nlayout: ''\ndefault_layout: true\n---\n<p>RSVP</p>"],
    [mb('views/pages/retired.liquid'), '---\ndefault_layout: false\n---\nGone'],
    [
      mb('views/pages/sign-in.liquid'),
      "---\nlayout: onboarding\n---\n{% include_form 'user/login' %}",
    ],
    [mb('views/pages/brand.liquid'), "{% theme_render_rc 'button' %}"],
    [
      mb('views/partials/settings/billing_card.liquid'),
      '<div class="billing-card"><h2>Plan and billing</h2></div>',
    ],
    [mb('views/partials/button.liquid'), '<button class="plain">Go</button>'],
    [mb('views/partials/theme/brand/button.liquid'), '<button class="brand">Go</button>'],
    [
      mb('form_configurations/user/login.liquid'),
      '---\nname: login\nresource: Session\n---\n<form><button class="login-submit">Sign in</button></form>',
    ],
  ]);
  const pages = buildPageIndex(project);
  const pageFor = (file: string) => pages.find((p) => p.file === mb(file));

  it('reads default_layout from config.yml and honours layout and default_layout flags', () => {
    expect(pageFor('views/pages/settings.liquid')?.layout).toBe('shell');
    expect(pageFor('views/pages/invitation-engine.liquid')?.layout).toBe('shell');
    expect(pageFor('views/pages/rsvp.liquid')?.layout).toBeNull(); // explicit '' wins
    expect(pageFor('views/pages/retired.liquid')?.layout).toBeNull();
    expect(pageFor('views/pages/sign-in.liquid')?.layout).toBe('onboarding');
    expect(layoutName({ default_layout: false })).toBeNull();
  });

  it('lets explicit slugs serve deeper paths, at the lowest tier, when slug_exact_match is off', () => {
    expect(matchPage(pages, '/settings/billing/history')).toMatchObject({
      page: { file: mb('views/pages/settings.liquid') },
      match: { kind: 'prefix' },
    });
    // Path-derived slugs stay exact (the repo relies on this to 404 mistyped sub-paths).
    expect(matchPage(pages, '/invitation-engine/typo')).toBeNull();
    expect(matchPage(pages, '/settings/x', { slugExactMatch: true })).toBeNull();
    expect(matchSlug('/', '/anything', { allowPrefix: true })).toBeNull();
    expect(matchSlug('settings', '/settings', { allowPrefix: true })?.kind).toBe('exact');
  });

  it('follows include_form into form_configurations', () => {
    const res = resolvePlatformOSPage(project, pages, {
      url: 'https://gtmify.io/sign-in',
      element: { tag: 'button', classes: ['login-submit'], text: 'Sign in' },
    });
    expect(res.candidates[0]).toMatchObject({
      file: mb('form_configurations/user/login.liquid'),
      kind: 'partial',
    });
    expect(res.candidates[0]?.reasons.join(' ')).toContain("include_form 'user/login'");
  });

  it('prefers configured theme_search_paths for theme_render_rc', () => {
    const page = pageFor('views/pages/brand.liquid');
    if (!page) throw new Error('page missing');
    const tree = collectRenderTree(page, project, undefined, readProjectConfig(project));
    const partials = tree.filter((n) => n.kind === 'partial').map((n) => n.file);
    expect(partials).toEqual([mb('views/partials/theme/brand/button.liquid')]);
  });

  it('finds copy that is split by Liquid output', () => {
    const split: ProjectFiles = new Map([
      [mb('views/pages/home.liquid'), "{% render 'notice' %}{% render 'other' %}"],
      [
        mb('views/partials/notice.liquid'),
        '<span>Your access is {{ label }}. You can view everything here</span>',
      ],
      [mb('views/partials/other.liquid'), '<span>Your plan renews soon</span>'],
    ]);
    const res = resolvePlatformOSPage(split, buildPageIndex(split), {
      url: '/home',
      element: { tag: 'span', text: 'Your access is read-only. You can view everything here' },
    });
    expect(res.candidates[0]?.file).toBe(mb('views/partials/notice.liquid'));
  });
});

describe('class signals', () => {
  it('ignore CSS selectors in inlined stylesheet partials', () => {
    const project: ProjectFiles = new Map([
      [
        'app/views/pages/home.liquid',
        "{% include 'tailwind/css' %}{% render 'card' %}{% render 'other' %}",
      ],
      [
        'app/views/partials/tailwind/css.liquid',
        '<style>.text-lg{font-size:18px}.sm\\:text-lg{font-size:20px}.dark\\:text-white{color:#fff}</style>',
      ],
      ['app/views/partials/card.liquid', '<h2 class="text-lg dark:text-white">Plans</h2>'],
      ['app/views/partials/other.liquid', '<p>Other</p>'],
    ]);
    const res = resolvePlatformOSPage(project, buildPageIndex(project), {
      url: '/home',
      element: { tag: 'h2', classes: ['text-lg', 'dark:text-white'] },
    });
    const css = res.candidates.find((c) => c.file === 'app/views/partials/tailwind/css.liquid');
    expect(res.candidates[0]?.file).toBe('app/views/partials/card.liquid');
    expect(css?.reasons.some((r) => r.includes('class'))).not.toBe(true);
  });
});
