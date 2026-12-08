import { existsSync } from 'node:fs';
import path from 'node:path';
import { CONFIG_FILES } from './resolver/config.js';
import { VIEW_ROOTS } from './resolver/slug.js';

/**
 * True when `dir` looks like a platformOS project (views or a config.yml in `app/` or
 * `marketplace_builder/`). The plugin starts a server in every Claude Code session, so
 * only sessions in such a project take the extension's port.
 */
export function isPlatformOsProject(dir: string): boolean {
  return [...VIEW_ROOTS, ...CONFIG_FILES].some((rel) => existsSync(path.join(dir, rel)));
}
