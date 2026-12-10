import { browser } from 'wxt/browser';

/** The setup guide page (entrypoints/guide). */
export function guideUrl(): string {
  return browser.runtime.getURL('/guide.html');
}
