import { describe, expect, it } from 'vitest';
import { isGeneratedClassName, stableClassNames } from '../src/index.js';

describe('isGeneratedClassName', () => {
  it.each([
    'css-1q2w3e',
    'sc-bdVaJa',
    'jsx-123456',
    'Button_root__x7f3a',
    '_3xk9a',
    'card-a1b2c3d4',
    'a1b2c3',
    'xY7kQ2pL9mZ',
    'svelte-1abc2de',
  ])('flags %s as generated', (name) => {
    expect(isGeneratedClassName(name)).toBe(true);
  });

  it.each([
    'pricing-card__cta',
    'btn',
    'btn-primary',
    'hero',
    'mt-4',
    'md:flex',
    'col-12',
    'h1',
    'PricingCard',
    'navigation',
    'pricing-card__price',
    'pricing-grid__inner',
    'site-header__logo',
    'hero__title',
    'btn-facade',
    '_hidden',
  ])('keeps %s', (name) => {
    expect(isGeneratedClassName(name)).toBe(false);
  });
});

describe('stableClassNames', () => {
  it('drops generated and state classes', () => {
    expect(stableClassNames(['card', 'is-active', 'css-abc123', 'open', 'card--big'])).toEqual([
      'card',
      'card--big',
    ]);
  });
});
