import { shortSelector } from './selector';

export type PickCallbacks = {
  onHover: (el: Element | null) => void;
  onPick: (el: Element) => void;
  onCancel: () => void;
};

/**
 * Pick mode: highlight elements under the pointer, click selects, ↑/↓ walk to
 * parent/child, Enter selects, Esc exits. All page interaction is swallowed.
 */
export function startPickMode(
  doc: Document,
  isOwnUi: (el: Element) => boolean,
  cb: PickCallbacks,
  /** Start with this element highlighted (changing a selection), so ↑/↓ work at once. */
  initial?: Element | null,
): () => void {
  let current: Element | null = null;
  const trail: Element[] = [];

  const set = (el: Element | null): void => {
    current = el;
    cb.onHover(el);
  };

  const fromPoint = (x: number, y: number): Element | null => {
    const el = doc.elementFromPoint(x, y);
    if (!el || isOwnUi(el) || el === doc.documentElement || el === doc.body) return null;
    return el;
  };

  const onMove = (e: MouseEvent): void => {
    const el = fromPoint(e.clientX, e.clientY);
    if (el !== current) {
      trail.length = 0;
      set(el);
    }
  };
  const swallow = (e: Event): void => {
    if (e.target instanceof Element && isOwnUi(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onClick = (e: MouseEvent): void => {
    if (e.target instanceof Element && isOwnUi(e.target)) return;
    swallow(e);
    const el = current ?? fromPoint(e.clientX, e.clientY);
    if (el) finish(() => cb.onPick(el));
  };
  // Keys pick mode handles are always consumed, even when focus is still inside our own
  // (hidden) panel, so they never reach the panel's own Escape/Enter handling.
  const consume = (e: Event): void => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') {
      consume(e);
      finish(cb.onCancel);
    } else if (e.key === 'Enter' && current) {
      consume(e);
      const el = current;
      finish(() => cb.onPick(el));
    } else if (
      e.key === 'ArrowUp' &&
      current?.parentElement &&
      current.parentElement !== doc.body
    ) {
      consume(e);
      trail.push(current);
      set(current.parentElement);
    } else if (e.key === 'ArrowDown' && trail.length > 0) {
      consume(e);
      set(trail.pop() ?? null);
    }
  };
  const onScroll = (): void => cb.onHover(current);

  const opts = { capture: true } as const;
  doc.addEventListener('mousemove', onMove, opts);
  doc.addEventListener('click', onClick, opts);
  for (const type of [
    'mousedown',
    'mouseup',
    'pointerdown',
    'pointerup',
    'dblclick',
    'contextmenu',
    'auxclick',
  ]) {
    doc.addEventListener(type, swallow, opts);
  }
  doc.addEventListener('keydown', onKey, opts);
  doc.defaultView?.addEventListener('scroll', onScroll, { capture: true, passive: true });
  const prevCursor = doc.documentElement.style.cursor;
  doc.documentElement.style.cursor = 'crosshair';

  if (initial?.isConnected) set(initial);

  let done = false;
  function stop(): void {
    if (done) return;
    done = true;
    doc.removeEventListener('mousemove', onMove, opts);
    doc.removeEventListener('click', onClick, opts);
    for (const type of [
      'mousedown',
      'mouseup',
      'pointerdown',
      'pointerup',
      'dblclick',
      'contextmenu',
      'auxclick',
    ]) {
      doc.removeEventListener(type, swallow, opts);
    }
    doc.removeEventListener('keydown', onKey, opts);
    doc.defaultView?.removeEventListener('scroll', onScroll, { capture: true });
    doc.documentElement.style.cursor = prevCursor;
  }
  function finish(then: () => void): void {
    stop();
    then();
  }
  return stop;
}

export function hoverLabel(el: Element): string {
  return shortSelector(el);
}
