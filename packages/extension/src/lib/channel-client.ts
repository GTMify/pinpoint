import {
  CreateRequestResponseSchema,
  HealthResponseSchema,
  RequestStatusSchema,
  ResolveResultSchema,
  SessionsResponseSchema,
  TOKEN_HEADER,
  type CapturedElement,
  type HealthResponse,
  type PinpointRequest,
  type RequestStatus,
  type ResolveResult,
  type SessionInfo,
} from '@pinpoint/shared';
import type { z } from 'zod';

export type ChannelErrorCode =
  'unreachable' | 'unauthorized' | 'forbidden' | 'invalid' | 'server' | 'timeout' | 'conflict';

export class ChannelError extends Error {
  constructor(
    readonly code: ChannelErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ChannelError';
  }
}

export type Endpoint = { port: number; token: string };

type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

/** Talks to one channel server on 127.0.0.1. */
export class ChannelClient {
  constructor(
    readonly endpoint: Endpoint,
    private readonly fetchImpl: FetchLike = (i, init) => fetch(i, init),
  ) {}

  private async call<T>(
    path: string,
    schema: z.ZodType<T>,
    init: RequestInit = {},
    timeoutMs = 5000,
  ): Promise<T> {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    let res: Response;
    try {
      const headers = new Headers(init.headers);
      headers.set(TOKEN_HEADER, this.endpoint.token);
      res = await this.fetchImpl(`http://127.0.0.1:${this.endpoint.port}${path}`, {
        ...init,
        headers,
        signal: ctrl.signal,
        credentials: 'omit',
      });
    } catch {
      if (ctrl.signal.aborted)
        throw new ChannelError(
          'timeout',
          `Channel server on port ${this.endpoint.port} timed out.`,
        );
      throw new ChannelError(
        'unreachable',
        `No Pinpoint channel server on port ${this.endpoint.port}. Start Claude Code in your GTMify checkout with --dangerously-load-development-channels plugin:pinpoint@gtmify.`,
      );
    } finally {
      clearTimeout(timer);
    }
    const body: unknown = await res.json().catch(() => null);
    if (res.status === 401)
      throw new ChannelError(
        'unauthorized',
        'The channel server rejected the shared secret. Check the token in options.',
      );
    if (res.status === 403)
      throw new ChannelError(
        'forbidden',
        'The channel server refused this extension (PINPOINT_EXTENSION_ID mismatch?).',
      );
    if (res.status === 409)
      throw new ChannelError('conflict', 'The channel server already has this request.');
    if (!res.ok) {
      const msg =
        body && typeof body === 'object' && 'error' in body
          ? String(body.error)
          : `HTTP ${res.status}`;
      throw new ChannelError(res.status >= 500 ? 'server' : 'invalid', `Channel server: ${msg}`);
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success)
      throw new ChannelError('invalid', 'Unexpected response from the channel server.');
    return parsed.data;
  }

  health(timeoutMs = 2000): Promise<HealthResponse> {
    return this.call('/health', HealthResponseSchema, {}, timeoutMs);
  }

  async sessions(timeoutMs = 1500): Promise<SessionInfo[]> {
    return (await this.call('/sessions', SessionsResponseSchema, {}, timeoutMs)).sessions;
  }

  async send(request: PinpointRequest): Promise<string> {
    const res = await this.call('/requests', CreateRequestResponseSchema, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
    return res.id;
  }

  status(id: string): Promise<RequestStatus> {
    return this.call(`/requests/${encodeURIComponent(id)}`, RequestStatusSchema, {}, 3000);
  }

  resolve(
    url: string,
    element: CapturedElement | undefined,
    timeoutMs = 800,
  ): Promise<ResolveResult> {
    const { screenshot: _s, ...rest } = element ?? ({} as Partial<CapturedElement>);
    return this.call(
      '/resolve',
      ResolveResultSchema,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(element ? { url, element: rest } : { url }),
      },
      timeoutMs,
    );
  }
}
