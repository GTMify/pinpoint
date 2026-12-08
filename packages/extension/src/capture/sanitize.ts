import { LIMITS } from '@pinpoint/shared';

const REMOVE_SELECTOR =
  'script, style, link[rel~="stylesheet"], link[rel="preload"], noscript, template';
const SECRET_NAME = /pass(word)?|token|csrf|secret|otp|card|cvc|cvv|ssn|auth/i;
const MAX_ATTR = 200;

/** Remove scripts/styles, inline handlers and secret values from a detached clone. */
export function sanitizeClone(root: Element): Element {
  const clone = root.cloneNode(true) as Element;
  for (const node of Array.from(clone.querySelectorAll(REMOVE_SELECTOR))) node.remove();
  const all = [clone, ...Array.from(clone.querySelectorAll('*'))];
  for (const el of all) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = attr.value;
      if (name.startsWith('on') || name === 'srcdoc' || name.startsWith('data-pinpoint')) {
        el.removeAttribute(attr.name);
      } else if (
        (name === 'href' || name === 'src' || name === 'action' || name === 'formaction') &&
        /^\s*javascript:/i.test(value)
      ) {
        el.setAttribute(attr.name, '#');
      } else if (/^\s*data:/i.test(value) && value.length > 64) {
        el.setAttribute(attr.name, `${value.slice(0, 32)}…`);
      } else if (value.length > MAX_ATTR) {
        el.setAttribute(attr.name, `${value.slice(0, MAX_ATTR)}…`);
      }
    }
    const tag = el.tagName.toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') {
      const type = (el.getAttribute('type') ?? '').toLowerCase();
      const name = `${el.getAttribute('name') ?? ''} ${el.getAttribute('id') ?? ''} ${el.getAttribute('autocomplete') ?? ''}`;
      if (type === 'password' || type === 'hidden' || SECRET_NAME.test(name)) {
        el.removeAttribute('value');
        if (tag === 'textarea') el.textContent = '';
      }
    }
  }
  return clone;
}

/** Truncate to `max` characters without splitting a surrogate pair. */
export function truncate(s: string, max: number, suffix = '…'): string {
  if (s.length <= max) return s;
  let cut = max - suffix.length;
  const code = s.charCodeAt(cut - 1);
  if (code >= 0xd800 && code <= 0xdbff) cut--;
  return s.slice(0, cut) + suffix;
}

/** Sanitised, whitespace-collapsed, truncated outerHTML (≤ 4 KB). */
export function sanitizedOuterHTML(el: Element): string {
  const html = sanitizeClone(el)
    .outerHTML.replace(/>\s+</g, '> <')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return truncate(html, LIMITS.outerHTML, '<!-- truncated -->');
}
