/** Default port the channel server listens on (override with PINPOINT_PORT). */
export const DEFAULT_PORT = 4877;
/** Header carrying the shared secret between the extension and a channel server. */
export const TOKEN_HEADER = 'X-Pinpoint-Token';

export const LIMITS = {
  /** Max bytes of a POST /requests body. */
  bodyBytes: 5 * 1024 * 1024,
  outerHTML: 4096,
  text: 500,
  note: 10_000,
  linearTitle: 80,
  selector: 2048,
  url: 4096,
  title: 1024,
  ancestry: 5,
  ancestorSummary: 256,
  classes: 64,
  className: 256,
  dataAttributes: 64,
  dataAttributeValue: 1024,
  /** Data URL length; a 5 MB body cap bounds it anyway. */
  screenshot: 4_800_000,
  statusMessage: 8000,
} as const;

/**
 * The Chrome Web Store item's public key (Developer Dashboard → Package → View public
 * key), pinned in unpacked builds so they get the same ID as the store install. Only the
 * public half exists here; Chrome derives the ID from it. (The name predates the store
 * listing.)
 */
export const DEV_MANIFEST_KEY =
  'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvq7vCROZ8paFQgt4dLC3Nah8i2rXXs2Vj2r+vw4wUoPda84cfEqtORmqnqvZdalVEhNvnWEZpt3jJmg6ivqdGj1hH1vm63UprzBxEbxwYn4Xq6Mll4dFFd4nrsxmSOx5vgiJfCADKgZr89LefwJGGDPsBTeO3kBRNETy0eph9849Y8l1Zp+Yk/sRqu3OQOpwv0upsq4TASPpYtw9JR0jtiZAH47isWHLsLGuVt6jVHLluCyu7mcnRTyM6lDxQnUFQU/gX2+pa0XANz1qfx0C6GgRRnX7G/EeDV4dnh/Zu1FhS+vwo3PKsnCuaRdMmImydG+fNb9QqEH3wG/l9Z7TWwIDAQAB';
/** The store item's ID, derived from DEV_MANIFEST_KEY (sha256 → a-p alphabet). */
export const DEV_EXTENSION_ID = 'hgdjannedignncfhkkamldeaenolnnlf';

/**
 * Sites Pinpoint runs on out of the box (granted at install): GTMify production,
 * gtmify.io and every subdomain (e.g. app.gtmify.io). Override at build time with
 * WXT_PINPOINT_ORIGINS.
 */
export const DEFAULT_ENABLED_ORIGINS = ['https://gtmify.io/*', 'https://*.gtmify.io/*'] as const;

/**
 * Hosts containing one of these get a one-click "Enable on this site" in the toolbar
 * popup (GTMify dev and staging instances on other domains). Chrome match patterns can't
 * express "contains", and a wildcard over a shared hosting domain would cover other
 * customers' sites too, so each host is granted individually.
 */
export const SUGGESTED_HOST_KEYWORDS = ['gtmify'] as const;
