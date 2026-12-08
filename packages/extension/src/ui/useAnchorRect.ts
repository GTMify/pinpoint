import { useEffect, useState } from 'react';
import type { Box } from './anchor';

/** Track an element's viewport rect every animation frame (scroll, resize, reflow). */
export function useAnchorRect(element: Element, fallback: Box): Box {
  const [rect, setRect] = useState<Box>(fallback);
  useEffect(() => {
    let frame = 0;
    let last = '';
    const tick = () => {
      if (element.isConnected) {
        const r = element.getBoundingClientRect();
        const key = `${r.x}|${r.y}|${r.width}|${r.height}`;
        if (key !== last) {
          last = key;
          setRect({ x: r.x, y: r.y, width: r.width, height: r.height });
        }
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [element]);
  return rect;
}
