import { isValidMatchPattern, urlMatchesPattern } from './origins';

/** Hosts the extension always holds for its own plumbing, never "sites". */
const INTERNAL = [
  'https://api.linear.app/*',
  'https://uploads.linear.app/*',
  'http://127.0.0.1/*',
] as const;
const NOT_SITES = new Set<string>([...INTERNAL, '<all_urls>']);

/**
 * "All websites": exactly the manifest's optional host permissions, so turning it on
 * never asks Chrome for anything new. Stored in enabledOrigins like any other site.
 */
export const ALL_SITES = ['https://*/*', 'http://*/*'] as const;

export function coversAllSites(origins: readonly string[]): boolean {
  return ALL_SITES.every((o) => origins.includes(o));
}

/**
 * If the active tab is an http(s) page Pinpoint isn't enabled on, return the exact-host
 * pattern to request; otherwise null. Only shown when the user opens the popup there.
 */
export function siteToEnable(
  url: string | undefined,
  enabledOrigins: readonly string[],
): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  if (enabledOrigins.some((p) => urlMatchesPattern(url, p))) return null;
  return `${u.protocol}//${u.hostname.toLowerCase()}/*`;
}

/**
 * Origins just granted as optional host permissions become enabled sites. Only our own
 * enable flows request them, and the popup may be closed by the permission prompt
 * before it can save, so the background adopts them. Returns null when nothing changes.
 */
export function adoptGrantedOrigins(
  enabledOrigins: readonly string[],
  granted: readonly string[] | undefined,
): string[] | null {
  const fresh = (granted ?? []).filter(
    (o) => isValidMatchPattern(o) && !NOT_SITES.has(o) && !enabledOrigins.includes(o),
  );
  return fresh.length > 0 ? [...enabledOrigins, ...fresh] : null;
}

/** A URL that `pattern` matches, standing in for the whole pattern in coverage checks. */
function sampleUrl(pattern: string): string | null {
  const m = /^(\*|https?):\/\/(\*|(?:\*\.)?[^/*:]+)(?::(\*|\d+))?\//.exec(pattern);
  if (!m?.[1] || !m[2]) return null;
  const scheme = m[1] === '*' ? 'https' : m[1];
  // `*.x` stands for a subdomain: it is only inside a pattern that covers subdomains.
  const host = m[2] === '*' ? 'pinpoint-sample.invalid' : m[2].replace(/^\*\./, 'pinpoint-sample.');
  const port = m[3] && m[3] !== '*' ? `:${m[3]}` : '';
  return `${scheme}://${host}${port}/`;
}

/**
 * May Pinpoint hand `pattern` back to Chrome when the user removes it? Chrome's
 * permissions.remove also revokes every granted pattern inside the one removed, the
 * manifest's required ones included, and getting those back needs a fresh prompt
 * (checked in Chromium: removing https://*\/* took api.linear.app and 127.0.0.1 with
 * it). So never revoke a pattern that covers our own hosts or another kept site;
 * dropping it from enabledOrigins already stops Pinpoint running there.
 */
export function canRevoke(pattern: string, keptOrigins: readonly string[]): boolean {
  if (!isValidMatchPattern(pattern) || NOT_SITES.has(pattern)) return false;
  return [...INTERNAL, ...keptOrigins]
    .filter((o) => o !== pattern)
    .every((o) => {
      const url = sampleUrl(o);
      return url !== null && !urlMatchesPattern(url, pattern);
    });
}
