import type { CapturedElement, PinpointRequest } from '@pinpoint/shared';

export const PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export function element(overrides: Partial<CapturedElement> = {}): CapturedElement {
  return {
    url: 'http://localhost:3000/pricing',
    pathname: '/pricing',
    title: 'Pricing',
    selector: '#cta',
    outerHTML: '<a id="cta">Start</a>',
    text: 'Start',
    tag: 'a',
    id: 'cta',
    classes: [],
    dataAttributes: {},
    ancestry: [],
    rect: { x: 10, y: 10, width: 100, height: 30 },
    viewport: { width: 1280, height: 800, dpr: 2 },
    ...overrides,
  };
}

export function request(overrides: Partial<PinpointRequest> = {}): PinpointRequest {
  return {
    id: crypto.randomUUID(),
    target: 'claude',
    note: 'Make the CTA bigger',
    element: element({ screenshot: PNG }),
    createdAt: new Date().toISOString(),
    ...overrides,
  };
}
