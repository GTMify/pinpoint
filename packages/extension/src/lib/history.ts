import {
  PinpointRequestSchema,
  RequestStatusSchema,
  TargetSchema,
  type PinpointRequest,
  type RequestStatus,
} from '@pinpoint/shared';
import { z } from 'zod';
import { browser } from 'wxt/browser';

export const HISTORY_LIMIT = 50;
const HISTORY_KEY = 'history';
const RETRY_KEY = 'retryPayloads';
const RETRY_LIMIT = 10;

export const HistoryEntrySchema = z.object({
  id: z.string(),
  target: TargetSchema,
  note: z.string(),
  url: z.string(),
  pageTitle: z.string(),
  selector: z.string(),
  createdAt: z.string(),
  status: RequestStatusSchema,
  /** Port of the channel server a Claude request went to. */
  port: z.number().optional(),
  error: z.string().optional(),
  errorCode: z.string().optional(),
});
export type HistoryEntry = z.infer<typeof HistoryEntrySchema>;

const HistorySchema = z.array(HistoryEntrySchema);

export async function getHistory(): Promise<HistoryEntry[]> {
  const parsed = HistorySchema.safeParse(
    (await browser.storage.local.get(HISTORY_KEY))[HISTORY_KEY] ?? [],
  );
  return parsed.success ? parsed.data : [];
}

/** Insert or replace an entry (newest first, max 50). Serialised to avoid lost updates. */
let queue: Promise<unknown> = Promise.resolve();
export function upsertHistory(entry: HistoryEntry): Promise<HistoryEntry[]> {
  const run = queue.then(async () => {
    const all = await getHistory();
    const exists = all.some((e) => e.id === entry.id);
    const next = exists ? all.map((e) => (e.id === entry.id ? entry : e)) : [entry, ...all];
    const trimmed = next.slice(0, HISTORY_LIMIT);
    await browser.storage.local.set({ [HISTORY_KEY]: trimmed });
    return trimmed;
  });
  queue = run.catch(() => undefined);
  return run;
}

export async function patchHistory(
  id: string,
  patch: Partial<HistoryEntry>,
): Promise<HistoryEntry | null> {
  const entry = (await getHistory()).find((e) => e.id === id);
  if (!entry) return null;
  const next = { ...entry, ...patch };
  await upsertHistory(next);
  return next;
}

export function entryFromRequest(req: PinpointRequest, status: RequestStatus): HistoryEntry {
  return {
    id: req.id,
    target: req.target,
    note: req.note.slice(0, 2000),
    url: req.element.url,
    pageTitle: req.element.title.slice(0, 200),
    selector: req.element.selector.slice(0, 500),
    createdAt: req.createdAt,
    status,
  };
}

const RetrySchema = z.record(
  z.string(),
  z.object({ request: PinpointRequestSchema, port: z.number().optional() }),
);

/** Keep the full payload of failed requests (max 10) so they can be retried. */
export async function saveRetryPayload(request: PinpointRequest, port?: number): Promise<void> {
  const parsed = RetrySchema.safeParse(
    (await browser.storage.local.get(RETRY_KEY))[RETRY_KEY] ?? {},
  );
  const all = parsed.success ? parsed.data : {};
  all[request.id] = port === undefined ? { request } : { request, port };
  const kept = Object.entries(all).slice(-RETRY_LIMIT);
  await browser.storage.local.set({ [RETRY_KEY]: Object.fromEntries(kept) });
}

export async function takeRetryPayload(
  id: string,
): Promise<{ request: PinpointRequest; port?: number } | null> {
  const parsed = RetrySchema.safeParse(
    (await browser.storage.local.get(RETRY_KEY))[RETRY_KEY] ?? {},
  );
  if (!parsed.success) return null;
  return parsed.data[id] ?? null;
}

export async function dropRetryPayload(id: string): Promise<void> {
  const parsed = RetrySchema.safeParse(
    (await browser.storage.local.get(RETRY_KEY))[RETRY_KEY] ?? {},
  );
  if (!parsed.success || !(id in parsed.data)) return;
  const rest = Object.fromEntries(Object.entries(parsed.data).filter(([k]) => k !== id));
  await browser.storage.local.set({ [RETRY_KEY]: rest });
}

export const isFinal = (s: RequestStatus['state']): boolean => s === 'done' || s === 'failed';
