import { describe, expect, it } from 'vitest';
import { PinpointRequestSchema, RequestStatusSchema, type PinpointRequest } from '../src/index.js';

const base: PinpointRequest = {
  id: '6f1c1f5e-3b1a-4c55-9a7a-0c8f6e1d2b3a',
  target: 'claude',
  note: 'Make the CTA bigger',
  createdAt: new Date('2026-01-01T00:00:00Z').toISOString(),
  element: {
    url: 'https://example.com/pricing?x=1',
    pathname: '/pricing',
    title: 'Pricing',
    selector: '#cta',
    outerHTML: '<a id="cta">Buy</a>',
    text: 'Buy',
    tag: 'a',
    id: 'cta',
    classes: ['btn'],
    dataAttributes: { 'data-plan': 'pro' },
    ancestry: ['section#pricing.pricing-grid'],
    rect: { x: 1, y: 2, width: 3, height: 4 },
    viewport: { width: 1280, height: 800, dpr: 2 },
  },
};

describe('PinpointRequestSchema', () => {
  it('accepts a valid request', () => {
    expect(PinpointRequestSchema.parse(base)).toEqual(base);
  });

  it('rejects an empty note', () => {
    expect(PinpointRequestSchema.safeParse({ ...base, note: '   ' }).success).toBe(false);
  });

  it('rejects a non-PNG screenshot', () => {
    const r = PinpointRequestSchema.safeParse({
      ...base,
      element: { ...base.element, screenshot: 'data:text/html;base64,PHNjcmlwdD4=' },
    });
    expect(r.success).toBe(false);
  });

  it('rejects oversize outerHTML', () => {
    const r = PinpointRequestSchema.safeParse({
      ...base,
      element: { ...base.element, outerHTML: 'x'.repeat(10_000) },
    });
    expect(r.success).toBe(false);
  });

  it('rejects a bad target and a bad uuid', () => {
    expect(PinpointRequestSchema.safeParse({ ...base, target: 'jira' }).success).toBe(false);
    expect(PinpointRequestSchema.safeParse({ ...base, id: 'nope' }).success).toBe(false);
  });

  it('validates Linear title length', () => {
    const r = PinpointRequestSchema.safeParse({
      ...base,
      target: 'linear',
      linear: { teamId: 't', title: 'x'.repeat(81) },
    });
    expect(r.success).toBe(false);
  });
});

describe('RequestStatusSchema', () => {
  it('accepts a status', () => {
    expect(
      RequestStatusSchema.parse({ id: 'a', state: 'done', updatedAt: new Date().toISOString() })
        .state,
    ).toBe('done');
  });
});

describe('DEV_EXTENSION_ID', () => {
  it('is derived from DEV_MANIFEST_KEY', async () => {
    const { DEV_EXTENSION_ID, DEV_MANIFEST_KEY } = await import('../src/index.js');
    const { createHash } = await import('node:crypto');
    const hex = createHash('sha256').update(Buffer.from(DEV_MANIFEST_KEY, 'base64')).digest('hex');
    const id = hex
      .slice(0, 32)
      .split('')
      .map((c) => String.fromCharCode(97 + parseInt(c, 16)))
      .join('');
    expect(id).toBe(DEV_EXTENSION_ID);
  });
});
