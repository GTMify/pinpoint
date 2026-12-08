import { browser } from 'wxt/browser';
import { planCrop, type Rect } from '../lib/crop';
import type { ScreenshotResult } from '../lib/messages';

async function blobToDataUrl(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < buf.length; i += CHUNK)
    bin += String.fromCharCode(...buf.subarray(i, i + CHUNK));
  return `data:image/png;base64,${btoa(bin)}`;
}

/**
 * Capture the visible tab and crop to the element rect (+16px padding), scaled to
 * device pixels with OffscreenCanvas. Elements larger than the viewport are cropped
 * to the visible part and flagged as partial.
 */
export async function captureElementScreenshot(
  windowId: number,
  rect: Rect,
  viewport: { width: number; height: number },
): Promise<ScreenshotResult> {
  try {
    const shot = await browser.tabs.captureVisibleTab(windowId, { format: 'png' });
    const bitmap = await createImageBitmap(await (await fetch(shot)).blob());
    try {
      const plan = planCrop(rect, viewport, { width: bitmap.width, height: bitmap.height });
      if (!plan)
        return { dataUrl: null, partial: true, error: 'Element is not visible in the viewport.' };
      const canvas = new OffscreenCanvas(plan.dw, plan.dh);
      const ctx = canvas.getContext('2d');
      if (!ctx) return { dataUrl: null, partial: false, error: 'Canvas unavailable.' };
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(bitmap, plan.sx, plan.sy, plan.sw, plan.sh, 0, 0, plan.dw, plan.dh);
      const blob = await canvas.convertToBlob({ type: 'image/png' });
      return { dataUrl: await blobToDataUrl(blob), partial: plan.partial };
    } finally {
      bitmap.close();
    }
  } catch (err) {
    return {
      dataUrl: null,
      partial: false,
      error: err instanceof Error ? err.message : 'Screenshot failed.',
    };
  }
}
