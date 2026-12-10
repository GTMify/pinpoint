import type { Server as McpServer } from '@modelcontextprotocol/sdk/server/index.js';
import type { Server as HttpServer } from 'node:http';
import type { ResolveResult } from '@pinpoint/shared';
import type { Config } from './config.js';
import { formatChannelEvent } from './event.js';
import { createHttpServer } from './http.js';
import { createMcpServer, pushChannelEvent, SERVER_VERSION } from './mcp.js';
import { PlatformOSResolver } from './resolver/index.js';
import type { ElementHints } from './resolver/rank.js';
import { SessionRegistry } from './sessions.js';
import { RequestStore, type StoredRequest } from './store.js';

/** How long the event waits for platformOS resolution before sending without it. */
const RESOLVE_BUDGET_MS = 400;

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([p, new Promise<null>((r) => setTimeout(() => r(null), ms).unref())]);
}

export type App = {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see mcp.ts
  mcp: McpServer;
  http: HttpServer;
  store: RequestStore;
  resolver: PlatformOSResolver;
  sessions: SessionRegistry;
};

export function createApp(
  config: Config,
  token: string,
  { platformOs = true }: { platformOs?: boolean } = {},
): App {
  const store = new RequestStore(config.projectDir);
  const resolver = new PlatformOSResolver(config.projectDir);
  const sessions = new SessionRegistry(config.home);

  const resolveFor = async (url: string, requestId?: string): Promise<ResolveResult> => {
    const item = requestId ? await store.get(requestId) : undefined;
    return resolver.resolve(item ? { url, element: item.request.element } : { url });
  };

  const mcp = createMcpServer({ store, resolve: resolveFor, platformOs });

  const deliver = async (item: StoredRequest): Promise<void> => {
    try {
      const resolved = platformOs
        ? await withTimeout(
            resolver.resolve({ url: item.request.element.url, element: item.request.element }),
            RESOLVE_BUDGET_MS,
          ).catch(() => null)
        : null;
      await pushChannelEvent(mcp, formatChannelEvent(item, resolved, platformOs));
      // Only move forward: Claude may already have replied by the time this resolves.
      if (item.status.state === 'queued') await store.setStatus(item.request.id, 'delivered');
    } catch (err) {
      console.error('[pinpoint] could not deliver request', err);
      await store.setStatus(
        item.request.id,
        'failed',
        'Could not deliver the request to Claude Code.',
      );
    }
  };

  const http = createHttpServer({
    port: config.port,
    token,
    allowedOrigins: config.allowedOrigins,
    projectName: config.projectName,
    version: SERVER_VERSION,
    store,
    resolve: (url: string, element?: ElementHints) =>
      resolver.resolve(element ? { url, element } : { url }),
    sessions: () => sessions.list(),
    deliver,
  });

  return { mcp, http, store, resolver, sessions };
}
