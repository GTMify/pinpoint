import { LIMITS, type CapturedElement } from '@pinpoint/shared';
import { sanitizedOuterHTML, truncate } from './sanitize';
import { buildSelector, isStableClass, isStableId } from './selector';

/** `section#pricing.pricing-grid` style summary of an element. */
export function summarize(el: Element): string {
  let out = el.tagName.toLowerCase();
  if (el.id && isStableId(el.id)) out += `#${el.id}`;
  const classes = Array.from(el.classList).filter(isStableClass).slice(0, 3);
  if (classes.length) out += `.${classes.join('.')}`;
  return truncate(out, LIMITS.ancestorSummary);
}

export function ancestry(el: Element, max: number = LIMITS.ancestry): string[] {
  const out: string[] = [];
  let node = el.parentElement;
  while (node && out.length < max && node.tagName !== 'BODY' && node.tagName !== 'HTML') {
    out.push(summarize(node));
    node = node.parentElement;
  }
  return out;
}

export function dataAttributes(el: Element): Record<string, string> {
  const out: Record<string, string> = {};
  let n = 0;
  for (const attr of Array.from(el.attributes)) {
    if (!attr.name.startsWith('data-') || attr.name.startsWith('data-pinpoint')) continue;
    if (n++ >= LIMITS.dataAttributes) break;
    out[attr.name.slice(0, 128)] = truncate(attr.value, LIMITS.dataAttributeValue);
  }
  return out;
}

function visibleText(el: Element): string {
  // innerText is layout-aware but missing on SVG elements (and in some test DOMs).
  const inner: unknown = (el as HTMLElement).innerText;
  const raw = typeof inner === 'string' && inner !== '' ? inner : el.textContent;
  return truncate(
    raw
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim(),
    LIMITS.text,
  );
}

/** Everything we know about an element, minus the screenshot (added by the background worker). */
export function captureElement(el: Element, win: Window = window): CapturedElement {
  const rect = el.getBoundingClientRect();
  const loc = win.location;
  const captured: CapturedElement = {
    url: truncate(loc.href, LIMITS.url),
    pathname: truncate(loc.pathname, LIMITS.url),
    title: truncate(win.document.title, LIMITS.title),
    selector: truncate(buildSelector(el), LIMITS.selector),
    outerHTML: sanitizedOuterHTML(el),
    text: visibleText(el),
    tag: el.tagName.toLowerCase(),
    classes: Array.from(el.classList)
      .filter((c) => !c.startsWith('pinpoint-'))
      .slice(0, LIMITS.classes)
      .map((c) => c.slice(0, LIMITS.className)),
    dataAttributes: dataAttributes(el),
    ancestry: ancestry(el),
    rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
    viewport: { width: win.innerWidth, height: win.innerHeight, dpr: win.devicePixelRatio || 1 },
  };
  if (el.id) captured.id = el.id.slice(0, 256);
  return captured;
}
