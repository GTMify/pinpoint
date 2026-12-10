// Builds the downloadable setup guide (a self-contained HTML page) from release/guide.html.
//   node release/build-guide.mjs <out.html> [--public]
// An optional list of your team's sites comes from release/internal.json (git-ignored, so
// the public repo never contains it; see internal.example.json). --public leaves it out.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const root = new URL('..', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root));
const out = process.argv[2];
const isPublic = process.argv.includes('--public');
if (!out) throw new Error('usage: build-guide.mjs <out.html> [--public]');

const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );

const enableSteps = `
        <ol>
          <li>Open the site in Chrome. Production, staging and <code>localhost</code> all work.</li>
          <li>Click the Pinpoint icon in the toolbar and choose <b>Enable on this site</b>.</li>
          <li>Chrome asks for permission for that site. Click <b>Allow</b>.</li>
        </ol>`;

function sitesSection(sites) {
  for (const e of sites) {
    if (!/^https:\/\/[^/]+\/?$/.test(e.url ?? '')) throw new Error(`bad team site url ${e.url}`);
  }
  const team = sites.length
    ? `
        <h3>Your team's sites</h3>
        <table>
          <thead><tr><th style="width: 30%">Site</th><th>Address</th></tr></thead>
          <tbody>
${sites.map((e) => `            <tr><td>${esc(e.name)}</td><td><a href="${esc(e.url)}">${esc(e.url.replace(/\/$/, ''))}</a></td></tr>`).join('\n')}
          </tbody>
        </table>`
    : '';
  return `<section class="card">
        <h2><span class="num">5</span>Switch Pinpoint on for your site</h2>
        <p>Pinpoint starts switched off everywhere. Switch it on once for each site you work on:</p>${enableSteps}
        <p class="muted">
          To have Pinpoint on every site, click <b>or on all websites</b> instead.
        </p>${team}
      </section>`;
}

const internalFile = new URL('release/internal.json', root);
const internal =
  !isPublic && existsSync(internalFile) ? JSON.parse(readFileSync(internalFile, 'utf8')) : null;
// `devEnvironments` is the older name for `sites`.
const sites = internal?.sites ?? internal?.devEnvironments ?? [];

const version = JSON.parse(read('packages/extension/package.json')).version;
const icon = `data:image/png;base64,${read('packages/extension/public/icon/128.png').toString('base64')}`;
const html = read('release/guide.html')
  .toString('utf8')
  .replace('{{ICON}}', icon)
  .replace('{{VERSION}}', esc(version))
  .replace('{{DEV_ENVIRONMENTS}}', sitesSection(sites));
if (html.includes('{{')) throw new Error('unfilled placeholder in guide.html');
writeFileSync(out, html);
console.error(
  `${out}: ${sites.length ? `${sites.length} team site(s) listed` : 'public (no team sites)'}`,
);
