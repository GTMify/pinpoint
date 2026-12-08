import type { SessionInfo } from '@pinpoint/shared';
import type { Endpoint } from './channel-client';
import { originMatchesGlob } from './origins';
import type { Route } from './settings';

/** First routing row whose origin pattern matches the page origin. */
export function routeFor(routes: readonly Route[], pageUrl: string): Route | null {
  let origin = pageUrl;
  try {
    origin = new URL(pageUrl).origin;
  } catch {
    // keep raw
  }
  return routes.find((r) => originMatchesGlob(origin, r.originPattern)) ?? null;
}

/**
 * Token for a port: the routing row for that exact port if there is one, otherwise
 * the fallback (servers started from the same machine share ~/.pinpoint/token).
 */
export function endpointForPort(
  routes: readonly Route[],
  port: number,
  fallbackToken: string,
): Endpoint {
  const row = routes.find((r) => r.port === port && r.token);
  return { port, token: row?.token ?? fallbackToken };
}

/** Sessions for the picker, the routed port first, deduplicated by port. */
export function orderSessions(sessions: readonly SessionInfo[], routedPort: number): SessionInfo[] {
  const byPort = new Map<number, SessionInfo>();
  for (const s of sessions) byPort.set(s.port, s);
  return [...byPort.values()].sort((a, b) =>
    a.port === routedPort ? -1 : b.port === routedPort ? 1 : a.port - b.port,
  );
}
