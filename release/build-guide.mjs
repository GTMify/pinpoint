// Builds the setup guide (a self-contained HTML page) from release/guide.html.
//   node release/build-guide.mjs <out.html> [--public]
// Dev environments come from release/internal.json (git-ignored, so the public repo never
// contains them; see internal.example.json). --public leaves them out even if it exists.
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

const internalFile = new URL('release/internal.json', root);
const internal =
  !isPublic && existsSync(internalFile) ? JSON.parse(readFileSync(internalFile, 'utf8')) : null;
const envs = internal?.devEnvironments ?? [];
for (const e of envs) {
  if (!/^https:\/\/[^/]+\/?$/.test(e.url ?? '')) throw new Error(`internal.json: bad url ${e.url}`);
}

const enableSteps = `
        <ol>
          <li>Open the site in Chrome.</li>
          <li>Click the Pinpoint icon in the toolbar and choose <b>Enable on this site</b>.</li>
          <li>Chrome asks for permission for that site. Click <b>Allow</b>.</li>
        </ol>`;

const devSection = envs.length
  ? `<section class="card">
        <h2>GTMify dev environments</h2>
        <p>
          Pinpoint works on gtmify.io straight away. Each dev environment needs switching on once:
        </p>
        <table>
          <thead><tr><th style="width: 30%">Environment</th><th>Address</th></tr></thead>
          <tbody>
${envs.map((e) => `            <tr><td>${esc(e.name)}</td><td><a href="${esc(e.url)}">${esc(e.url.replace(/\/$/, ''))}</a></td></tr>`).join('\n')}
          </tbody>
        </table>
        <h3>To switch one on</h3>${enableSteps}
        <p class="muted">
          The same works on any other site whose address contains "gtmify", such as your own
          staging instance.
        </p>
      </section>`
  : `<section class="card">
        <h2>Dev and staging sites</h2>
        <p>
          Pinpoint works on gtmify.io straight away. Any other site whose address contains
          "gtmify" needs switching on once:
        </p>${enableSteps}
      </section>`;

const version = JSON.parse(read('packages/extension/package.json')).version;
const icon = `data:image/png;base64,${read('packages/extension/public/icon/128.png').toString('base64')}`;
const html = read('release/guide.html')
  .toString('utf8')
  .replace('{{ICON}}', icon)
  .replace('{{VERSION}}', esc(version))
  .replace('{{DEV_ENVIRONMENTS}}', devSection);
if (html.includes('{{')) throw new Error('unfilled placeholder in guide.html');
writeFileSync(out, html);
console.error(
  `${out}: ${envs.length ? `${envs.length} dev environment(s) listed` : 'public (no dev environments)'}`,
);
