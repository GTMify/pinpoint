import tailwindcss from '@tailwindcss/vite';
import { DEFAULT_ENABLED_ORIGINS, DEV_MANIFEST_KEY } from '@pinpoint/shared';
import { defineConfig } from 'wxt';

/**
 * E2E builds (WXT_PINPOINT_E2E=1) go to a separate folder and add <all_urls>: Playwright
 * can't click native context menus, so the activeTab grant that captureVisibleTab needs
 * never happens. Production builds never include it. They also run against a local site.
 */
const e2e = process.env.WXT_PINPOINT_E2E === '1';

/**
 * Chrome Web Store uploads (WXT_PINPOINT_STORE=1, `pnpm zip`) can't carry a manifest
 * `key`: the store assigns the ID. Every other build pins DEV_MANIFEST_KEY, the store
 * item's public key, so unpacked installs get the same ID as the store install.
 */
const store = process.env.WXT_PINPOINT_STORE === '1';

/**
 * Origins the extension runs on out of the box (the rest are optional, granted from the
 * toolbar popup or options). None by default; WXT_PINPOINT_ORIGINS presets some.
 */
const defaultOrigins = (
  process.env.WXT_PINPOINT_ORIGINS ??
  (e2e ? 'http://localhost/*,http://127.0.0.1/*' : DEFAULT_ENABLED_ORIGINS.join(','))
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

export default defineConfig({
  srcDir: 'src',
  // `pnpm zip:store` → upload to the Chrome Web Store; `pnpm zip` → unpacked build for
  // teammates to load by hand until the listing is live (keeps the pinned ID).
  zip: {
    name: 'pinpoint',
    artifactTemplate: store
      ? '{{name}}-{{version}}-chrome-web-store.zip'
      : '{{name}}-{{version}}-unpacked.zip',
  },
  outDir: e2e ? '.output-e2e' : '.output',
  modules: ['@wxt-dev/module-react'],
  vite: () => ({
    plugins: [tailwindcss()],
    // The install-time origins, so settings default to exactly what the manifest grants.
    define: {
      __PINPOINT_DEFAULT_ORIGINS__: JSON.stringify(defaultOrigins),
      // Open the setup guide on first install (not in e2e runs, where it'd be a stray tab).
      __PINPOINT_GUIDE_ON_INSTALL__: JSON.stringify(!e2e),
    },
  }),
  manifest: {
    name: 'Pinpoint',
    description:
      'Right-click any element → send it to Linear or to your running Claude Code session.',
    // Public key only: pins the unpacked extension ID so the channel server's CORS allow-list matches.
    ...(store ? {} : { key: DEV_MANIFEST_KEY }),
    permissions: ['contextMenus', 'storage', 'scripting', 'activeTab', 'unlimitedStorage'],
    host_permissions: [
      ...new Set([
        ...defaultOrigins,
        'https://api.linear.app/*',
        // Linear's signed upload URLs (fileUpload → PUT) live on this host.
        'https://uploads.linear.app/*',
        'http://127.0.0.1/*',
        ...(e2e ? ['<all_urls>'] : []),
      ]),
    ],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    commands: {
      'pick-element': {
        suggested_key: { default: 'Alt+Shift+P' },
        description: 'Pick an element to send to Linear or Claude',
      },
    },
    action: { default_title: 'Pinpoint' },
  },
  webExt: {
    disabled: true,
  },
});
