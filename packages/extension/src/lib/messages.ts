import {
  CapturedElementSchema,
  PinpointRequestSchema,
  RectSchema,
  TargetSchema,
  type RequestStatus,
  type SessionInfo,
} from '@pinpoint/shared';
import { z } from 'zod';
import type { HistoryEntry } from './history';
import type { LinearCatalog } from './linear';
import type { PublicSettings } from './settings';

/** Messages from content scripts / extension pages to the background worker (validated there). */
export const BgMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('capture-screenshot'),
    rect: RectSchema,
    viewport: CapturedElementSchema.shape.viewport,
  }),
  z.object({ type: z.literal('get-context'), url: z.string().max(4096) }),
  z.object({ type: z.literal('linear-catalog'), force: z.boolean().default(false) }),
  z.object({
    type: z.literal('submit'),
    request: PinpointRequestSchema,
    /** Claude only: the session (channel server port) picked in the popup. */
    port: z.number().int().optional(),
  }),
  z.object({ type: z.literal('get-status'), id: z.string().max(64) }),
  z.object({ type: z.literal('retry'), id: z.string().max(64) }),
  z.object({ type: z.literal('open-options') }),
  z.object({ type: z.literal('open-url'), url: z.url() }),
]);
export type BgMessage = z.infer<typeof BgMessageSchema>;

/** Messages from the background worker to the content script. */
export const ContentMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ping') }),
  z.object({ type: z.literal('open'), target: TargetSchema }),
  z.object({ type: z.literal('pick'), target: TargetSchema.optional() }),
]);
export type ContentMessage = z.infer<typeof ContentMessageSchema>;

export type ScreenshotResult = { dataUrl: string | null; partial: boolean; error?: string };

export type PopupContext = {
  settings: PublicSettings;
  linear: LinearCatalog | null;
  linearError?: string;
  sessions: SessionInfo[];
  routedPort: number | null;
};

export type SubmitErrorCode =
  | 'auth'
  | 'rate_limit'
  | 'network'
  | 'unreachable'
  | 'unauthorized'
  | 'forbidden'
  | 'invalid'
  | 'server'
  | 'timeout'
  | 'conflict'
  | 'graphql'
  | 'upload'
  | 'not_configured';

export type SubmitResult =
  | { ok: true; status: RequestStatus; entry: HistoryEntry }
  | { ok: false; code: SubmitErrorCode; error: string; entry?: HistoryEntry };

export type BgResponse<T extends BgMessage['type']> = T extends 'capture-screenshot'
  ? ScreenshotResult
  : T extends 'get-context'
    ? PopupContext
    : T extends 'linear-catalog'
      ? PopupContext['linear'] | { error: string }
      : T extends 'submit' | 'retry'
        ? SubmitResult
        : T extends 'get-status'
          ? HistoryEntry | null
          : null;
