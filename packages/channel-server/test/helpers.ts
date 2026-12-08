import { DEV_EXTENSION_ID, type PinpointRequest } from '@pinpoint/shared';
import { randomUUID } from 'node:crypto';
import { deflateSync } from 'node:zlib';

export const EXT_ORIGIN = `chrome-extension://${DEV_EXTENSION_ID}`;
export const TOKEN = 'test-token-0123456789abcdef';

function crc32(buf: Buffer): number {
  let c = ~0;
  for (const byte of buf) {
    c ^= byte;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

/** A tiny valid 1×1 PNG as a data URL. */
export function pngDataUrl(): string {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return `data:image/png;base64,${png.toString('base64')}`;
}

export function makeRequest(overrides: Partial<PinpointRequest> = {}): PinpointRequest {
  return {
    id: randomUUID(),
    target: 'claude',
    note: 'Make the trial button say "Try it free"',
    createdAt: new Date().toISOString(),
    element: {
      url: 'http://localhost:3000/pricing?plan=pro',
      pathname: '/pricing',
      title: 'Pricing',
      selector: 'article.pricing-card > a.pricing-card__cta',
      outerHTML:
        '<a class="pricing-card__cta btn btn--primary" data-track="pricing-cta" href="/sign-up">Start free trial</a>',
      text: 'Start free trial',
      tag: 'a',
      classes: ['pricing-card__cta', 'btn', 'btn--primary'],
      dataAttributes: { 'data-track': 'pricing-cta' },
      ancestry: ['article.pricing-card', 'div.pricing-grid__inner', 'section#pricing.pricing-grid'],
      rect: { x: 10, y: 20, width: 120, height: 40 },
      viewport: { width: 1280, height: 800, dpr: 2 },
      screenshot: pngDataUrl(),
    },
    ...overrides,
  };
}
