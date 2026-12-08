import { LIMITS, type CapturedElement, type Target } from '@pinpoint/shared';
import { captureElement } from '../../capture/element';
import { hoverLabel, startPickMode } from '../../capture/pick';
import { shortSelector } from '../../capture/selector';
import { createTargetTracker } from '../../capture/tracker';
import { sendToBg } from '../../lib/bg';
import type { Store } from '../../ui/store';

const nextFrame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** Glue between browser events, the background worker and the UI store. */
export class Controller {
  private readonly tracker;
  private stopPick: (() => void) | null = null;
  private restoreFocus: HTMLElement | null = null;
  private key = 0;

  constructor(
    private readonly store: Store,
    private readonly isOwnUi: (el: Element) => boolean,
    private readonly doc: Document = document,
  ) {
    this.tracker = createTargetTracker(doc, isOwnUi);
  }

  /** Context-menu entry point: use the right-clicked element, or fall back to pick mode. */
  async open(target: Target): Promise<void> {
    const el = this.tracker.recent();
    if (!el) {
      this.pick(target);
      return;
    }
    await this.compose(el, target);
  }

  private showHover(el: Element | null): void {
    if (!el) {
      this.store.set({ hover: undefined });
      return;
    }
    const r = el.getBoundingClientRect();
    this.store.set({
      hover: {
        rect: { x: r.x, y: r.y, width: r.width, height: r.height },
        label: hoverLabel(el),
      },
    });
  }

  pick(target?: Target): void {
    this.cancel();
    this.store.set({
      mode: 'picking',
      ...(target ? { pickTarget: target } : {}),
      hover: undefined,
    });
    this.stopPick = startPickMode(this.doc, this.isOwnUi, {
      onHover: (el) => this.showHover(el),
      onPick: (el) => {
        this.stopPick = null;
        void this.compose(el, target ?? 'claude');
      },
      onCancel: () => {
        this.stopPick = null;
        this.store.set({ mode: 'idle', hover: undefined });
      },
    });
  }

  /**
   * Change the element of the open panel: pick mode starts on the current element (↑/↓
   * walk parent/child). Picking re-captures it; Esc returns to the panel unchanged. The
   * panel stays mounted throughout, so the note and Linear fields are kept.
   */
  repick(): void {
    const current = this.store.get().compose;
    if (!current || this.store.get().mode !== 'composing') return;
    // The panel is about to be hidden: don't leave keyboard focus inside it.
    const focused = this.doc.activeElement;
    if (focused instanceof HTMLElement && this.isOwnUi(focused)) focused.blur();
    this.store.set({ mode: 'picking', pickTarget: current.target, hover: undefined });
    this.stopPick = startPickMode(
      this.doc,
      this.isOwnUi,
      {
        onHover: (el) => this.showHover(el),
        onPick: (el) => {
          this.stopPick = null;
          void this.recapture(el);
        },
        onCancel: () => {
          this.stopPick = null;
          this.store.set((s) => ({
            mode: 'composing',
            hover: undefined,
            ...(s.compose ? { compose: { ...s.compose, refocus: s.compose.refocus + 1 } } : {}),
          }));
        },
      },
      current.element,
    );
  }

  private async recapture(el: Element): Promise<void> {
    this.store.set({ mode: 'capturing', hover: undefined });
    const captured = await this.capture(el);
    this.store.set((s) =>
      s.compose
        ? {
            mode: 'composing',
            compose: {
              ...s.compose,
              element: el,
              captured,
              shortLabel: shortSelector(el),
              refocus: s.compose.refocus + 1,
            },
          }
        : { mode: 'idle' },
    );
  }

  /** Let the hidden UI paint away, then capture the element and its screenshot. */
  private async capture(el: Element): Promise<CapturedElement> {
    await nextFrame();
    await nextFrame();
    const captured = captureElement(el);
    const shot = await sendToBg({
      type: 'capture-screenshot',
      rect: captured.rect,
      viewport: captured.viewport,
    }).catch(() => null);
    if (shot?.dataUrl) {
      captured.screenshot = shot.dataUrl;
      if (shot.partial) captured.screenshotPartial = true;
    }
    return captured;
  }

  async compose(el: Element, target: Target): Promise<void> {
    this.stopPick?.();
    this.stopPick = null;
    const active = this.doc.activeElement;
    this.restoreFocus = active instanceof HTMLElement && !this.isOwnUi(active) ? active : null;

    // Hide our UI, let the page paint, then capture.
    this.store.set({ mode: 'capturing', hover: undefined, compose: undefined });
    // Fetched while the screenshot is taken (same URL captureElement will record).
    const url = this.doc.location.href.slice(0, LIMITS.url);
    const contextPromise = sendToBg({ type: 'get-context', url }).catch(() => null);
    const captured = await this.capture(el);
    const key = ++this.key;
    this.store.set({
      mode: 'composing',
      compose: {
        key,
        element: el,
        captured,
        shortLabel: shortSelector(el),
        target,
        context: null,
        refocus: 0,
      },
    });
    const context = await contextPromise;
    const current = this.store.get().compose;
    if (context && current?.key === key) {
      this.store.set({ compose: { ...current, context }, theme: context.settings.theme });
    }
  }

  cancel(): void {
    this.stopPick?.();
    this.stopPick = null;
    const wasComposing = this.store.get().mode === 'composing';
    this.store.set({ mode: 'idle', compose: undefined, hover: undefined });
    if (wasComposing && this.restoreFocus?.isConnected)
      this.restoreFocus.focus({ preventScroll: true });
    this.restoreFocus = null;
  }

  dispose(): void {
    this.cancel();
    this.tracker.dispose();
  }
}
