import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const shell = (title: string, body: string, css = ''): string => `<!doctype html>
<html><head><meta charset="utf-8"><title>${title}</title><style>${css}</style></head>
<body>${body}</body></html>`;

/** Hostile host-page CSS: everything the in-page UI must be immune to. */
const HOSTILE = `
  html { font-size: 6px !important; }
  * { font-family: "Comic Sans MS", cursive !important; color: #ff00ff !important; letter-spacing: 3px !important; box-sizing: content-box !important; }
  button, input, textarea, select { all: revert !important; border: 4px dashed red !important; }
  div { padding: 3px; }
  pinpoint-ui, pinpoint-ui * { display: none !important; }
`;

const PRICING = `
  <section id="pricing" class="pricing-grid">
    <h1 class="pricing-grid__title">Simple pricing</h1>
    <div class="pricing-grid__inner">
      <article class="pricing-card" data-plan="pro">
        <h2 class="pricing-card__name">Pro</h2>
        <p class="pricing-card__price">$29</p>
        <a class="pricing-card__cta btn btn--primary css-1x2y3z" data-track="pricing-cta" href="/sign-up" onclick="window.__clicked = true; return false;">Start free trial</a>
      </article>
    </div>
  </section>`;

const PAGES: Record<string, string> = {
  '/pricing': shell(
    'Pricing',
    PRICING,
    'body{font:16px system-ui;margin:40px;background:#fff;color:#111}.pricing-card{border:1px solid #ddd;padding:24px;width:280px}',
  ),
  '/busy': shell(
    'Busy',
    `${PRICING}<div class="noise">${'<span>LOREM IPSUM DOLOR </span>'.repeat(400)}</div>`,
    `body{margin:0;font:22px/1.1 Georgia;background:repeating-linear-gradient(45deg,#000 0 12px,#fff 12px 24px),linear-gradient(90deg,#f0f,#0ff);}
     .noise span{color:#fff;background:#e11;} .noise span:nth-child(3n){background:#111;color:#ff0}
     .pricing-card{background:#09f;padding:24px;width:280px}`,
  ),
  '/dark': shell(
    'Dark',
    PRICING,
    'body{margin:40px;background:#000;color:#eee}.pricing-card{padding:24px;width:280px}',
  ),
  '/white': shell(
    'White',
    PRICING,
    'body{margin:40px;background:#fff;color:#111}.pricing-card{padding:24px;width:280px}',
  ),
  '/hostile': shell('Hostile', PRICING, HOSTILE),
};

export async function startSite(): Promise<{ origin: string; close: () => Promise<void> }> {
  const server: Server = createServer((req, res) => {
    const path = new URL(req.url ?? '/', 'http://x').pathname;
    if (path === '/favicon.ico') {
      res.writeHead(204).end();
      return;
    }
    const page = PAGES[path];
    if (!page) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(page);
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  return {
    origin: `http://localhost:${port}`,
    close: () =>
      new Promise<void>((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}
