// Renders icon-src/*.svg to public/icon/<size>.png (the manifest icons) with headless
// Chromium. 16px uses the simplified icon-16.svg; everything else uses icon.svg.
// Run: pnpm --filter @pinpoint/extension icons
import { chromium } from '@playwright/test';
import { readFile } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
const big = await readFile(new URL('icon-src/icon.svg', root), 'utf8');
const small = await readFile(new URL('icon-src/icon-16.svg', root), 'utf8');

const browser = await chromium.launch();
const page = await browser.newPage();
for (const size of [16, 32, 48, 96, 128]) {
  const svg = (size <= 16 ? small : big).replace('<svg ', `<svg width="${size}" height="${size}" `);
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<body style="margin:0">${svg}</body>`);
  await page.screenshot({
    path: new URL(`public/icon/${size}.png`, root).pathname,
    omitBackground: true,
  });
}
await browser.close();
