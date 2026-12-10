import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import {
  test as base,
  chromium,
  type BrowserContext,
  type Page,
  type Worker,
} from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { cp, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { startSite } from './site';

const ROOT = path.resolve(import.meta.dirname, '..');
const EXTENSION = path.join(ROOT, '.output-e2e/chrome-mv3');
const SERVER_PKG = path.resolve(ROOT, '../channel-server');
const FIXTURE_PROJECT = path.join(SERVER_PKG, 'test/fixtures/pos-project');
export const TOKEN = 'e2e-token-0123456789abcdef';

export type ChannelEvent = { content: string; meta: Record<string, string> };
export type Channel = { port: number; client: Client; events: ChannelEvent[]; project: string };
export type LinearMock = {
  calls: { query: string; variables: Record<string, unknown> }[];
  uploads: string[];
};

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const a = s.address();
      const port = typeof a === 'object' && a ? a.port : 0;
      s.close(() => resolve(port));
    });
  });
}

type Fixtures = {
  context: BrowserContext;
  sw: Worker;
  extensionId: string;
  site: { origin: string };
  claude: Channel;
  linear: LinearMock;
  consoleErrors: string[];
  page: Page;
};

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: !process.env.HEADED,
      viewport: { width: 1280, height: 800 },
      args: [`--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
    });
    await use(context);
    await context.close();
  },

  sw: async ({ context }, use) => {
    let [sw] = context.serviceWorkers();
    sw ??= await context.waitForEvent('serviceworker');
    // Content script registration happens on install; wait for it.
    await expect
      .poll(() =>
        sw.evaluate(async () => (await chrome.scripting.getRegisteredContentScripts()).length),
      )
      .toBe(1);
    await use(sw);
  },

  extensionId: async ({ sw }, use) => {
    await use(new URL(sw.url()).host);
  },

  // eslint-disable-next-line no-empty-pattern
  site: async ({}, use) => {
    const site = await startSite();
    await use(site);
    await site.close();
  },

  // eslint-disable-next-line no-empty-pattern
  claude: async ({}, use) => {
    execFileSync(process.execPath, [path.join(SERVER_PKG, 'scripts/build.mjs')], {
      stdio: 'ignore',
    });
    const project = await mkdtemp(path.join(tmpdir(), 'pinpoint-e2e-'));
    const home = await mkdtemp(path.join(tmpdir(), 'pinpoint-e2e-home-'));
    await cp(FIXTURE_PROJECT, project, { recursive: true });
    const port = await freePort();
    const events: ChannelEvent[] = [];
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env)) if (v !== undefined) env[k] = v;
    const client = new Client({ name: 'claude-code-e2e', version: '0' });
    client.fallbackNotificationHandler = async (n) => {
      if (n.method === 'notifications/claude/channel') events.push(n.params as ChannelEvent);
    };
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [path.join(SERVER_PKG, 'dist/pinpoint-channel.mjs')],
        cwd: project,
        env: {
          ...env,
          PINPOINT_PORT: String(port),
          PINPOINT_TOKEN: TOKEN,
          PINPOINT_HOME: home,
          // Playwright isn't Claude Code started with the channel flag.
          PINPOINT_LISTEN: 'always',
        },
        stderr: 'ignore',
      }),
    );
    await use({ port, client, events, project });
    await client.close();
    await rm(project, { recursive: true, force: true });
    await rm(home, { recursive: true, force: true });
  },

  linear: async ({ context }, use) => {
    const mock: LinearMock = { calls: [], uploads: [] };
    await context.route('https://api.linear.app/graphql', async (route) => {
      const body = route.request().postDataJSON() as {
        query: string;
        variables: Record<string, unknown>;
      };
      mock.calls.push(body);
      const json = (data: unknown) =>
        route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ data }),
        });
      if (route.request().headers().authorization !== 'lin_api_e2e') {
        await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
      } else if (body.query.includes('viewer')) {
        await json({ viewer: { id: 'u1', name: 'E2E User' } });
      } else if (body.query.includes('PinpointCatalog')) {
        await json({
          teams: { nodes: [{ id: 'team-1', name: 'Web', key: 'WEB' }] },
          issueLabels: { nodes: [{ id: 'label-1', name: 'Bug', color: '#eb5757', team: null }] },
          projects: { nodes: [] },
        });
      } else if (body.query.includes('fileUpload')) {
        await json({
          fileUpload: {
            success: true,
            uploadFile: {
              uploadUrl: 'https://uploads.linear.app/signed-put',
              assetUrl: 'https://uploads.linear.app/asset/screenshot.png',
              headers: [{ key: 'x-goog-meta-test', value: '1' }],
            },
          },
        });
      } else if (body.query.includes('issueCreate')) {
        await json({
          issueCreate: {
            success: true,
            issue: {
              id: 'i1',
              identifier: 'WEB-101',
              url: 'https://linear.app/acme/issue/WEB-101',
            },
          },
        });
      } else {
        await route.fulfill({ status: 400, body: '{"errors":[{"message":"unknown"}]}' });
      }
    });
    await context.route('https://uploads.linear.app/**', async (route) => {
      mock.uploads.push(route.request().method());
      await route.fulfill({ status: 200, body: '' });
    });
    await use(mock);
  },

  consoleErrors: async ({ context }, use) => {
    const errors: string[] = [];
    context.on('page', (p) => {
      p.on('console', (m) => {
        if (m.type() === 'error') errors.push(m.text());
      });
      p.on('pageerror', (e) => errors.push(e.message));
    });
    await use(errors);
  },

  page: async ({ context, consoleErrors: _errors }, use) => {
    const page = await context.newPage();
    await use(page);
  },
});

export const expect = test.expect;

/** Store extension settings directly (what the options page would save). */
export async function configure(sw: Worker, settings: Record<string, unknown>): Promise<void> {
  await sw.evaluate(async (s) => {
    const current = ((await chrome.storage.local.get('settings')).settings ?? {}) as Record<
      string,
      unknown
    >;
    await chrome.storage.local.set({ settings: { ...current, ...s } });
  }, settings);
}

/** Simulate the native context menu: right-click the element, then "click" the menu item. */
export async function rightClickAndChoose(
  page: Page,
  sw: Worker,
  selector: string,
  target: 'linear' | 'claude',
): Promise<void> {
  await page.locator(selector).first().click({ button: 'right' });
  const url = page.url();
  await sw.evaluate(
    async ({ url, target }) => {
      const [tab] = await chrome.tabs.query({ url });
      const hook = (
        globalThis as unknown as {
          __pinpointTest: { openFromMenu: (id: number, f: number, t: string) => Promise<void> };
        }
      ).__pinpointTest;
      if (tab?.id !== undefined) await hook.openFromMenu(tab.id, 0, target);
    },
    { url, target },
  );
}
