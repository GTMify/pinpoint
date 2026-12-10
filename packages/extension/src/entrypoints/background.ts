import type { Target } from '@pinpoint/shared';
import { browser, type Browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import { BgMessageSchema, type BgMessage } from '../lib/messages';
import { urlMatchesPattern } from '../lib/origins';
import { getSettings, onSettingsChanged, updateSettings } from '../lib/settings';
import { adoptGrantedOrigins } from '../lib/site-access';
import { clearCatalog, getCatalog } from '../background/catalog';
import {
  ensureInjected,
  grantedOrigins,
  MENU_CLAUDE,
  MENU_LINEAR,
  syncAll,
} from '../background/registration';
import { captureElementScreenshot } from '../background/screenshot';
import { popupContext, refreshStatus, retry, submit } from '../background/submit';
import { guideUrl } from '../lib/guide';

async function isEnabledUrl(url: string | undefined): Promise<boolean> {
  if (!url) return false;
  const origins = await grantedOrigins(await getSettings());
  return origins.some((o) => urlMatchesPattern(url, o));
}

/** Context menu → tell the content script which target; fall back to pick mode if it missed the click. */
async function openFromMenu(
  tabId: number,
  frameId: number | undefined,
  target: Target,
): Promise<void> {
  try {
    const ok: unknown = await browser.tabs.sendMessage(
      tabId,
      { type: 'open', target },
      { frameId: frameId ?? 0 },
    );
    if (ok === true) return;
  } catch {
    // content script not present in this tab yet
  }
  if (await ensureInjected(tabId)) {
    await browser.tabs.sendMessage(tabId, { type: 'pick', target }).catch(() => undefined);
  }
}

async function startPick(tab: Browser.tabs.Tab | undefined): Promise<void> {
  if (tab?.id === undefined || !(await isEnabledUrl(tab.url))) return;
  if (await ensureInjected(tab.id))
    await browser.tabs.sendMessage(tab.id, { type: 'pick' }).catch(() => undefined);
}

async function handle(msg: BgMessage, sender: Browser.runtime.MessageSender): Promise<unknown> {
  switch (msg.type) {
    case 'capture-screenshot': {
      const windowId = sender.tab?.windowId;
      if (windowId === undefined) return { dataUrl: null, partial: false, error: 'No tab' };
      return captureElementScreenshot(windowId, msg.rect, msg.viewport);
    }
    case 'get-context':
      return popupContext(msg.url);
    case 'linear-catalog': {
      const { linearApiKey } = await getSettings();
      if (!linearApiKey) return { error: 'No Linear API key configured.' };
      return getCatalog(linearApiKey, { force: msg.force }).catch((err: unknown) => ({
        error: err instanceof Error ? err.message : 'Could not load Linear data',
      }));
    }
    case 'submit':
      return submit(msg.request, msg.port);
    case 'retry':
      return retry(msg.id);
    case 'get-status':
      return refreshStatus(msg.id);
    case 'open-options':
      await browser.runtime.openOptionsPage();
      return null;
    case 'open-url':
      if (/^https:\/\/linear\.app\//.test(msg.url)) await browser.tabs.create({ url: msg.url });
      return null;
  }
}

declare const __PINPOINT_GUIDE_ON_INSTALL__: boolean;

export default defineBackground({
  type: 'module',
  main() {
    const resync = async (): Promise<void> => {
      await syncAll(await getSettings()).catch((err: unknown) =>
        console.error('[pinpoint] sync failed', err),
      );
    };

    browser.runtime.onInstalled.addListener((details) => {
      void resync();
      if (details.reason === 'install' && __PINPOINT_GUIDE_ON_INSTALL__)
        void browser.tabs.create({ url: guideUrl() });
    });
    browser.runtime.onStartup.addListener(() => void resync());
    browser.permissions.onAdded.addListener((added) => {
      void (async () => {
        const next = adoptGrantedOrigins((await getSettings()).enabledOrigins, added.origins);
        // Saving settings triggers a resync; otherwise resync for the new permission.
        if (next) await updateSettings({ enabledOrigins: next });
        else await resync();
      })();
    });
    browser.permissions.onRemoved.addListener(() => void resync());
    onSettingsChanged(() => void resync());
    void resync();

    browser.contextMenus.onClicked.addListener((info, tab) => {
      if (tab?.id === undefined) return;
      const target: Target | null =
        info.menuItemId === MENU_LINEAR
          ? 'linear'
          : info.menuItemId === MENU_CLAUDE
            ? 'claude'
            : null;
      if (target) void openFromMenu(tab.id, info.frameId, target);
    });

    browser.commands.onCommand.addListener((command, tab) => {
      if (command === 'pick-element') void startPick(tab);
    });

    browser.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && 'settings' in changes) {
        const change = changes.settings as {
          oldValue?: { linearApiKey?: string };
          newValue?: { linearApiKey?: string };
        };
        const before = change.oldValue?.linearApiKey;
        const after = change.newValue?.linearApiKey;
        if (before !== after) void clearCatalog();
      }
    });

    browser.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
      if (sender.id !== browser.runtime.id) return false;
      const parsed = BgMessageSchema.safeParse(raw);
      if (!parsed.success) {
        sendResponse({ ok: false, code: 'invalid', error: 'Invalid message' });
        return false;
      }
      void (async () => {
        // Extension pages (popup, options, even when opened in a tab) are trusted;
        // content scripts may only talk to us from enabled origins.
        const fromExtensionPage = sender.url?.startsWith(browser.runtime.getURL('/')) ?? false;
        if (!fromExtensionPage && !(await isEnabledUrl(sender.tab?.url ?? sender.url))) return null;
        return handle(parsed.data, sender);
      })()
        .then(sendResponse)
        .catch((err: unknown) => {
          console.error('[pinpoint] message failed', err);
          sendResponse({ ok: false, code: 'server', error: 'Internal extension error' });
        });
      return true;
    });

    // Hook for Playwright: native context menus can't be clicked from automation.
    (globalThis as { __pinpointTest?: unknown }).__pinpointTest = {
      openFromMenu,
      startPick,
      resync,
    };
  },
});
