/**
 * contextMenus.onClicked doesn't say which element was clicked, so remember the
 * target of the last `contextmenu` event (capture phase, before the page can stop it).
 */
export function createTargetTracker(doc: Document, isOwnUi: (el: Element) => boolean) {
  let last: { el: Element; at: number } | null = null;
  const onContextMenu = (e: MouseEvent): void => {
    const target = e.target;
    if (target instanceof Element && !isOwnUi(target)) last = { el: target, at: Date.now() };
  };
  doc.addEventListener('contextmenu', onContextMenu, true);
  return {
    /** The last right-clicked element if it's recent and still in the document. */
    recent(maxAgeMs = 60_000): Element | null {
      if (!last || Date.now() - last.at > maxAgeMs || !last.el.isConnected) return null;
      return last.el;
    },
    dispose(): void {
      doc.removeEventListener('contextmenu', onContextMenu, true);
    },
  };
}
