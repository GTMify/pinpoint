const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function focusableIn(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute('inert') && el.getClientRects().length > 0,
  );
}

/** Keep Tab / Shift+Tab inside `container` (works inside a shadow root). */
export function trapTab(e: KeyboardEvent, container: HTMLElement): void {
  if (e.key !== 'Tab') return;
  const items = focusableIn(container);
  if (items.length === 0) {
    e.preventDefault();
    return;
  }
  const root = container.getRootNode() as Document | ShadowRoot;
  const active = root.activeElement as HTMLElement | null;
  const first = items[0];
  const last = items[items.length - 1];
  const index = active ? items.indexOf(active) : -1;
  if (e.shiftKey && (index <= 0 || !container.contains(active))) {
    e.preventDefault();
    last?.focus();
  } else if (!e.shiftKey && (index === items.length - 1 || !container.contains(active))) {
    e.preventDefault();
    first?.focus();
  }
}
