import { parse } from 'yaml';

/** The parts of a platformOS `config.yml` that change how pages are routed and rendered. */
export type ProjectConfig = {
  /** Layout used by pages that don't set `layout:` (config `default_layout`). */
  defaultLayout: string;
  /**
   * `slug_exact_match: false` lets a page with an explicit `slug:` also serve deeper
   * paths (`slug: settings` answers `/settings/anything`). Pages whose slug comes from
   * the file path don't do this.
   */
  slugExactMatch: boolean;
  /** Extra directories (under views/partials) that `theme_render_rc` searches, in order. */
  themeSearchPaths: string[];
};

export const DEFAULT_CONFIG: ProjectConfig = {
  defaultLayout: 'application',
  slugExactMatch: false,
  themeSearchPaths: [],
};

/** Where platformOS keeps config.yml, depending on the project layout. */
export const CONFIG_FILES = ['app/config.yml', 'marketplace_builder/config.yml'] as const;

/** Read the project config from the file map, falling back to platformOS defaults. */
export function readProjectConfig(files: ReadonlyMap<string, string>): ProjectConfig {
  for (const file of CONFIG_FILES) {
    const source = files.get(file);
    if (source === undefined) continue;
    let data: unknown;
    try {
      data = parse(source);
    } catch {
      return DEFAULT_CONFIG;
    }
    if (typeof data !== 'object' || data === null) return DEFAULT_CONFIG;
    const raw = data as Record<string, unknown>;
    const layout = raw.default_layout;
    const paths = raw.theme_search_paths;
    return {
      defaultLayout:
        typeof layout === 'string' && layout.trim() !== ''
          ? layout.trim()
          : DEFAULT_CONFIG.defaultLayout,
      slugExactMatch: raw.slug_exact_match === true,
      themeSearchPaths: Array.isArray(paths)
        ? paths.filter((p): p is string => typeof p === 'string' && p.trim() !== '')
        : [],
    };
  }
  return DEFAULT_CONFIG;
}
