import type { PinpointRequest, RequestStatus } from '@pinpoint/shared';
import { ChannelClient, ChannelError, type Endpoint } from '../lib/channel-client';
import {
  dropRetryPayload,
  entryFromRequest,
  getHistory,
  isFinal,
  patchHistory,
  saveRetryPayload,
  takeRetryPayload,
  upsertHistory,
  type HistoryEntry,
} from '../lib/history';
import { buildIssueDescription } from '../lib/linear-description';
import { dataUrlToBytes, LinearClient, LinearError } from '../lib/linear';
import type { PopupContext, SubmitErrorCode, SubmitResult } from '../lib/messages';
import { endpointForPort, orderSessions, routeFor } from '../lib/routing';
import { getSettings, publicSettings, updateSettings, type Settings } from '../lib/settings';
import { getCatalog } from './catalog';

/** Factories are swappable so tests can inject fakes. */
export const factories = {
  linear: (apiKey: string) => new LinearClient(apiKey),
  channel: (endpoint: Endpoint) => new ChannelClient(endpoint),
};

const now = (): string => new Date().toISOString();

function failure(code: SubmitErrorCode, error: string, entry?: HistoryEntry): SubmitResult {
  return entry ? { ok: false, code, error, entry } : { ok: false, code, error };
}

/** Which channel server a request should go to (explicit session port wins over routing). */
export function claudeEndpoint(settings: Settings, url: string, port?: number): Endpoint | null {
  const route = routeFor(settings.routes, url);
  if (port !== undefined) return endpointForPort(settings.routes, port, route?.token ?? '');
  return route ? { port: route.port, token: route.token } : null;
}

/**
 * `serverPort` is where the request was sent (shown in history); `pickedPort` is the
 * session the user explicitly chose. Only the latter is replayed on Retry, so a retry
 * follows the routing table as it is *now* (e.g. after fixing the port in options).
 */
async function recordFailure(
  request: PinpointRequest,
  code: SubmitErrorCode,
  error: string,
  ports: { serverPort?: number; pickedPort?: number } = {},
): Promise<SubmitResult> {
  const status: RequestStatus = {
    id: request.id,
    state: 'failed',
    message: error,
    updatedAt: now(),
  };
  const entry: HistoryEntry = { ...entryFromRequest(request, status), error, errorCode: code };
  if (ports.serverPort !== undefined) entry.port = ports.serverPort;
  await upsertHistory(entry);
  await saveRetryPayload(request, ports.pickedPort);
  return failure(code, error, entry);
}

export async function submitClaude(request: PinpointRequest, port?: number): Promise<SubmitResult> {
  const settings = await getSettings();
  const endpoint = claudeEndpoint(settings, request.element.url, port);
  if (!endpoint)
    return recordFailure(
      request,
      'not_configured',
      'No channel route matches this page. Add one in options.',
    );
  if (!endpoint.token) {
    return recordFailure(
      request,
      'not_configured',
      'Add the channel server token in Pinpoint options.',
      { serverPort: endpoint.port, ...(port !== undefined ? { pickedPort: port } : {}) },
    );
  }
  const client = factories.channel(endpoint);
  try {
    await client.send(request);
  } catch (err) {
    if (!(err instanceof ChannelError && err.code === 'conflict')) {
      const code: SubmitErrorCode = err instanceof ChannelError ? err.code : 'network';
      return recordFailure(request, code, err instanceof Error ? err.message : 'Send failed', {
        serverPort: endpoint.port,
        ...(port !== undefined ? { pickedPort: port } : {}),
      });
    }
  }
  let status: RequestStatus = { id: request.id, state: 'queued', updatedAt: now() };
  try {
    status = await client.status(request.id);
  } catch {
    // keep queued; the toast polls
  }
  const entry: HistoryEntry = { ...entryFromRequest(request, status), port: endpoint.port };
  await upsertHistory(entry);
  await dropRetryPayload(request.id);
  if (port !== undefined) await updateSettings({ lastSessionPort: port });
  return { ok: true, status, entry };
}

async function likelyFile(settings: Settings, request: PinpointRequest): Promise<string | null> {
  const endpoint = claudeEndpoint(settings, request.element.url);
  if (!endpoint?.token) return null;
  try {
    const result = await factories
      .channel(endpoint)
      .resolve(request.element.url, request.element, 800);
    return result.candidates[0]?.file ?? result.page?.file ?? null;
  } catch {
    return null;
  }
}

export async function submitLinear(request: PinpointRequest): Promise<SubmitResult> {
  const settings = await getSettings();
  if (!settings.linearApiKey)
    return recordFailure(request, 'auth', 'Add your Linear API key in Pinpoint options.');
  if (!request.linear)
    return recordFailure(request, 'invalid', 'Pick a Linear team before sending.');
  const linear = factories.linear(settings.linearApiKey);
  try {
    const screenshot = request.element.screenshot;
    const [file, assetUrl] = await Promise.all([
      likelyFile(settings, request),
      screenshot
        ? linear
            .uploadPng(dataUrlToBytes(screenshot), `pinpoint-${request.id}.png`)
            .catch((err: unknown) => {
              if (err instanceof LinearError && err.code === 'auth') throw err;
              return null; // the issue is still useful without the image
            })
        : Promise.resolve(null),
    ]);
    const issue = await linear.createIssue({
      teamId: request.linear.teamId,
      title: request.linear.title,
      description: buildIssueDescription({
        note: request.note,
        element: request.element,
        assetUrl,
        likelyFile: file,
      }),
      ...(request.linear.priority !== undefined ? { priority: request.linear.priority } : {}),
      ...(request.linear.labelIds?.length ? { labelIds: request.linear.labelIds } : {}),
      ...(request.linear.projectId ? { projectId: request.linear.projectId } : {}),
    });
    const status: RequestStatus = {
      id: request.id,
      state: 'done',
      message: `Created ${issue.identifier}`,
      linearIssue: { identifier: issue.identifier, url: issue.url },
      updatedAt: now(),
    };
    const entry = entryFromRequest(request, status);
    await upsertHistory(entry);
    await dropRetryPayload(request.id);
    const last: Settings['linearLast'] = {
      teamId: request.linear.teamId,
      labelIds: request.linear.labelIds ?? [],
    };
    if (request.linear.priority !== undefined) last.priority = request.linear.priority;
    if (request.linear.projectId) last.projectId = request.linear.projectId;
    await updateSettings({ linearLast: last });
    return { ok: true, status, entry };
  } catch (err) {
    const code: SubmitErrorCode = err instanceof LinearError ? err.code : 'network';
    return recordFailure(
      request,
      code,
      err instanceof Error ? err.message : 'Linear request failed',
    );
  }
}

export function submit(request: PinpointRequest, port?: number): Promise<SubmitResult> {
  return request.target === 'linear' ? submitLinear(request) : submitClaude(request, port);
}

export async function retry(id: string): Promise<SubmitResult> {
  const saved = await takeRetryPayload(id);
  if (!saved) return failure('invalid', 'This request can no longer be retried.');
  return submit(saved.request, saved.port);
}

/** Refresh a Claude request's status from its channel server and return the history entry. */
export async function refreshStatus(id: string): Promise<HistoryEntry | null> {
  const entry = (await getHistory()).find((e) => e.id === id) ?? null;
  if (
    !entry ||
    entry.target !== 'claude' ||
    isFinal(entry.status.state) ||
    entry.port === undefined
  )
    return entry;
  const settings = await getSettings();
  const route = routeFor(settings.routes, entry.url);
  const endpoint = endpointForPort(settings.routes, entry.port, route?.token ?? '');
  try {
    const status = await factories.channel(endpoint).status(id);
    if (status.state !== entry.status.state || status.message !== entry.status.message) {
      return await patchHistory(id, { status });
    }
  } catch {
    // server gone (session closed); leave the entry as is
  }
  return entry;
}

export async function popupContext(url: string): Promise<PopupContext> {
  const settings = await getSettings();
  const ctx: PopupContext = {
    settings: publicSettings(settings),
    linear: null,
    sessions: [],
    routedPort: null,
  };
  const route = routeFor(settings.routes, url);
  ctx.routedPort = route?.port ?? null;
  await Promise.all([
    settings.linearApiKey
      ? getCatalog(settings.linearApiKey, { client: factories.linear(settings.linearApiKey) })
          .then((c) => {
            ctx.linear = c;
          })
          .catch((err: unknown) => {
            ctx.linearError = err instanceof Error ? err.message : 'Could not load Linear teams';
          })
      : Promise.resolve(),
    route?.token
      ? factories
          .channel({ port: route.port, token: route.token })
          .sessions()
          .then((s) => {
            ctx.sessions = orderSessions(s, route.port);
          })
          .catch(() => undefined)
      : Promise.resolve(),
  ]);
  return ctx;
}
