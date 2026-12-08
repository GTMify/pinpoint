import { watch, type FSWatcher } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import type { ResolveResult } from '@pinpoint/shared';
import { CONFIG_FILES } from './config.js';
import {
  buildPageIndex,
  resolvePlatformOSPage,
  type PageEntry,
  type ResolveInput,
} from './resolve.js';

export { buildPageIndex, matchPage, resolvePlatformOSPage } from './resolve.js';
export type { PageEntry, ProjectFiles, ResolveInput } from './resolve.js';

/** Top-level directories watched/scanned for Liquid views. */
const SCAN_DIRS = ['app', 'modules', 'marketplace_builder'] as const;
const MAX_FILE_BYTES = 512 * 1024;

/** Views, form configurations (markup for `include_form`) and config.yml. */
function isProjectFile(rel: string): boolean {
  if ((CONFIG_FILES as readonly string[]).includes(rel)) return true;
  return rel.endsWith('.liquid') && /(^|\/)(views|form_configurations)\//.test(rel);
}

async function listLiquidFiles(root: string): Promise<string[]> {
  const out: string[] = [];
  for (const dir of SCAN_DIRS) {
    const abs = path.join(root, dir);
    let entries: string[];
    try {
      entries = await readdir(abs, { recursive: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const rel = `${dir}/${entry.split(path.sep).join('/')}`;
      if (isProjectFile(rel) && !rel.includes('/node_modules/')) out.push(rel);
    }
  }
  return out.sort();
}

/**
 * Caches the project's Liquid views and slug index; a file watcher on app/ and
 * modules/ drops the cache whenever anything changes.
 */
export class PlatformOSResolver {
  private files: Map<string, string> | null = null;
  private pages: PageEntry[] = [];
  private loading: Promise<void> | null = null;
  private watchers: FSWatcher[] = [];
  private generation = 0;

  constructor(readonly root: string) {}

  /** Load (or reuse) the index. Safe to call concurrently. */
  async load(): Promise<void> {
    // Loop: an invalidation can land while a load is in flight.
    while (!this.files) await this.loadOnce();
  }

  private async loadOnce(): Promise<void> {
    if (!this.loading) {
      const gen = this.generation;
      this.loading = (async () => {
        const files = new Map<string, string>();
        for (const rel of await listLiquidFiles(this.root)) {
          const abs = path.join(this.root, rel);
          try {
            if ((await stat(abs)).size > MAX_FILE_BYTES) continue;
            files.set(rel, await readFile(abs, 'utf8'));
          } catch {
            // deleted between list and read
          }
        }
        if (gen === this.generation) {
          this.files = files;
          this.pages = buildPageIndex(files);
        }
      })().finally(() => {
        this.loading = null;
      });
    }
    await this.loading;
  }

  invalidate(): void {
    this.generation++;
    this.files = null;
  }

  /**
   * Re-read one changed file instead of reloading the project (a full load of a large
   * repo takes most of a second, and Claude edits files constantly while it works).
   */
  async refreshFile(rel: string): Promise<void> {
    const files = this.files;
    if (!files || this.loading) {
      this.invalidate();
      return;
    }
    const gen = this.generation;
    let source: string | null = null;
    try {
      const abs = path.join(this.root, rel);
      if ((await stat(abs)).size <= MAX_FILE_BYTES) source = await readFile(abs, 'utf8');
    } catch {
      // deleted
    }
    if (gen !== this.generation || this.files !== files) return; // a full reload won
    if (source === null) files.delete(rel);
    else files.set(rel, source);
    this.pages = buildPageIndex(files);
  }

  async resolve(input: ResolveInput): Promise<ResolveResult> {
    await this.load();
    return resolvePlatformOSPage(this.files ?? new Map(), this.pages, input);
  }

  async stats(): Promise<{ files: number; pages: number }> {
    await this.load();
    return { files: this.files?.size ?? 0, pages: this.pages.length };
  }

  /** Watch app/, modules/ and marketplace_builder/ for changes (recursive fs.watch). */
  watch(): void {
    for (const dir of SCAN_DIRS) {
      const abs = path.join(this.root, dir);
      try {
        const w = watch(abs, { recursive: true, persistent: false }, (_event, filename) => {
          if (!filename || !filename.includes('.')) {
            // Unknown or a directory (rename/move): reload everything, in the background.
            this.invalidate();
            void this.load().catch(() => undefined);
            return;
          }
          const rel = `${dir}/${filename.split(path.sep).join('/')}`;
          if (isProjectFile(rel)) void this.refreshFile(rel).catch(() => this.invalidate());
        });
        w.on('error', () => this.invalidate());
        this.watchers.push(w);
      } catch {
        // directory doesn't exist in this project
      }
    }
  }

  close(): void {
    for (const w of this.watchers) w.close();
    this.watchers = [];
  }
}
