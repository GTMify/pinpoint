import { DEFAULT_ENABLED_ORIGINS, DEFAULT_PORT, LinearPrioritySchema } from '@pinpoint/shared';
import { z } from 'zod';
import { browser } from 'wxt/browser';

export const RouteSchema = z.object({
  id: z.string(),
  /** Glob on the page origin, e.g. `*`, `http://localhost:*`, `https://*.staging.acme.com`. */
  originPattern: z.string().max(512),
  port: z.number().int().min(1024).max(65535),
  token: z.string().max(512),
});
export type Route = z.infer<typeof RouteSchema>;

export const LinearChoicesSchema = z.object({
  teamId: z.string().optional(),
  labelIds: z.array(z.string()).default([]),
  priority: LinearPrioritySchema.optional(),
  projectId: z.string().optional(),
});
export type LinearChoices = z.infer<typeof LinearChoicesSchema>;

export const ThemeSchema = z.enum(['system', 'light', 'dark']);
export type Theme = z.infer<typeof ThemeSchema>;

declare const __PINPOINT_DEFAULT_ORIGINS__: string[] | undefined;

/** The origins the manifest grants at install (set by wxt.config.ts at build time). */
function defaultOrigins(): string[] {
  return typeof __PINPOINT_DEFAULT_ORIGINS__ !== 'undefined' && __PINPOINT_DEFAULT_ORIGINS__.length
    ? [...__PINPOINT_DEFAULT_ORIGINS__]
    : [...DEFAULT_ENABLED_ORIGINS];
}

export const SettingsSchema = z.object({
  /** Linear personal API key. chrome.storage.local only, never sync, never logged. */
  linearApiKey: z.string().default(''),
  linearDefaults: LinearChoicesSchema.default({ labelIds: [] }),
  /** The last choices made in the popup (remembered across requests). */
  linearLast: LinearChoicesSchema.optional(),
  enabledOrigins: z.array(z.string()).default(defaultOrigins),
  theme: ThemeSchema.default('system'),
  routes: z
    .array(RouteSchema)
    .default(() => [{ id: 'default', originPattern: '*', port: DEFAULT_PORT, token: '' }]),
  lastSessionPort: z.number().optional(),
});
export type Settings = z.infer<typeof SettingsSchema>;

const KEY = 'settings';

export async function getSettings(): Promise<Settings> {
  const raw = (await browser.storage.local.get(KEY))[KEY];
  const parsed = SettingsSchema.safeParse(raw ?? {});
  return parsed.success ? parsed.data : SettingsSchema.parse({});
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = SettingsSchema.parse({ ...(await getSettings()), ...patch });
  await browser.storage.local.set({ [KEY]: next });
  return next;
}

export function onSettingsChanged(cb: (s: Settings) => void): () => void {
  const listener = (changes: Record<string, { newValue?: unknown }>, area: string): void => {
    if (area !== 'local' || !(KEY in changes)) return;
    const parsed = SettingsSchema.safeParse(changes[KEY].newValue ?? {});
    if (parsed.success) cb(parsed.data);
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

/** The settings safe to hand to a content script (no secrets). */
export type PublicSettings = Pick<Settings, 'theme' | 'linearDefaults' | 'linearLast'> & {
  linearConfigured: boolean;
};

export function publicSettings(s: Settings): PublicSettings {
  const out: PublicSettings = {
    theme: s.theme,
    linearDefaults: s.linearDefaults,
    linearConfigured: s.linearApiKey.length > 0,
  };
  if (s.linearLast) out.linearLast = s.linearLast;
  return out;
}
