import { browser } from 'wxt/browser';
import { CatalogSchema, LinearClient, type LinearCatalog } from '../lib/linear';

const KEY = 'linearCatalog';
export const CATALOG_TTL_MS = 60 * 60 * 1000;

async function fingerprint(apiKey: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(apiKey));
  return Array.from(new Uint8Array(digest).slice(0, 8), (b) =>
    b.toString(16).padStart(2, '0'),
  ).join('');
}

/** Teams, labels and projects, cached for an hour per API key. */
export async function getCatalog(
  apiKey: string,
  opts: { force?: boolean; client?: Pick<LinearClient, 'catalog'> } = {},
): Promise<LinearCatalog> {
  const fp = await fingerprint(apiKey);
  if (!opts.force) {
    const stored = (await browser.storage.local.get(KEY))[KEY] as
      { fp?: string; catalog?: unknown } | undefined;
    const parsed = CatalogSchema.safeParse(stored?.catalog);
    if (stored?.fp === fp && parsed.success && Date.now() - parsed.data.fetchedAt < CATALOG_TTL_MS)
      return parsed.data;
  }
  const catalog = await (opts.client ?? new LinearClient(apiKey)).catalog();
  await browser.storage.local.set({ [KEY]: { fp, catalog } });
  return catalog;
}

export async function clearCatalog(): Promise<void> {
  await browser.storage.local.remove(KEY);
}
