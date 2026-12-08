export type Rect = { x: number; y: number; width: number; height: number };
export type CropPlan = {
  /** Source rectangle in screenshot (device) pixels. */
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  /** Output size after optional downscaling. */
  dw: number;
  dh: number;
  /** True when part of the element lies outside the viewport. */
  partial: boolean;
};

export const CROP_PADDING = 16;
export const MAX_OUTPUT_EDGE = 1600;

/**
 * Work out the crop for an element screenshot. `rect` and `viewport` are CSS px;
 * `imageWidth/Height` are the captured bitmap's pixels. The scale is derived from
 * the bitmap (robust to page zoom) rather than trusting devicePixelRatio alone.
 * Returns null when no part of the element is visible.
 */
export function planCrop(
  rect: Rect,
  viewport: { width: number; height: number },
  image: { width: number; height: number },
  padding = CROP_PADDING,
  maxEdge = MAX_OUTPUT_EDGE,
): CropPlan | null {
  const scaleX = image.width / viewport.width;
  const scaleY = image.height / viewport.height;
  const left = Math.max(0, rect.x - padding);
  const top = Math.max(0, rect.y - padding);
  const right = Math.min(viewport.width, rect.x + rect.width + padding);
  const bottom = Math.min(viewport.height, rect.y + rect.height + padding);
  if (right <= left || bottom <= top) return null;
  if (
    rect.x + rect.width <= 0 ||
    rect.y + rect.height <= 0 ||
    rect.x >= viewport.width ||
    rect.y >= viewport.height
  ) {
    return null;
  }
  const partial =
    rect.x < 0 ||
    rect.y < 0 ||
    rect.x + rect.width > viewport.width ||
    rect.y + rect.height > viewport.height;
  const sx = Math.round(left * scaleX);
  const sy = Math.round(top * scaleY);
  const sw = Math.max(1, Math.min(image.width - sx, Math.round((right - left) * scaleX)));
  const sh = Math.max(1, Math.min(image.height - sy, Math.round((bottom - top) * scaleY)));
  const ratio = Math.min(1, maxEdge / Math.max(sw, sh));
  return {
    sx,
    sy,
    sw,
    sh,
    dw: Math.max(1, Math.round(sw * ratio)),
    dh: Math.max(1, Math.round(sh * ratio)),
    partial,
  };
}
