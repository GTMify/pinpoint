export type Box = { x: number; y: number; width: number; height: number };
export type Placement = 'right' | 'left' | 'bottom' | 'top' | 'center';
export type Position = { top: number; left: number; placement: Placement };

const clamp = (v: number, min: number, max: number): number =>
  Math.min(Math.max(v, min), Math.max(min, max));

/**
 * Place the panel next to the anchor: try right, left, below, above; when none
 * fits, use the side with the most room. The result is always shifted to stay
 * fully on screen (with `margin` px of breathing room).
 */
export function computePanelPosition(
  anchor: Box,
  panel: { width: number; height: number },
  viewport: { width: number; height: number },
  gap = 12,
  margin = 12,
): Position {
  const vw = viewport.width;
  const vh = viewport.height;
  const fitsX = (left: number) => left >= margin && left + panel.width <= vw - margin;
  const fitsY = (top: number) => top >= margin && top + panel.height <= vh - margin;
  const centerY = clamp(
    anchor.y + anchor.height / 2 - panel.height / 2,
    margin,
    vh - margin - panel.height,
  );
  const centerX = clamp(
    anchor.x + anchor.width / 2 - panel.width / 2,
    margin,
    vw - margin - panel.width,
  );

  const candidates: { placement: Placement; left: number; top: number; room: number }[] = [
    {
      placement: 'right',
      left: anchor.x + anchor.width + gap,
      top: centerY,
      room: vw - (anchor.x + anchor.width),
    },
    { placement: 'left', left: anchor.x - gap - panel.width, top: centerY, room: anchor.x },
    {
      placement: 'bottom',
      left: centerX,
      top: anchor.y + anchor.height + gap,
      room: vh - (anchor.y + anchor.height),
    },
    { placement: 'top', left: centerX, top: anchor.y - gap - panel.height, room: anchor.y },
  ];
  const fit = candidates.find((c) => fitsX(c.left) && fitsY(c.top));
  if (fit)
    return { top: Math.round(fit.top), left: Math.round(fit.left), placement: fit.placement };

  // Nothing fits cleanly (huge element or tiny viewport): float over, shifted on screen.
  const best = [...candidates].sort((a, b) => b.room - a.room)[0];
  const horizontal = best?.placement === 'left' || best?.placement === 'right';
  const enough = best ? best.room >= (horizontal ? panel.width : panel.height) + gap : false;
  if (best && enough) {
    return {
      top: Math.round(clamp(best.top, margin, vh - margin - panel.height)),
      left: Math.round(clamp(best.left, margin, vw - margin - panel.width)),
      placement: best.placement,
    };
  }
  return {
    top: Math.round(clamp(vh - margin - panel.height, margin, vh - margin - panel.height)),
    left: Math.round(clamp(vw - margin - panel.width, margin, vw - margin - panel.width)),
    placement: 'center',
  };
}
