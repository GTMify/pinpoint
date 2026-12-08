import { SUGGESTED_HOST_KEYWORDS } from '@pinpoint/shared';
import { isValidMatchPattern, urlMatchesPattern } from './origins';

/** Hosts the extension always holds for its own plumbing, never "sites". */
const INTERNAL = new Set([
  'https://api.linear.app/*',
  'https://uploads.linear.app/*',
  'http://127.0.0.1/*',
  '<all_urls>',
]);

/**
 * If the active tab is on a host we suggest (its name contains a keyword) that isn't
 * enabled yet, return the exact-host pattern to request; otherwise null.
 */
export function siteToEnable(
  url: string | undefined,
  enabledOrigins: readonly string[],
  keywords: readonly string[] = SUGGESTED_HOST_KEYWORDS,
): string | null {
  if (!url) return null;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
  const host = u.hostname.toLowerCase();
  if (!keywords.some((k) => host.includes(k))) return null;
  if (enabledOrigins.some((p) => urlMatchesPattern(url, p))) return null;
  return `${u.protocol}//${host}/*`;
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
    (o) => isValidMatchPattern(o) && !INTERNAL.has(o) && !enabledOrigins.includes(o),
  );
  return fresh.length > 0 ? [...enabledOrigins, ...fresh] : null;
}
