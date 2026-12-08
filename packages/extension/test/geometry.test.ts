import { describe, expect, it } from 'vitest';
import { planCrop } from '../src/lib/crop';
import { computePanelPosition } from '../src/ui/anchor';

describe('planCrop', () => {
  const viewport = { width: 1000, height: 800 };
  const image = { width: 2000, height: 1600 }; // dpr 2

  it('crops element + 16px padding in device pixels', () => {
    expect(planCrop({ x: 100, y: 100, width: 200, height: 50 }, viewport, image)).toEqual({
      sx: 168,
      sy: 168,
      sw: 464,
      sh: 164,
      dw: 464,
      dh: 164,
      partial: false,
    });
  });

  it('clamps to the viewport and flags tall elements as partial', () => {
    const p = planCrop({ x: 0, y: -300, width: 1000, height: 2000 }, viewport, image);
    expect(p).toMatchObject({ sx: 0, sy: 0, sw: 2000, sh: 1600, partial: true });
    expect(Math.max(p?.dw ?? 0, p?.dh ?? 0)).toBeLessThanOrEqual(1600);
  });

  it('returns null for off-screen elements', () => {
    expect(planCrop({ x: 0, y: 900, width: 10, height: 10 }, viewport, image)).toBeNull();
    expect(planCrop({ x: -50, y: 0, width: 20, height: 10 }, viewport, image)).toBeNull();
  });

  it('derives scale from the bitmap (page zoom)', () => {
    const p = planCrop({ x: 100, y: 100, width: 100, height: 100 }, viewport, {
      width: 1500,
      height: 1200,
    });
    expect(p?.sx).toBe(126); // 84 * 1.5
  });
});

describe('computePanelPosition', () => {
  const vp = { width: 1280, height: 800 };
  const panel = { width: 368, height: 300 };

  it('prefers the right side', () => {
    const p = computePanelPosition({ x: 100, y: 200, width: 200, height: 40 }, panel, vp);
    expect(p.placement).toBe('right');
    expect(p.left).toBe(312);
  });

  it('flips to the left near the right edge', () => {
    const p = computePanelPosition({ x: 1000, y: 200, width: 200, height: 40 }, panel, vp);
    expect(p.placement).toBe('left');
    expect(p.left + panel.width).toBeLessThanOrEqual(1000 - 12);
  });

  it('goes below full-width elements and stays on screen', () => {
    const p = computePanelPosition({ x: 0, y: 50, width: 1280, height: 100 }, panel, vp);
    expect(p.placement).toBe('bottom');
    expect(p.left).toBeGreaterThanOrEqual(12);
    expect(p.left + panel.width).toBeLessThanOrEqual(1280 - 12);
  });

  it('shifts on screen when the element fills the viewport', () => {
    const p = computePanelPosition({ x: 0, y: -500, width: 1280, height: 3000 }, panel, vp);
    expect(p.top).toBeGreaterThanOrEqual(12);
    expect(p.top + panel.height).toBeLessThanOrEqual(800 - 12);
    expect(p.left + panel.width).toBeLessThanOrEqual(1280 - 12);
  });

  it('clamps vertically near the bottom', () => {
    const p = computePanelPosition({ x: 100, y: 760, width: 100, height: 30 }, panel, vp);
    expect(p.top + panel.height).toBeLessThanOrEqual(800 - 12);
  });
});
