import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_ENABLED_ORIGINS, type CapturedElement } from '@pinpoint/shared';
import {
  buildIssueDescription,
  fenceFor,
  inlineCode,
  titleFromNote,
} from '../src/lib/linear-description';
import { LinearClient, LinearError } from '../src/lib/linear';
import {
  isValidMatchPattern,
  originMatchesGlob,
  toMatchPattern,
  urlMatchesPattern,
} from '../src/lib/origins';
import {
  ALL_SITES,
  adoptGrantedOrigins,
  canRevoke,
  coversAllSites,
  siteToEnable,
} from '../src/lib/site-access';
import { endpointForPort, orderSessions, routeFor } from '../src/lib/routing';

const element: CapturedElement = {
  url: 'https://acme.test/pricing?plan=pro',
  pathname: '/pricing',
  title: 'Pricing',
  selector: 'a.pricing-card__cta',
  outerHTML: '<a class="x">```danger```</a>',
  text: 'Start "free" trial',
  tag: 'a',
  classes: ['x'],
  dataAttributes: {},
  ancestry: [],
  rect: { x: 0, y: 0, width: 1, height: 1 },
  viewport: { width: 1, height: 1, dpr: 1 },
};

describe('issue description', () => {
  it('follows the template', () => {
    const md = buildIssueDescription({
      note: 'Make it bigger',
      element,
      assetUrl: 'https://uploads.linear.app/a.png',
      likelyFile: 'app/views/partials/pricing/card.liquid',
    });
    expect(md).toContain('Make it bigger\n\n---\n**Page:** https://acme.test/pricing?plan=pro');
    expect(md).toContain('**Element:** `a.pricing-card__cta`');
    expect(md).toContain('**Text:** "Start \\"free\\" trial"');
    expect(md).toContain('**Likely file:** `app/views/partials/pricing/card.liquid`');
    expect(md).toContain('![screenshot](https://uploads.linear.app/a.png)');
    expect(md).toContain('<details><summary>Captured HTML</summary>');
    // Fence longer than the backtick run in the captured HTML.
    expect(md).toContain('````html\n<a class="x">```danger```</a>\n````');
  });

  it('omits likely file and screenshot when unavailable', () => {
    const md = buildIssueDescription({ note: 'x', element });
    expect(md).not.toContain('Likely file');
    expect(md).not.toContain('![screenshot]');
  });

  it('helpers', () => {
    expect(fenceFor('no ticks')).toBe('```');
    expect(inlineCode('a`b')).toBe('``a`b``');
    expect(titleFromNote('\n  First line here \nsecond')).toBe('First line here');
    expect(titleFromNote('x'.repeat(100))).toHaveLength(80);
  });
});

function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('LinearClient', () => {
  it('sends the key in Authorization and parses responses', async () => {
    const fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      expect(new Headers(init?.headers).get('Authorization')).toBe('lin_api_x');
      return jsonResponse({ data: { viewer: { id: '1', name: 'Ada' } } });
    });
    expect(await new LinearClient('lin_api_x', { fetch }).viewer()).toEqual({
      id: '1',
      name: 'Ada',
    });
  });

  it('maps 401 and authentication errors to auth', async () => {
    const c1 = new LinearClient('k', { fetch: async () => jsonResponse({}, 401) });
    await expect(c1.viewer()).rejects.toMatchObject({ code: 'auth' });
    const c2 = new LinearClient('k', {
      fetch: async () =>
        jsonResponse(
          { errors: [{ message: 'nope', extensions: { type: 'authentication error' } }] },
          400,
        ),
    });
    await expect(c2.viewer()).rejects.toMatchObject({ code: 'auth' });
  });

  it('retries rate limits with backoff, then succeeds', async () => {
    const sleep = vi.fn(async (_ms: number) => undefined);
    let n = 0;
    const fetch = vi.fn(async () => {
      n++;
      if (n === 1) return jsonResponse({}, 429, { 'Retry-After': '2' });
      if (n === 2)
        return jsonResponse(
          { errors: [{ message: 'Rate limited', extensions: { code: 'RATELIMITED' } }] },
          400,
        );
      return jsonResponse({ data: { viewer: { id: '1', name: 'Ada' } } });
    });
    await new LinearClient('k', { fetch, sleep }).viewer();
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls[0]?.[0]).toBeGreaterThanOrEqual(2000);
  });

  it('gives up on persistent rate limits and network failures', async () => {
    const sleep = async () => undefined;
    await expect(
      new LinearClient('k', { fetch: async () => jsonResponse({}, 429), sleep }).viewer(),
    ).rejects.toMatchObject({
      code: 'rate_limit',
    });
    const down = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(new LinearClient('k', { fetch: down, sleep }).viewer()).rejects.toMatchObject({
      code: 'network',
    });
    expect(down).toHaveBeenCalledTimes(2);
  });

  it('uploads a PNG with the returned headers', async () => {
    const calls: { url: string; init?: RequestInit }[] = [];
    const fetch = vi.fn(async (url: string, init?: RequestInit) => {
      calls.push(init ? { url, init } : { url });
      if (url.includes('graphql')) {
        return jsonResponse({
          data: {
            fileUpload: {
              success: true,
              uploadFile: {
                uploadUrl: 'https://uploads.linear.app/put',
                assetUrl: 'https://uploads.linear.app/asset.png',
                headers: [{ key: 'x-goog-meta', value: 'm' }],
              },
            },
          },
        });
      }
      return new Response(null, { status: 200 });
    });
    const asset = await new LinearClient('k', { fetch }).uploadPng(
      new Uint8Array([1, 2, 3]),
      'a.png',
    );
    expect(asset).toBe('https://uploads.linear.app/asset.png');
    const put = calls[1];
    expect(put?.init?.method).toBe('PUT');
    const h = new Headers(put?.init?.headers);
    expect(h.get('x-goog-meta')).toBe('m');
    expect(h.get('content-type')).toBe('image/png');
    const vars = JSON.parse(calls[0]?.init?.body as string) as { variables: { size: number } };
    expect(vars.variables.size).toBe(3);
  });

  it('LinearError carries a code', () => {
    expect(new LinearError('upload', 'x').code).toBe('upload');
  });
});

describe('origins', () => {
  it('normalises user input into match patterns', () => {
    expect(toMatchPattern('staging.acme.com')).toBe('https://staging.acme.com/*');
    expect(toMatchPattern('localhost:3000')).toBe('http://localhost:3000/*');
    expect(toMatchPattern('https://*.acme.com/*')).toBe('https://*.acme.com/*');
    expect(toMatchPattern('')).toBeNull();
    expect(isValidMatchPattern('https://acme.com')).toBe(false);
  });

  it('matches URLs like Chrome (port-less patterns match any port)', () => {
    expect(urlMatchesPattern('http://localhost:3000/a', 'http://localhost/*')).toBe(true);
    expect(urlMatchesPattern('https://a.b.acme.com/x', 'https://*.acme.com/*')).toBe(true);
    expect(urlMatchesPattern('https://acme.com/x', 'https://*.acme.com/*')).toBe(true);
    expect(urlMatchesPattern('https://evilacme.com/x', 'https://*.acme.com/*')).toBe(false);
    expect(urlMatchesPattern('http://localhost:4000/', 'http://localhost:3000/*')).toBe(false);
  });

  it('glob-matches origins for routing', () => {
    expect(originMatchesGlob('http://localhost:3000', '*')).toBe(true);
    expect(originMatchesGlob('http://localhost:3000', 'http://localhost:*')).toBe(true);
    expect(originMatchesGlob('https://x.staging.acme.com', 'https://*.staging.acme.com')).toBe(
      true,
    );
    expect(originMatchesGlob('https://acme.com', 'https://*.staging.acme.com')).toBe(false);
  });
});

describe('routing', () => {
  const routes = [
    { id: 'a', originPattern: 'https://*.staging.acme.com', port: 4878, token: 'tok-staging' },
    { id: 'b', originPattern: '*', port: 4877, token: 'tok-default' },
  ];
  it('picks the first matching row', () => {
    expect(routeFor(routes, 'https://app.staging.acme.com/x')?.port).toBe(4878);
    expect(routeFor(routes, 'http://localhost:3000/')?.port).toBe(4877);
    expect(routeFor([], 'http://localhost/')).toBeNull();
  });
  it('resolves tokens for explicitly picked sessions', () => {
    expect(endpointForPort(routes, 4878, 'x')).toEqual({ port: 4878, token: 'tok-staging' });
    expect(endpointForPort(routes, 4999, 'fallback')).toEqual({ port: 4999, token: 'fallback' });
  });
  it('orders sessions with the routed one first', () => {
    const s = (port: number) => ({
      port,
      pid: port,
      projectName: `p${port}`,
      projectPath: '/',
      startedAt: new Date().toISOString(),
    });
    expect(orderSessions([s(4879), s(4877), s(4878), s(4877)], 4878).map((x) => x.port)).toEqual([
      4878, 4877, 4879,
    ]);
  });
});

describe('site access', () => {
  // Some sites a user has switched on.
  const defaults = ['https://example.com/*', 'https://*.example.com/*'];

  it('runs on no site out of the box', () => {
    expect(DEFAULT_ENABLED_ORIGINS).toEqual([]);
  });

  it('offers one-click enable on any web page that is not enabled yet', () => {
    expect(siteToEnable('https://staging.hosting.example/x?y=1', defaults)).toBe(
      'https://staging.hosting.example/*',
    );
    expect(siteToEnable('https://Mail.Google.com/', defaults)).toBe('https://mail.google.com/*');
    expect(siteToEnable('https://example.com.evil.test/', defaults)).toBe(
      'https://example.com.evil.test/*',
    );
    expect(siteToEnable('http://localhost:3000/a', defaults)).toBe('http://localhost/*');
    expect(siteToEnable('https://app.example.com/x', defaults)).toBeNull(); // already enabled
    expect(siteToEnable('https://anything.example/', [...ALL_SITES])).toBeNull();
    expect(siteToEnable('chrome://extensions', defaults)).toBeNull();
    expect(siteToEnable('file:///tmp/a.html', defaults)).toBeNull();
    expect(siteToEnable(undefined, defaults)).toBeNull();
  });

  it('all websites is the manifest optional permissions, stored as sites', () => {
    expect(coversAllSites([...defaults, ...ALL_SITES])).toBe(true);
    expect(coversAllSites([...defaults, 'https://*/*'])).toBe(false);
    expect(adoptGrantedOrigins(defaults, [...ALL_SITES])).toEqual([...defaults, ...ALL_SITES]);
  });

  it('never revokes a pattern that would take our own hosts or a kept site with it', () => {
    // Chrome revokes everything inside a removed pattern, required permissions included.
    expect(canRevoke('https://*/*', defaults)).toBe(false); // api.linear.app, example.com
    expect(canRevoke('http://*/*', [])).toBe(false); // 127.0.0.1
    expect(canRevoke('*://*/*', [])).toBe(false);
    expect(canRevoke('https://*.linear.app/*', [])).toBe(false);
    expect(canRevoke('https://*.example.com/*', ['https://example.com/*'])).toBe(false);
    expect(canRevoke('https://api.linear.app/*', [])).toBe(false);
    expect(canRevoke('<all_urls>', [])).toBe(false);
    expect(canRevoke('https://staging.example.com/*', defaults)).toBe(true);
    expect(canRevoke('https://*.example.org/*', defaults)).toBe(true);
    expect(canRevoke('https://example.com/*', ['https://*.example.com/*'])).toBe(true);
    expect(canRevoke('http://localhost/*', [])).toBe(true);
  });

  it('adopts newly granted site origins, ignoring our own plumbing hosts', () => {
    expect(adoptGrantedOrigins(defaults, ['https://pr-12.hosting.example/*'])).toEqual([
      ...defaults,
      'https://pr-12.hosting.example/*',
    ]);
    expect(
      adoptGrantedOrigins(defaults, ['https://api.linear.app/*', 'http://127.0.0.1/*']),
    ).toBeNull();
    expect(adoptGrantedOrigins(defaults, [defaults[0]!])).toBeNull();
    expect(adoptGrantedOrigins(defaults, undefined)).toBeNull();
  });
});
