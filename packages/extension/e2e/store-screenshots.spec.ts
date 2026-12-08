// Chrome Web Store listing images (1280×800 screenshots + the 440×280 promo tile) into
// /store. Not part of the normal suite: `pnpm store:screenshots` (sets PINPOINT_STORE_SHOTS).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { configure, expect, rightClickAndChoose, test, TOKEN } from './fixtures';

const OUT = path.resolve(import.meta.dirname, '../../../store');
const ICON = `data:image/png;base64,${readFileSync(path.resolve(import.meta.dirname, '../public/icon/128.png')).toString('base64')}`;

const DEMO = `<!doctype html><html><head><meta charset="utf-8"><title>Dashboard</title><style>
*{box-sizing:border-box}body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#111827;background:#f6f7fb;display:flex;height:100vh}
aside{width:220px;background:#111827;color:#cbd5e1;padding:20px 14px}aside b{display:block;color:#fff;font-size:16px;margin:0 8px 22px}
aside a{display:block;padding:8px 10px;border-radius:8px;color:inherit;text-decoration:none;margin-bottom:2px}aside a.on{background:#1f2937;color:#fff}
main{flex:1;padding:28px 36px;overflow:hidden}h1{font-size:24px;margin:0 0 4px}p.sub{color:#6b7280;margin:0 0 22px}
.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin-bottom:18px}.card{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:18px}
.k{color:#6b7280;font-size:12px;text-transform:uppercase;letter-spacing:.04em}.v{font-size:28px;font-weight:600;margin-top:4px}.d{color:#059669;font-size:12px}
.wide{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:20px;display:flex;align-items:center;gap:18px}
.wide h2{font-size:18px;margin:0 0 4px}.wide p{margin:0;color:#6b7280}.cta{margin-left:auto;background:#4f46e5;color:#fff;border:0;border-radius:8px;padding:10px 16px;font-weight:600;font-size:14px}
table{width:100%;border-collapse:collapse;background:#fff;border:1px solid #e5e7eb;border-radius:12px;margin-top:18px}td,th{padding:11px 16px;border-bottom:1px solid #f1f2f6;text-align:left}th{color:#6b7280;font-weight:500;font-size:12px}
</style></head><body><aside><b>Acme GTM</b><a class="on">Dashboard</a><a>Campaigns</a><a>Accounts</a><a>Intent</a><a>Settings</a></aside>
<main><h1>Dashboard</h1><p class="sub">Last 30 days</p><div class="grid">
<div class="card"><div class="k">Emails sent</div><div class="v">12,480</div><div class="d">+8.2%</div></div>
<div class="card"><div class="k">Replies</div><div class="v">642</div><div class="d">+3.1%</div></div>
<div class="card"><div class="k">Meetings booked</div><div class="v">57</div><div class="d">+12%</div></div></div>
<section class="wide"><div><h2>Your modules are not active yet</h2><p>Turn on Intent and Account Intelligence to start finding in-market buyers.</p></div><button class="cta upgrade-cta">Activate modules</button></section>
<table><tr><th>Campaign</th><th>Status</th><th>Reply rate</th></tr><tr><td>Q1 Outbound — Fintech</td><td>Running</td><td>6.1%</td></tr><tr><td>Webinar follow-up</td><td>Paused</td><td>4.4%</td></tr><tr><td>Expansion — Tier 1</td><td>Running</td><td>7.9%</td></tr></table>
</main></body></html>`;

const TILE = `<body style="margin:0;width:440px;height:280px;display:flex;align-items:center;gap:22px;padding:0 34px;box-sizing:border-box;background:linear-gradient(135deg,#5E6AD2,#D97757);font-family:-apple-system,BlinkMacSystemFont,sans-serif;color:#fff">
<img src="${ICON}" width="96" height="96" style="border-radius:24px;box-shadow:0 8px 32px rgba(0,0,0,.25)"><div><div style="font-size:34px;font-weight:600">Pinpoint</div>
<div style="font-size:16px;opacity:.95;margin-top:6px;line-height:1.35">Right-click any element →<br>send it to Claude Code or Linear</div></div></body>`;

test('store listing images', async ({
  page,
  context,
  sw,
  site,
  claude,
  linear: _l,
  extensionId,
}) => {
  test.skip(!process.env.PINPOINT_STORE_SHOTS, 'run with pnpm store:screenshots');
  test.setTimeout(90_000);
  await context.route(`${site.origin}/demo`, (r) =>
    r.fulfill({ contentType: 'text/html', body: DEMO }),
  );
  await configure(sw, {
    routes: [{ id: 'default', originPattern: '*', port: claude.port, token: TOKEN }],
    linearApiKey: 'lin_api_e2e',
    theme: 'light',
  });
  await page.goto(`${site.origin}/demo`);
  await rightClickAndChoose(page, sw, 'button.upgrade-cta', 'claude');
  await page
    .getByTestId('pp-note')
    .fill(
      'Make this button secondary (outline) — the primary action here should be "Talk to sales"',
    );
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${OUT}/screenshot-1-claude.png` });
  await page.getByTestId('pp-toggle-linear').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${OUT}/screenshot-2-linear.png` });
  await page.getByTestId('pp-toggle-claude').click();
  await page.keyboard.press('ControlOrMeta+Enter');
  await expect.poll(() => claude.events.length).toBe(1);
  await claude.client.callTool({
    name: 'reply',
    arguments: {
      request_id: claude.events[0]?.meta.request_id,
      state: 'done',
      message:
        'Changed the CTA in marketplace_builder/views/pages/dashboard.liquid to the outline style and added a primary "Talk to sales" button next to it.',
    },
  });
  await expect(page.getByTestId('pp-toast-message')).toBeVisible({ timeout: 5000 });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${OUT}/screenshot-3-reply.png` });

  const options = await context.newPage();
  await options.setViewportSize({ width: 1280, height: 800 });
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await options.waitForTimeout(800);
  await options.screenshot({ path: `${OUT}/screenshot-4-options.png` });

  const tile = await context.newPage();
  await tile.setViewportSize({ width: 440, height: 280 });
  await tile.setContent(TILE);
  await tile.screenshot({ path: `${OUT}/promo-tile-440x280.png` });
});
