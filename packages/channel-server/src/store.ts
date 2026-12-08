import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import path from 'node:path';
import {
  PinpointRequestSchema,
  RequestStatusSchema,
  type PinpointRequest,
  type RequestState,
  type RequestStatus,
} from '@pinpoint/shared';
import { z } from 'zod';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_IN_MEMORY = 500;

const StoredSchema = z.object({
  request: PinpointRequestSchema,
  status: RequestStatusSchema,
  screenshotPath: z.string().nullable(),
});
export type StoredRequest = z.infer<typeof StoredSchema>;

/** Ensure `.pinpoint/` is ignored by git in the project. */
export async function ensureGitignored(projectDir: string): Promise<void> {
  const dir = path.join(projectDir, '.pinpoint');
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, '.gitignore'), '*\n');
  const gitignore = path.join(projectDir, '.gitignore');
  let current = '';
  try {
    current = await readFile(gitignore, 'utf8');
  } catch {
    // no .gitignore yet
  }
  const lines = current.split(/\r?\n/).map((l) => l.trim());
  if (
    lines.some(
      (l) => l === '.pinpoint/' || l === '.pinpoint' || l === '/.pinpoint/' || l === '/.pinpoint',
    )
  )
    return;
  const prefix = current.length > 0 && !current.endsWith('\n') ? '\n' : '';
  await appendFile(gitignore, `${prefix}# Pinpoint (screenshots + request payloads)\n.pinpoint/\n`);
}

/** Decode a PNG data URL, verifying the PNG signature. */
export function decodePngDataUrl(dataUrl: string): Buffer {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!m?.[1]) throw new Error('not a PNG data URL');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length < 8 || !buf.subarray(0, 8).equals(PNG_SIGNATURE))
    throw new Error('invalid PNG data');
  return buf;
}

/**
 * Requests and their status. Kept in memory for fast polling and mirrored to
 * `.pinpoint/requests/{id}.json` (without the screenshot data) so get_request
 * still works after a restart.
 */
export class RequestStore {
  private readonly items = new Map<string, StoredRequest>();
  private gitignoreChecked = false;

  constructor(readonly projectDir: string) {}

  private dir(kind: 'requests' | 'screenshots'): string {
    return path.join(this.projectDir, '.pinpoint', kind);
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  /** Save the screenshot (if any) and the request; returns the stored record. */
  async add(request: PinpointRequest): Promise<StoredRequest> {
    if (!this.gitignoreChecked) {
      await ensureGitignored(this.projectDir);
      this.gitignoreChecked = true;
    }
    let screenshotPath: string | null = null;
    if (request.element.screenshot) {
      const png = decodePngDataUrl(request.element.screenshot);
      await mkdir(this.dir('screenshots'), { recursive: true });
      screenshotPath = `.pinpoint/screenshots/${request.id}.png`;
      await writeFile(path.join(this.projectDir, screenshotPath), png);
    }
    const { screenshot: _omit, ...element } = request.element;
    const stored: StoredRequest = {
      request: { ...request, element },
      status: { id: request.id, state: 'queued', updatedAt: new Date().toISOString() },
      screenshotPath,
    };
    this.items.set(request.id, stored);
    this.evict();
    await this.persist(stored);
    return stored;
  }

  async get(id: string): Promise<StoredRequest | undefined> {
    const hit = this.items.get(id);
    if (hit) return hit;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    try {
      const parsed = StoredSchema.safeParse(
        JSON.parse(await readFile(path.join(this.dir('requests'), `${id}.json`), 'utf8')),
      );
      if (!parsed.success) return undefined;
      this.items.set(id, parsed.data);
      return parsed.data;
    } catch {
      return undefined;
    }
  }

  async setStatus(
    id: string,
    state: RequestState,
    message?: string,
  ): Promise<RequestStatus | undefined> {
    const item = await this.get(id);
    if (!item) return undefined;
    const status: RequestStatus = { id, state, updatedAt: new Date().toISOString() };
    if (message !== undefined) status.message = message;
    else if (item.status.message !== undefined) status.message = item.status.message;
    item.status = status;
    await this.persist(item);
    return status;
  }

  private evict(): void {
    while (this.items.size > MAX_IN_MEMORY) {
      const oldest = this.items.keys().next().value;
      if (oldest === undefined) break;
      this.items.delete(oldest);
    }
  }

  private async persist(item: StoredRequest): Promise<void> {
    try {
      await mkdir(this.dir('requests'), { recursive: true });
      await writeFile(
        path.join(this.dir('requests'), `${item.request.id}.json`),
        JSON.stringify(item, null, 2),
      );
    } catch (err) {
      console.error('[pinpoint] could not persist request', err);
    }
  }
}
