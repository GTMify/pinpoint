import type { Page } from '@playwright/test';
import { configure, expect, rightClickAndChoose, test, TOKEN } from './fixtures';

const CTA = 'a.pricing-card__cta';

async function routeToChannel(sw: Parameters<typeof configure>[0], port: number) {
  await configure(sw, { routes: [{ id: 'default', originPattern: '*', port, token: TOKEN }] });
}

/** WCAG relative luminance contrast between two sRGB colours. */
function contrast(a: number[], b: number[]): number {
  const lum = (c: number[]) => {
    const [r, g, bl] = c.map((v) => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** Average colour of a thin strip of the panel's left padding (pure surface, no text). */
async function panelSurface(page: Page): Promise<number[]> {
  const box = await page.getByTestId('pp-panel').boundingBox();
  if (!box) throw new Error('no panel');
  const png = await page.screenshot({
    clip: { x: box.x + 4, y: box.y + box.height / 2 - 10, width: 4, height: 20 },
  });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = new OffscreenCanvas(img.width, img.height);
    const ctx = c.getContext('2d');
    if (!ctx) return [0, 0, 0];
    ctx.drawImage(img, 0, 0);
    const d = ctx.getImageData(0, 0, img.width, img.height).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4)
      for (let k = 0; k < 3; k++) sum[k] = (sum[k] ?? 0) + (d[i + k] ?? 0);
    const n = d.length / 4;
    return sum.map((v) => v / n);
  }, png.toString('base64'));
}

test.describe('Send to Claude', () => {
  test('right-click → popup → send → channel event → reply in toast and history', async ({
    page,
    sw,
    site,
    claude,
    extensionId,
    consoleErrors,
  }) => {
    await routeToChannel(sw, claude.port);
    await page.goto(`${site.origin}/pricing?plan=pro`);
    await rightClickAndChoose(page, sw, CTA, 'claude');

    const panel = page.getByTestId('pp-panel');
    await expect(panel).toBeVisible();
    await expect(page.getByRole('radio', { name: 'Claude' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByTestId('pp-note')).toBeFocused();
    await expect(page.getByTestId('pp-cutout')).toBeVisible();
    // Popup sits beside the element and on screen.
    const box = await panel.boundingBox();
    expect(
      box && box.x >= 0 && box.y >= 0 && box.x + box.width <= 1280 && box.y + box.height <= 800,
    ).toBe(true);

    // Element chip has a screenshot thumbnail and expands.
    await expect(page.getByTestId('pp-element-chip').locator('img')).toHaveAttribute(
      'src',
      /^data:image\/png;base64,/,
    );
    await page.getByTestId('pp-element-chip').click();
    await expect(page.getByTestId('pp-element-details')).toContainText('pricing-card__cta');

    await page.getByTestId('pp-note').fill('Change the label to "Try it free"');
    const sentAt = Date.now();
    await page.keyboard.press('ControlOrMeta+Enter');

    // Popup collapses into a toast.
    await expect(panel).toHaveCount(0);
    const toast = page.getByTestId('pp-toast');
    await expect(toast).toBeVisible();

    // Claude Code receives the event within a second, with the right source file.
    await expect.poll(() => claude.events.length, { timeout: 2000 }).toBe(1);
    expect(Date.now() - sentAt).toBeLessThan(1500);
    const event = claude.events[0];
    expect(event?.content).toContain('Requested change: Change the label to "Try it free"');
    expect(event?.content).toContain('Page: http://localhost:');
    expect(event?.content).toContain('page app/views/pages/pricing.liquid serves /pricing');
    const top3 = (event?.content ?? '').split('\n').filter((l) => /^\s+[1-3]\. /.test(l));
    expect(top3.some((l) => l.includes('app/views/partials/pricing/card.liquid'))).toBe(true);
    expect(event?.content).toMatch(/Screenshot: \.pinpoint\/screenshots\/[0-9a-f-]{36}\.png/);
    const requestId = event?.meta.request_id ?? '';

    await expect(toast).toHaveAttribute('data-state', /delivered|queued/);

    // Claude replies through the MCP tool → toast shows it via polling.
    const reply = await claude.client.callTool({
      name: 'reply',
      arguments: {
        request_id: requestId,
        state: 'done',
        message: 'Updated the CTA copy in app/views/partials/pricing/card.liquid',
      },
    });
    expect(reply.isError).toBeFalsy();
    await expect(page.getByTestId('pp-toast-message')).toContainText('pricing/card.liquid', {
      timeout: 5000,
    });
    await expect(toast).toHaveAttribute('data-state', 'done');

    // Toolbar popup history shows it too.
    const popup = await page.context().newPage();
    await popup.goto(`chrome-extension://${extensionId}/popup.html`);
    const item = popup.getByTestId('pp-history-item').first();
    await expect(item).toContainText('Try it free');
    await expect(item).toContainText('Done');
    await item.click();
    await expect(popup.getByText('Updated the CTA copy')).toBeVisible();
    await expect(popup.getByTestId('pp-connections')).toContainText('pinpoint-e2e-');
    await popup.close();

    // The host page never saw our clicks or keystrokes.
    expect(
      await page.evaluate(() => (window as unknown as { __clicked?: boolean }).__clicked),
    ).toBeUndefined();
    expect(consoleErrors).toEqual([]);
  });

  test('unreachable channel server → failed toast with Retry, then retry works', async ({
    page,
    sw,
    site,
    claude,
  }) => {
    await routeToChannel(sw, claude.port + 1); // nothing listens here
    await page.goto(`${site.origin}/pricing`);
    await rightClickAndChoose(page, sw, CTA, 'claude');
    await page.getByTestId('pp-note').fill('Retry me');
    await page.getByTestId('pp-send').click();
    const toast = page.getByTestId('pp-toast');
    await expect(toast).toHaveAttribute('data-state', 'error');
    await expect(toast).toContainText('No Pinpoint channel server');

    await routeToChannel(sw, claude.port);
    await toast.getByRole('button', { name: 'Retry' }).click();
    await expect.poll(() => claude.events.length).toBe(1);
    await expect(toast).toHaveAttribute('data-state', /queued|delivered/);
  });
});

test.describe('Send to Linear', () => {
  test('creates an issue with screenshot, selector and URL in under 3 seconds', async ({
    page,
    sw,
    site,
    claude,
    linear,
    consoleErrors,
    extensionId,
  }) => {
    await routeToChannel(sw, claude.port);
    await configure(sw, { linearApiKey: 'lin_api_e2e' });
    await page.goto(`${site.origin}/pricing`);
    await rightClickAndChoose(page, sw, CTA, 'linear');

    await expect(page.getByRole('radio', { name: 'Linear' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(page.getByTestId('pp-team')).toHaveValue('team-1');
    await page.getByTestId('pp-note').fill('CTA is hard to read on mobile\nNeeds more contrast');
    await expect(page.getByTestId('pp-title')).toHaveValue('CTA is hard to read on mobile');
    await page.getByTestId('pp-priority').selectOption('2');
    // The selection outline follows the accent of the chosen target.
    const outline = await page
      .getByTestId('pp-cutout')
      .evaluate((el) => getComputedStyle(el).outlineColor);
    expect(outline).toBe('rgb(94, 106, 210)');

    const t0 = Date.now();
    await page.getByTestId('pp-send').click();
    await expect(page.getByTestId('pp-toast-title')).toHaveText('Created WEB-101');
    expect(Date.now() - t0).toBeLessThan(3000);
    await expect(page.getByTestId('pp-toast-issue')).toHaveAttribute(
      'href',
      'https://linear.app/acme/issue/WEB-101',
    );

    expect(linear.uploads).toEqual(['PUT']);
    const create = linear.calls.find((c) => c.query.includes('issueCreate'));
    const input = (create?.variables as { input: Record<string, unknown> }).input;
    expect(input).toMatchObject({
      teamId: 'team-1',
      title: 'CTA is hard to read on mobile',
      priority: 2,
    });
    const description = String(input.description);
    expect(description).toContain('![screenshot](https://uploads.linear.app/asset/screenshot.png)');
    expect(description).toMatch(/\*\*Page:\*\* http:\/\/localhost:\d+\/pricing/);
    expect(description).toContain('**Element:** `');
    expect(description).toContain('**Likely file:** `app/views/partials/pricing/card.liquid`');
    expect(description).toContain('<details><summary>Captured HTML</summary>');
    expect(description).not.toContain('onclick');
    expect(consoleErrors).toEqual([]);

    // Options page opened in a tab can read the cached Linear catalog.
    const options = await page.context().newPage();
    await options.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(options.getByText('Bug', { exact: true })).toBeVisible();
    await expect(options.getByRole('option', { name: 'Web' })).toHaveCount(1);
    await options.close();
  });

  test('bad API key → popup explains and links to options', async ({
    page,
    sw,
    site,
    linear: _linear,
  }) => {
    await configure(sw, { linearApiKey: 'lin_api_wrong' });
    await page.goto(`${site.origin}/pricing`);
    await rightClickAndChoose(page, sw, CTA, 'linear');
    await page.getByTestId('pp-note').fill('Anything');
    const error = page.getByTestId('pp-linear-error');
    await expect(error).toContainText('Linear rejected the API key');
    await expect(error.getByRole('button', { name: 'Open options' })).toBeVisible();
    await expect(page.getByTestId('pp-send')).toBeDisabled();
  });
});

test.describe('UI quality', () => {
  test('pick mode: hover highlights, click selects, Esc exits', async ({ page, sw, site }) => {
    await page.goto(`${site.origin}/pricing`);
    await sw.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      const hook = (
        globalThis as unknown as { __pinpointTest: { startPick: (t: unknown) => Promise<void> } }
      ).__pinpointTest;
      await hook.startPick(tab);
    }, page.url());
    await page.locator('.pricing-card__price').hover();
    await expect(page.getByTestId('pp-pick-box')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pp-pick-box')).toHaveCount(0);

    await sw.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      const hook = (
        globalThis as unknown as { __pinpointTest: { startPick: (t: unknown) => Promise<void> } }
      ).__pinpointTest;
      await hook.startPick(tab);
    }, page.url());
    await page.locator('.pricing-card__price').hover();
    await page.locator('.pricing-card__price').click();
    await expect(page.getByTestId('pp-panel')).toBeVisible();
    await expect(page.getByTestId('pp-element-chip')).toContainText('p.pricing-card__price');
  });

  test('change element: re-pick keeps the note; Esc keeps the current element', async ({
    page,
    sw,
    site,
  }) => {
    await page.goto(`${site.origin}/pricing`);
    await sw.evaluate(async (url) => {
      const [tab] = await chrome.tabs.query({ url });
      const hook = (
        globalThis as unknown as { __pinpointTest: { startPick: (t: unknown) => Promise<void> } }
      ).__pinpointTest;
      await hook.startPick(tab);
    }, page.url());
    await page.locator('.pricing-card__price').hover();
    await page.locator('.pricing-card__price').click();
    const chip = page.getByTestId('pp-element-chip');
    await expect(chip).toContainText('p.pricing-card__price');
    await page.getByTestId('pp-note').fill('Make this bigger');

    // Change → starts on the current element; ↑ selects its parent.
    await page.getByTestId('pp-change-element').click();
    await expect(page.getByTestId('pp-panel')).toBeHidden();
    await expect(page.getByTestId('pp-pick-box')).toBeVisible();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('pp-panel')).toBeVisible();
    await expect(chip).not.toContainText('pricing-card__price');
    await expect(page.getByTestId('pp-note')).toHaveValue('Make this bigger');
    await expect(page.getByTestId('pp-note')).toBeFocused();
    const parentLabel = await chip.textContent();

    // Change → Esc returns to the panel with the element unchanged.
    await page.getByTestId('pp-change-element').click();
    await expect(page.getByTestId('pp-panel')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pp-panel')).toBeVisible();
    await expect(chip).toHaveText(parentLabel ?? '');
    await expect(page.getByTestId('pp-note')).toHaveValue('Make this bigger');
  });

  test('keyboard: focus is trapped, Esc cancels and restores the page', async ({
    page,
    sw,
    site,
  }) => {
    await page.goto(`${site.origin}/pricing`);
    await rightClickAndChoose(page, sw, CTA, 'claude');
    await expect(page.getByTestId('pp-note')).toBeFocused();
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(
        () => document.activeElement?.tagName.toLowerCase() === 'pinpoint-ui',
      );
      expect(inside).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('pp-panel')).toHaveCount(0);
    await expect(page.getByTestId('pp-backdrop')).toHaveCount(0);
  });

  test('host page CSS does not leak in', async ({ page, sw, site }) => {
    await page.goto(`${site.origin}/hostile`);
    await rightClickAndChoose(page, sw, CTA, 'claude');
    const note = page.getByTestId('pp-note');
    await expect(note).toBeVisible();
    const style = await note.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        fontSize: cs.fontSize,
        family: cs.fontFamily,
        color: cs.color,
        letterSpacing: cs.letterSpacing,
        border: cs.borderTopStyle,
      };
    });
    expect(style.fontSize).toBe('13px');
    expect(style.family).not.toContain('Comic');
    expect(style.color).not.toBe('rgb(255, 0, 255)');
    expect(style.letterSpacing).toBe('normal');
    expect(style.border).toBe('solid');
    const sendFont = await page
      .getByTestId('pp-send')
      .evaluate((el) => getComputedStyle(el).fontWeight);
    expect(sendFont).toBe('500');
  });

  test('our UI does not leak out: page layout and styles unchanged', async ({ page, sw, site }) => {
    await page.goto(`${site.origin}/pricing`);
    const before = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight,
      font: getComputedStyle(document.body).fontFamily,
      sheets: document.styleSheets.length,
    }));
    await rightClickAndChoose(page, sw, CTA, 'claude');
    await expect(page.getByTestId('pp-panel')).toBeVisible();
    const after = await page.evaluate(() => ({
      h: document.documentElement.scrollHeight,
      font: getComputedStyle(document.body).fontFamily,
      sheets: document.styleSheets.length,
      ctaStyle: getComputedStyle(document.querySelector('.pricing-card__cta') as Element).color,
    }));
    expect(after.h).toBe(before.h);
    expect(after.font).toBe(before.font);
    // Only WXT's @property document sheet may be added (Tailwind custom-property registrations).
    expect(after.sheets - before.sheets).toBeLessThanOrEqual(1);
  });

  for (const [theme, pagePath] of [
    ['light', '/dark'],
    ['light', '/busy'],
    ['dark', '/white'],
    ['dark', '/busy'],
  ] as const) {
    test(`AA contrast: ${theme} theme over ${pagePath}`, async ({ page, sw, site }) => {
      await configure(sw, { theme });
      await page.goto(`${site.origin}${pagePath}`);
      await rightClickAndChoose(page, sw, CTA, 'claude');
      await expect(page.getByTestId('pp-panel')).toBeVisible();
      await page.waitForTimeout(400); // let the entrance animation settle
      const surface = await panelSurface(page);
      const muted = theme === 'light' ? [0x34, 0x34, 0x3a] : [0xd4, 0xd4, 0xd8];
      const text = theme === 'light' ? [0x0a, 0x0a, 0x0c] : [0xf7, 0xf7, 0xf8];
      expect(contrast(muted, surface)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(text, surface)).toBeGreaterThanOrEqual(4.5);
    });
  }

  test('reduced motion uses opacity fades only', async ({ page, sw, site }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`${site.origin}/pricing`);
    await rightClickAndChoose(page, sw, CTA, 'claude');
    const anim = await page
      .getByTestId('pp-panel')
      .evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe('pp-fade-in');
  });

  test('menus and content script only on enabled origins', async ({ page, sw, site }) => {
    await page.goto(`${site.origin.replace('localhost', '127.0.0.1')}/pricing`);
    const registered = await sw.evaluate(
      async () => (await chrome.scripting.getRegisteredContentScripts())[0]?.matches,
    );
    expect([...(registered ?? [])].sort()).toEqual(['http://127.0.0.1/*', 'http://localhost/*']);
    await configure(sw, { enabledOrigins: ['http://localhost/*'] });
    await expect
      .poll(() =>
        sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts())[0]?.matches),
      )
      .toEqual(['http://localhost/*']);
  });

  test('setup guide page: opens from options, copies commands, connects with a pasted token', async ({
    page,
    sw,
    claude,
    extensionId,
  }) => {
    await configure(sw, {
      routes: [{ id: 'default', originPattern: '*', port: claude.port, token: '' }],
    });
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    const [guide] = await Promise.all([
      page.context().waitForEvent('page'),
      page.getByTestId('pp-guide-link').click(),
    ]);
    const errors: string[] = [];
    guide.on('console', (m) => {
      if (m.type() === 'error') errors.push(m.text());
    });
    await guide.waitForLoadState();
    expect(guide.url()).toBe(`chrome-extension://${extensionId}/guide.html`);
    await expect(guide.getByRole('heading', { name: 'Pinpoint setup' })).toBeVisible();
    await expect(guide.getByRole('button', { name: /^Copy: \/plugin install/ })).toBeVisible();
    await expect(guide.getByText('No token yet')).toBeVisible();
    await expect(guide.getByText('No sites yet')).toBeHidden(); // e2e build presets localhost

    await guide.getByTestId('pp-guide-token').fill(TOKEN);
    await guide.getByRole('button', { name: 'Save' }).click();
    await expect(guide.getByText(/^Connected to /)).toBeVisible();
    expect(errors).toEqual([]);
    await guide.close();
  });

  test('options: All websites runs Pinpoint everywhere and switches back off', async ({
    page,
    sw,
    extensionId,
  }) => {
    const matches = () =>
      sw.evaluate(async () =>
        [...((await chrome.scripting.getRegisteredContentScripts())[0]?.matches ?? [])].sort(),
      );
    const before = await matches();
    await page.goto(`chrome-extension://${extensionId}/options.html`);
    await expect(
      page.getByTestId('pp-made-by').getByRole('link', { name: 'GTMify' }),
    ).toHaveAttribute('href', 'https://gtmify.io');
    const toggle = page.getByTestId('pp-all-sites');
    await expect(toggle).not.toBeChecked();
    // Controlled: it flips once Chrome grants and settings save, so click and wait.
    await toggle.click();
    await expect(toggle).toBeChecked();
    await expect.poll(matches).toEqual([...before, 'http://*/*', 'https://*/*'].sort());
    await expect(page.getByRole('button', { name: 'Remove https://*/*' })).toHaveCount(0);

    await toggle.click();
    await expect(toggle).not.toBeChecked();
    await expect.poll(matches).toEqual(before);
    await expect(page.getByText('Pinpoint now runs only on the sites listed below.')).toBeVisible();
    // Our own hosts are never revoked along with it.
    expect(
      await sw.evaluate(() =>
        chrome.permissions.contains({
          origins: ['https://api.linear.app/*', 'http://127.0.0.1/*'],
        }),
      ),
    ).toBe(true);
  });
});
