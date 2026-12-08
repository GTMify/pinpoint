/**
 * Chrome match-pattern helpers. Enabled origins are stored as match patterns
 * (`https://*.example.com/*`), which double as permission and content-script patterns.
 */
const PATTERN_RE = /^(\*|https?):\/\/(\*|(?:\*\.)?[^/*:]+)(:(\*|\d+))?\/(.*)$/;

export function isValidMatchPattern(p: string): boolean {
  return PATTERN_RE.test(p.trim());
}

/** Turn user input (`example.com`, `https://a.b`, `localhost:3000`) into a match pattern. */
export function toMatchPattern(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (isValidMatchPattern(s)) return s;
  if (!/^[a-z*]+:\/\//i.test(s))
    s = `${/^(localhost|127\.0\.0\.1)/.test(s) ? 'http' : 'https'}://${s}`;
  const m = /^(\*|https?):\/\/([^/]+)/i.exec(s);
  if (!m?.[1] || !m[2]) return null;
  // Chrome match patterns ignore the port unless one is given; keep a given port.
  const pattern = `${m[1].toLowerCase()}://${m[2].toLowerCase()}/*`;
  return isValidMatchPattern(pattern) ? pattern : null;
}

/** Does a URL match a Chrome match pattern? (Port-less patterns match any port.) */
export function urlMatchesPattern(url: string, pattern: string): boolean {
  const m = PATTERN_RE.exec(pattern.trim());
  if (!m) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  const [, scheme, host, , port, path] = m;
  const proto = u.protocol.replace(':', '');
  if (scheme === '*' ? proto !== 'http' && proto !== 'https' : proto !== scheme) return false;
  if (host !== '*') {
    if (host?.startsWith('*.')) {
      const base = host.slice(2);
      if (u.hostname !== base && !u.hostname.endsWith(`.${base}`)) return false;
    } else if (u.hostname !== host) {
      return false;
    }
  }
  if (port && port !== '*' && u.port !== port) return false;
  const re = new RegExp(
    `^/${(path ?? '')
      .split('*')
      .map((x) => x.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
      .join('.*')}$`,
  );
  return re.test(u.pathname + u.search);
}

/** Glob match for routing rows: `*`, `http://localhost:*`, `https://*.staging.example.com`. */
export function originMatchesGlob(origin: string, glob: string): boolean {
  const g = glob.trim();
  if (g === '' || g === '*') return true;
  const re = new RegExp(
    `^${g
      .split('*')
      .map((x) => x.replace(/[.+?^${}()|[\]\\/]/g, '\\$&'))
      .join('.*')}$`,
    'i',
  );
  return re.test(origin);
}
