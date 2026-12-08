import { beforeEach, describe, expect, it } from 'vitest';
import { ancestry, captureElement, dataAttributes, summarize } from '../src/capture/element';
import { sanitizeClone, sanitizedOuterHTML, truncate } from '../src/capture/sanitize';
import {
  buildSelector,
  fallbackSelector,
  isStableDataAttr,
  isStableId,
  shortSelector,
} from '../src/capture/selector';

const $ = (sel: string): Element => {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`missing ${sel}`);
  return el;
};

describe('selector', () => {
  beforeEach(() => {
    document.body.innerHTML = `
      <main>
        <section id="pricing" class="pricing-grid css-1x2y3z">
          <article class="pricing-card sc-bdVaJa" data-plan="pro">
            <a class="pricing-card__cta btn css-9f8e7d" href="/a">Start</a>
          </article>
          <article class="pricing-card sc-bdVaJa" data-plan="team">
            <a class="pricing-card__cta btn css-9f8e7d" href="/b">Start</a>
          </article>
        </section>
        <div class="Button_root__x7f3a"><span class="jsx-123456">deep</span></div>
        <ul><li>a</li><li>b</li><li><button data-testid="save-btn" class="is-active">Save</button></li></ul>
        <div id="1234">numeric id</div>
      </main>`;
  });

  it('prefers a unique id', () => {
    expect(buildSelector($('#pricing'))).toBe('#pricing');
  });

  it('uses data-* attributes before classes, and never generated classes', () => {
    const cta = document.querySelectorAll('a.pricing-card__cta')[1];
    if (!cta) throw new Error('missing');
    const sel = buildSelector(cta);
    expect(document.querySelector(sel)).toBe(cta);
    expect(sel).toContain('[data-plan="team"]');
    expect(sel).not.toMatch(/css-|sc-/);
  });

  it('uses data-testid hooks', () => {
    const sel = buildSelector($('button'));
    expect(sel).toBe('[data-testid="save-btn"]');
  });

  it('falls back to structural selectors when only generated classes exist', () => {
    const span = $('span');
    const sel = buildSelector(span);
    expect(document.querySelector(sel)).toBe(span);
    expect(sel).not.toMatch(/jsx-|Button_root__/);
  });

  it('rejects unstable ids and attributes', () => {
    expect(isStableId('1234')).toBe(false);
    expect(isStableId(':r1:')).toBe(false);
    expect(isStableId('pricing')).toBe(true);
    expect(isStableDataAttr('data-v-7ba5bd90', '')).toBe(false);
    expect(isStableDataAttr('data-state', 'open')).toBe(false);
    expect(isStableDataAttr('data-plan', 'pro')).toBe(true);
  });

  it('builds nth-of-type fallbacks anchored on the nearest stable id', () => {
    const second = document.querySelectorAll('article')[1];
    if (!second) throw new Error('missing');
    expect(fallbackSelector(second)).toBe('#pricing > article:nth-of-type(2)');
  });

  it('short selector for the chip', () => {
    expect(shortSelector($('#pricing'))).toBe('section#pricing');
    expect(shortSelector($('a'))).toBe('a.pricing-card__cta');
    expect(shortSelector($('span'))).toBe('span');
  });
});

describe('sanitiser', () => {
  it('strips scripts, styles, inline handlers, javascript: URLs and secret values', () => {
    document.body.innerHTML = `
      <form id="f" onsubmit="steal()">
        <script>alert(1)</script><style>.x{}</style>
        <input type="password" name="pw" value="hunter2">
        <input type="hidden" name="authenticity_token" value="tok">
        <input type="text" name="q" value="visible">
        <a href="javascript:alert(1)" onclick="x()" onmouseover="y()">link</a>
        <img src="data:image/png;base64,${'A'.repeat(200)}">
        <div data-pinpoint-selected="1" style="color:red">ok</div>
      </form>`;
    const html = sanitizedOuterHTML($('#f'));
    expect(html).not.toMatch(
      /<script|<style|onsubmit|onclick|onmouseover|hunter2|tok"|javascript:|data-pinpoint/,
    );
    expect(html).toContain('value="visible"');
    expect(html).toContain('href="#"');
    expect(html).toContain('style="color:red"');
    expect(html).toMatch(/src="data:image\/png;base64,A+…"/);
  });

  it('does not mutate the live DOM', () => {
    document.body.innerHTML = '<div id="x" onclick="a()"><script>1</script></div>';
    sanitizeClone($('#x'));
    expect($('#x').getAttribute('onclick')).toBe('a()');
    expect($('#x script')).toBeTruthy();
  });

  it('truncates to 4 KB', () => {
    document.body.innerHTML = `<div id="big">${'<p class="x">hello world</p>'.repeat(500)}</div>`;
    const html = sanitizedOuterHTML($('#big'));
    expect(html.length).toBeLessThanOrEqual(4096);
    expect(html.endsWith('<!-- truncated -->')).toBe(true);
  });

  it('truncate never splits surrogate pairs', () => {
    expect(truncate('ab😀cd', 4, '…')).toBe('ab…');
  });
});

describe('captureElement', () => {
  it('collects details, ancestry and data attributes', () => {
    document.title = 'Pricing';
    document.body.innerHTML = `
      <section id="pricing" class="pricing-grid"><div class="inner css-abc123"><article class="card">
        <a id="cta" class="btn css-9f8e7d" data-track="cta" data-pinpoint-x="1">  Start   free trial </a>
      </article></div></section>`;
    const el = $('#cta');
    const c = captureElement(el);
    expect(c).toMatchObject({
      title: 'Pricing',
      selector: '#cta',
      tag: 'a',
      id: 'cta',
      classes: ['btn', 'css-9f8e7d'],
      dataAttributes: { 'data-track': 'cta' },
      ancestry: ['article.card', 'div.inner', 'section#pricing.pricing-grid'],
    });
    expect(c.text).toBe('Start free trial');
    expect(c.viewport.dpr).toBeGreaterThan(0);
    expect(summarize($('section'))).toBe('section#pricing.pricing-grid');
    expect(ancestry(el, 1)).toEqual(['article.card']);
    expect(dataAttributes(el)).toEqual({ 'data-track': 'cta' });
  });
});
