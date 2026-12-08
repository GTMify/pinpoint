import { browser } from 'wxt/browser';
import { isValidMatchPattern } from '../lib/origins';
import type { Settings } from '../lib/settings';

export const MENU_LINEAR = 'pinpoint-send-linear';
export const MENU_CLAUDE = 'pinpoint-send-claude';
const SCRIPT_ID = 'pinpoint-content';
const CONTENT_JS = '/content-scripts/content.js';

/** Enabled origins we actually hold host permission for. */
export async function grantedOrigins(settings: Settings): Promise<string[]> {
  const valid = settings.enabledOrigins.filter(isValidMatchPattern);
  const out: string[] = [];
  for (const origin of valid) {
    try {
      if (await browser.permissions.contains({ origins: [origin] })) out.push(origin);
    } catch {
      // invalid pattern for the permissions API
    }
  }
  return out;
}

/** Context menu items, shown only on enabled origins (documentUrlPatterns). */
export async function syncMenus(origins: string[]): Promise<void> {
  await browser.contextMenus.removeAll();
  if (origins.length === 0) return;
  const common = { contexts: ['all'] as ['all'], documentUrlPatterns: origins };
  browser.contextMenus.create({ id: MENU_CLAUDE, title: 'Send to Claude', ...common });
  browser.contextMenus.create({ id: MENU_LINEAR, title: 'Send to Linear', ...common });
}

/** Register the content script for enabled origins only (runtime registration). */
export async function syncContentScripts(origins: string[]): Promise<void> {
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [SCRIPT_ID] });
  if (existing.length > 0) await browser.scripting.unregisterContentScripts({ ids: [SCRIPT_ID] });
  if (origins.length === 0) return;
  await browser.scripting.registerContentScripts([
    {
      id: SCRIPT_ID,
      js: [CONTENT_JS],
      matches: origins,
      runAt: 'document_idle',
      allFrames: false,
      persistAcrossSessions: true,
    },
  ]);
}

/** Inject the content script into an already-open tab (e.g. opened before the extension loaded). */
export async function ensureInjected(tabId: number): Promise<boolean> {
  try {
    const pong: unknown = await browser.tabs.sendMessage(tabId, { type: 'ping' });
    if (pong === 'pong') return true;
  } catch {
    // not injected yet
  }
  try {
    await browser.scripting.executeScript({ target: { tabId }, files: [CONTENT_JS] });
    return true;
  } catch {
    return false;
  }
}

export async function syncAll(settings: Settings): Promise<string[]> {
  const origins = await grantedOrigins(settings);
  await Promise.all([syncMenus(origins), syncContentScripts(origins)]);
  return origins;
}
