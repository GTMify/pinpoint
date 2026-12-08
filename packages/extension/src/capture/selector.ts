import { finder } from '@medv/finder';
import { isGeneratedClassName, isStateClassName } from '@pinpoint/shared';

const IGNORED_ATTRS =
  /^data-(reactid|reactroot|v-|pinpoint|headlessui|state|active|selected|open|focus|hover|turbo|astro-cid|emotion|styled)/i;
/** data-* attributes that are designed to be stable hooks get priority. */
const PREFERRED_ATTRS =
  /^data-(testid|test|test-id|qa|cy|id|section|component|block|name|role|track|plan|key|slug)$/i;

function stableToken(value: string): boolean {
  return (
    value.length > 0 && value.length <= 60 && !/\s/.test(value) && !isGeneratedClassName(value)
  );
}

export function isStableId(id: string): boolean {
  return stableToken(id) && !/^\d/.test(id) && !/^(ember|react|radix|headlessui|mui|:r)/i.test(id);
}

export function isStableDataAttr(name: string, value: string): boolean {
  if (!name.startsWith('data-') || IGNORED_ATTRS.test(name)) return false;
  if (value === '' || value.length > 60 || /^(true|false)$/i.test(value)) return false;
  return PREFERRED_ATTRS.test(name) || stableToken(value);
}

export function isStableClass(name: string): boolean {
  return !isGeneratedClassName(name) && !isStateClassName(name) && !name.startsWith('pinpoint-');
}

/** CSS.escape with a fallback for environments that lack it. */
export function cssEscape(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
  return value.replace(/([^a-zA-Z0-9_-])/g, '\\$1').replace(/^(\d)/, '\\3$1 ');
}

/** Structural fallback: tag:nth-of-type chain from the nearest stable id (or the root). */
export function fallbackSelector(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node.nodeType === 1 && node !== node.ownerDocument.documentElement) {
    if (node.id && isStableId(node.id)) {
      parts.unshift(`#${cssEscape(node.id)}`);
      break;
    }
    const tag = node.tagName.toLowerCase();
    const parent: Element | null = node.parentElement;
    if (parent) {
      const same = Array.from(parent.children).filter((c) => c.tagName === node?.tagName);
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(node) + 1})` : tag);
    } else {
      parts.unshift(tag);
    }
    node = parent;
  }
  return parts.join(' > ') || el.tagName.toLowerCase();
}

/**
 * A unique, robust CSS selector. Prefers ids, then data-* attributes, then stable
 * classes; ignores generated (hashed) class names and runtime state classes.
 */
export function buildSelector(el: Element): string {
  // <body> is missing in frameset/XML documents.
  const root: Element = el.ownerDocument.querySelector('body') ?? el.ownerDocument.documentElement;
  if (el.id && isStableId(el.id)) {
    const byId = `#${cssEscape(el.id)}`;
    if (el.ownerDocument.querySelectorAll(byId).length === 1) return byId;
  }
  try {
    const selector = finder(el, {
      root,
      idName: isStableId,
      attr: isStableDataAttr,
      className: isStableClass,
      tagName: () => true,
      seedMinLength: 1,
      optimizedMinLength: 2,
      timeoutMs: 300,
      maxNumberOfPathChecks: 5_000,
    });
    if (el.ownerDocument.querySelector(selector) === el) return selector;
  } catch {
    // finder throws on timeout / when nothing unique is found
  }
  return fallbackSelector(el);
}

/** Short label for the element chip: `a.pricing-card__cta` / `#hero`. */
export function shortSelector(el: Pick<Element, 'tagName' | 'id' | 'classList'>): string {
  const tag = el.tagName.toLowerCase();
  if (el.id && isStableId(el.id)) return `${tag}#${el.id}`;
  const cls = Array.from(el.classList).find(isStableClass);
  return cls ? `${tag}.${cls}` : tag;
}
